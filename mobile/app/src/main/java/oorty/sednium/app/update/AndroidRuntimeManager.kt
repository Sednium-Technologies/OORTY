package oorty.sednium.app.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.os.Build
import androidx.core.content.ContextCompat
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.ReleaseUpdateConfig
import oorty.sednium.app.model.RuntimeEngineKind
import java.util.Locale

class RuntimePluginMissingException(
    val engine: RuntimeEngineKind,
    val hint: String,
    cause: Throwable? = null
) : IllegalStateException("${engine.name} runtime unavailable: $hint", cause)

enum class RuntimeAvailabilitySource {
    BUNDLED_AAR,
    SIGNED_PLUGIN_APK,
    TERMUX_BRIDGE,
    MISSING
}

data class RuntimePluginCandidate(
    val engine: RuntimeEngineKind,
    val packageName: String,
    val versionName: String,
    val signerSha256: String?,
    val nativeLibraryDir: String,
    val serviceClassName: String? = null
)

data class RuntimeStatus(
    val engine: RuntimeEngineKind,
    val installed: Boolean,
    val source: RuntimeAvailabilitySource,
    val packageName: String? = null,
    val versionName: String? = null,
    val signerSha256: String? = null,
    val signerVerified: Boolean = false,
    val nativeLibraryDir: String? = null,
    val termuxAvailable: Boolean = false,
    val lastError: String? = null
)

data class RuntimeResolutionResult(
    val status: RuntimeStatus,
    val rejectedReasons: List<String> = emptyList()
)

/**
 * W^X-compliant Android runtime discovery & plugin manager (targetSdk = 35).
 *
 * Never downloads native binaries into writable app storage (`filesDir`/`cacheDir`)
 * or invokes `dlopen`/`execve` on writable paths. External runtimes are delivered
 * exclusively via signed Runtime Plugin APKs installed through Android PackageInstaller
 * or explicitly bridged via Termux (`com.termux` + `com.termux.permission.RUN_COMMAND`).
 */
object AndroidRuntimeManager {
    const val ACTION_RUNTIME_ENGINE = "oorty.sednium.app.RUNTIME_ENGINE"
    const val TERMUX_PACKAGE = "com.termux"
    const val TERMUX_RUN_COMMAND_ACTION = "com.termux.RUN_COMMAND"
    const val TERMUX_RUN_COMMAND_PERMISSION = "com.termux.permission.RUN_COMMAND"

    val PLUGIN_PACKAGE_BY_ENGINE: Map<RuntimeEngineKind, String> = mapOf(
        RuntimeEngineKind.LLAMA_CPP to "oorty.sednium.runtime.llamacpp",
        RuntimeEngineKind.ONNXRUNTIME to "oorty.sednium.runtime.onnx",
        RuntimeEngineKind.LITERT to "oorty.sednium.runtime.litert",
        RuntimeEngineKind.MNN to "oorty.sednium.runtime.mnn",
        RuntimeEngineKind.EXECUTORCH to "oorty.sednium.runtime.executorch",
        RuntimeEngineKind.CLOUDFLARED to "oorty.sednium.runtime.cloudflared",
        RuntimeEngineKind.BORE to "oorty.sednium.runtime.bore"
    )

    val BUNDLED_ENGINES: Set<RuntimeEngineKind> = setOf(
        RuntimeEngineKind.LLAMA_CPP,
        RuntimeEngineKind.ONNXRUNTIME,
        RuntimeEngineKind.LITERT
    )

    private val FORBIDDEN_WRITABLE_SEGMENTS = listOf(
        "/files",
        "/cache",
        "/code_cache",
        "/sdcard",
        "/storage/emulated",
        "/data/local/tmp",
        "/tmp/"
    )

    private val ALLOWED_IMMUTABLE_PREFIXES = listOf(
        "/data/app/",
        "/app/",
        "/system/",
        "/vendor/",
        "/product/",
        "/apex/",
        "/mnt/asec/"
    )

    /**
     * Enforces Android 15 (targetSdk 35) W^X safety contract:
     * native libraries may only be exposed from immutable APK/system directories,
     * never from writable app data directories (`filesDir`, `cacheDir`, `/sdcard`).
     */
    fun isWxCompliantLibraryPath(path: String?): Boolean {
        if (path.isNullOrBlank()) return false
        val normalized = path.trim().replace('\\', '/')
        if (normalized.contains("..")) return false
        val lower = normalized.lowercase(Locale.US)
        if (FORBIDDEN_WRITABLE_SEGMENTS.any { lower.contains(it) }) return false
        return ALLOWED_IMMUTABLE_PREFIXES.any { lower.startsWith(it) }
    }

    fun verifyPluginCandidate(
        candidate: RuntimePluginCandidate,
        trustedSignerSha256: String = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
    ): Result<RuntimePluginCandidate> {
        val expectedPin = AndroidAppUpdater.normalizeSha256Hex(trustedSignerSha256)
            ?: return Result.failure(SecurityException("Invalid trusted signer SHA-256 configuration"))

        val actualPin = AndroidAppUpdater.normalizeSha256Hex(candidate.signerSha256)
            ?: return Result.failure(
                SecurityException("Runtime plugin '${candidate.packageName}' has no valid signing certificate")
            )

        if (actualPin != expectedPin) {
            return Result.failure(
                SecurityException(
                    "Runtime plugin '${candidate.packageName}' signer ($actualPin) does not match trusted pin ($expectedPin)"
                )
            )
        }

        if (!isWxCompliantLibraryPath(candidate.nativeLibraryDir)) {
            return Result.failure(
                SecurityException(
                    "W^X policy violation: '${candidate.packageName}' nativeLibraryDir '${candidate.nativeLibraryDir}' is not an immutable APK directory"
                )
            )
        }

        return Result.success(candidate)
    }

    /**
     * Pure JVM prioritization across runtime sources:
     * 1. Verified signed Runtime Plugin APK (with W^X-compliant nativeLibraryDir)
     * 2. Bundled AAR in host APK (for LLAMA_CPP / ONNXRUNTIME / LITERT)
     * 3. Termux bridge (`com.termux` + `RUN_COMMAND` permission)
     * 4. Missing (unsigned/spoofed plugins are strictly rejected and logged in rejectedReasons)
     */
    fun resolveBestRuntime(
        engine: RuntimeEngineKind,
        candidates: List<RuntimePluginCandidate>,
        termuxAvailable: Boolean,
        trustedSignerSha256: String = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256,
        bundledAvailable: Boolean = engine in BUNDLED_ENGINES
    ): RuntimeResolutionResult {
        val rejected = mutableListOf<String>()
        val engineCandidates = candidates.filter { it.engine == engine }

        for (candidate in engineCandidates) {
            val verified = verifyPluginCandidate(candidate, trustedSignerSha256)
            if (verified.isSuccess) {
                val c = verified.getOrThrow()
                return RuntimeResolutionResult(
                    status = RuntimeStatus(
                        engine = engine,
                        installed = true,
                        source = RuntimeAvailabilitySource.SIGNED_PLUGIN_APK,
                        packageName = c.packageName,
                        versionName = c.versionName,
                        signerSha256 = AndroidAppUpdater.normalizeSha256Hex(c.signerSha256),
                        signerVerified = true,
                        nativeLibraryDir = c.nativeLibraryDir,
                        termuxAvailable = termuxAvailable,
                        lastError = null
                    ),
                    rejectedReasons = rejected
                )
            } else {
                rejected += verified.exceptionOrNull()?.message
                    ?: "Rejected unverified plugin ${candidate.packageName}"
            }
        }

        if (bundledAvailable) {
            return RuntimeResolutionResult(
                status = RuntimeStatus(
                    engine = engine,
                    installed = true,
                    source = RuntimeAvailabilitySource.BUNDLED_AAR,
                    packageName = "oorty.sednium.app",
                    versionName = "bundled",
                    signerVerified = true,
                    termuxAvailable = termuxAvailable,
                    lastError = rejected.firstOrNull()
                ),
                rejectedReasons = rejected
            )
        }

        if (termuxAvailable) {
            return RuntimeResolutionResult(
                status = RuntimeStatus(
                    engine = engine,
                    installed = true,
                    source = RuntimeAvailabilitySource.TERMUX_BRIDGE,
                    packageName = TERMUX_PACKAGE,
                    versionName = "termux-bridge",
                    signerVerified = false,
                    termuxAvailable = true,
                    lastError = rejected.firstOrNull()
                ),
                rejectedReasons = rejected
            )
        }

        val hint = buildMissingHint(engine, rejected.firstOrNull())
        return RuntimeResolutionResult(
            status = RuntimeStatus(
                engine = engine,
                installed = false,
                source = RuntimeAvailabilitySource.MISSING,
                packageName = PLUGIN_PACKAGE_BY_ENGINE[engine],
                termuxAvailable = false,
                lastError = hint
            ),
            rejectedReasons = rejected
        )
    }

    fun buildMissingHint(engine: RuntimeEngineKind, rejectionNote: String? = null): String {
        val pkg = PLUGIN_PACKAGE_BY_ENGINE[engine] ?: "oorty.sednium.runtime.${engine.name.lowercase(Locale.US)}"
        val base = "Install the signed Runtime Plugin APK ($pkg) from Settings -> Updates & Runtimes, " +
            "or install Termux ($TERMUX_PACKAGE) with RUN_COMMAND permission."
        return if (rejectionNote.isNullOrBlank()) base else "$rejectionNote. $base"
    }

    fun pluginAssetPrefix(engine: RuntimeEngineKind): String = when (engine) {
        RuntimeEngineKind.LLAMA_CPP -> "oorty-runtime-llamacpp"
        RuntimeEngineKind.ONNXRUNTIME -> "oorty-runtime-onnx"
        RuntimeEngineKind.LITERT -> "oorty-runtime-litert"
        RuntimeEngineKind.MNN -> "oorty-runtime-mnn"
        RuntimeEngineKind.EXECUTORCH -> "oorty-runtime-executorch"
        RuntimeEngineKind.CLOUDFLARED -> "oorty-runtime-cloudflared"
        RuntimeEngineKind.BORE -> "oorty-runtime-bore"
    }

    fun isTermuxBridgeAvailable(context: Context): Boolean {
        val pm = context.packageManager
        val termuxInstalled = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(TERMUX_PACKAGE, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(TERMUX_PACKAGE, 0)
            }
            true
        }.getOrDefault(false)
        if (!termuxInstalled) return false

        val hasRunCommandPerm = ContextCompat.checkSelfPermission(
            context,
            TERMUX_RUN_COMMAND_PERMISSION
        ) == PackageManager.PERMISSION_GRANTED
        return hasRunCommandPerm
    }

    fun discoverPluginCandidates(context: Context, engine: RuntimeEngineKind): List<RuntimePluginCandidate> {
        val pm = context.packageManager
        val expectedPkg = PLUGIN_PACKAGE_BY_ENGINE[engine]
        val discoveredPackages = linkedMapOf<String, String?>()

        // 1. Discover via explicit ACTION_RUNTIME_ENGINE intent services
        val serviceIntent = Intent(ACTION_RUNTIME_ENGINE)
        val services: List<ResolveInfo> = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentServices(
                    serviceIntent,
                    PackageManager.ResolveInfoFlags.of(PackageManager.GET_META_DATA.toLong())
                )
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentServices(serviceIntent, PackageManager.GET_META_DATA)
            }
        }.getOrDefault(emptyList())

        for (ri in services) {
            val svcInfo = ri.serviceInfo ?: continue
            val pkgName = svcInfo.packageName ?: continue
            val metaEngine = svcInfo.metaData?.getString("oorty.runtime.engine")
            val matchesEngine = (metaEngine != null && metaEngine.equals(engine.name, ignoreCase = true)) ||
                pkgName == expectedPkg
            if (matchesEngine) {
                discoveredPackages[pkgName] = svcInfo.name
            }
        }

        // 2. Direct known package lookup
        if (expectedPkg != null && !discoveredPackages.containsKey(expectedPkg)) {
            discoveredPackages[expectedPkg] = null
        }

        val candidates = mutableListOf<RuntimePluginCandidate>()
        for ((pkgName, serviceName) in discoveredPackages) {
            val pkgInfo = getInstalledPackageInfoWithSigners(pm, pkgName) ?: continue
            val signers = AndroidAppUpdater.extractPackageSignerSha256List(pkgInfo)
            val signerDigest = if (signers.size == 1) signers.first() else null
            val nativeDir = pkgInfo.applicationInfo?.nativeLibraryDir.orEmpty()
            candidates += RuntimePluginCandidate(
                engine = engine,
                packageName = pkgName,
                versionName = pkgInfo.versionName ?: "unknown",
                signerSha256 = signerDigest,
                nativeLibraryDir = nativeDir,
                serviceClassName = serviceName
            )
        }
        return candidates
    }

    fun resolveRuntime(
        context: Context,
        engine: RuntimeEngineKind,
        trustedSignerSha256: String = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
    ): RuntimeResolutionResult {
        val candidates = discoverPluginCandidates(context, engine)
        val termux = isTermuxBridgeAvailable(context)
        return resolveBestRuntime(
            engine = engine,
            candidates = candidates,
            termuxAvailable = termux,
            trustedSignerSha256 = trustedSignerSha256
        )
    }

    fun inspectRuntime(
        context: Context,
        engine: RuntimeEngineKind,
        trustedSignerSha256: String = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
    ): RuntimeStatus = resolveRuntime(context, engine, trustedSignerSha256).status

    fun inspectAllRuntimes(
        context: Context,
        trustedSignerSha256: String = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
    ): List<RuntimeStatus> = RuntimeEngineKind.entries.map { engine ->
        inspectRuntime(context, engine, trustedSignerSha256)
    }

    fun requireRuntime(
        context: Context,
        engine: RuntimeEngineKind,
        trustedSignerSha256: String = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
    ): RuntimeStatus {
        val resolution = resolveRuntime(context, engine, trustedSignerSha256)
        if (!resolution.status.installed) {
            throw RuntimePluginMissingException(
                engine = engine,
                hint = resolution.status.lastError ?: buildMissingHint(engine)
            )
        }
        return resolution.status
    }

    suspend fun installRuntimePlugin(
        context: Context,
        engine: RuntimeEngineKind,
        config: ReleaseUpdateConfig,
        onProgress: ((Float) -> Unit)? = null
    ): Result<Int> {
        val check = AndroidAppUpdater.checkForUpdate(
            config = config,
            currentVersion = "0.0.0",
            assetPrefix = pluginAssetPrefix(engine)
        )
        return when (check) {
            is UpdateCheckOutcome.Available -> AndroidAppUpdater.downloadVerifyAndInstall(
                context = context,
                artifact = check.artifact,
                config = config,
                onProgress = onProgress
            )
            is UpdateCheckOutcome.UpToDate -> Result.failure(
                RuntimePluginMissingException(
                    engine = engine,
                    hint = "No matching ${pluginAssetPrefix(engine)} APK found in ${config.repoSlug} (${config.channel.wireValue})"
                )
            )
            is UpdateCheckOutcome.Error -> Result.failure(
                check.cause ?: IllegalStateException(check.message)
            )
        }
    }

    private fun getInstalledPackageInfoWithSigners(pm: PackageManager, packageName: String): PackageInfo? {
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
            }
        }.getOrNull()
    }
}
