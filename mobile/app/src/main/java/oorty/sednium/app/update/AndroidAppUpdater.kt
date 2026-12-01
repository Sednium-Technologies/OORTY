package oorty.sednium.app.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.ReleaseChannel
import oorty.sednium.app.model.ReleaseUpdateConfig
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit

@Serializable
data class GitHubAssetDto(
    val name: String,
    @SerialName("browser_download_url") val browserDownloadUrl: String,
    val size: Long = 0L,
    @SerialName("content_type") val contentType: String = ""
)

@Serializable
data class GitHubReleaseDto(
    @SerialName("tag_name") val tagName: String,
    val name: String = "",
    val body: String = "",
    val prerelease: Boolean = false,
    val draft: Boolean = false,
    @SerialName("published_at") val publishedAt: String = "",
    @SerialName("html_url") val htmlUrl: String = "",
    val assets: List<GitHubAssetDto> = emptyList()
)

data class SelectedReleaseArtifact(
    val release: GitHubReleaseDto,
    val apkAsset: GitHubAssetDto,
    val sha256Asset: GitHubAssetDto?
)

sealed interface UpdateCheckOutcome {
    data class UpToDate(val currentVersion: String, val latestTag: String?) : UpdateCheckOutcome
    data class Available(
        val currentVersion: String,
        val artifact: SelectedReleaseArtifact
    ) : UpdateCheckOutcome
    data class Error(val message: String, val cause: Throwable? = null) : UpdateCheckOutcome
}

data class PackageInstallEvent(
    val sessionId: Int,
    val status: Int,
    val message: String,
    val timestampMs: Long = System.currentTimeMillis()
)

class PackageInstallStatusReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val confirmIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_INTENT)
            }
            if (confirmIntent != null) {
                confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                runCatching { context.startActivity(confirmIntent) }
            }
        }

        AndroidAppUpdater.emitInstallEvent(
            PackageInstallEvent(
                sessionId = sessionId,
                status = status,
                message = message
            )
        )
    }
}

object AndroidAppUpdater {
    const val OFFICIAL_SIGNER_SHA256 = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
    const val ACTION_INSTALL_COMMIT = "oorty.sednium.app.update.INSTALL_COMMIT"

    private val SHA256_HEX_REGEX = Regex("^[0-9a-f]{64}$")

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    private val _lastInstallEvent = MutableStateFlow<PackageInstallEvent?>(null)
    val lastInstallEvent: StateFlow<PackageInstallEvent?> = _lastInstallEvent.asStateFlow()

    internal fun emitInstallEvent(event: PackageInstallEvent) {
        _lastInstallEvent.value = event
    }

    fun parseReleasesJson(rawJson: String): List<GitHubReleaseDto> {
        if (rawJson.isBlank()) return emptyList()
        return json.decodeFromString(rawJson)
    }

    fun selectReleaseForChannel(
        releases: List<GitHubReleaseDto>,
        channel: ReleaseChannel,
        assetPrefix: String? = null,
        abiHint: String = "arm64-v8a"
    ): SelectedReleaseArtifact? = selectReleaseForChannel(
        releases = releases,
        channel = channel.wireValue,
        assetPrefix = assetPrefix,
        abiHint = abiHint
    )

    fun selectReleaseForChannel(
        releases: List<GitHubReleaseDto>,
        channel: String,
        assetPrefix: String? = null,
        abiHint: String = "arm64-v8a"
    ): SelectedReleaseArtifact? {
        val allowPrerelease = channel.trim().equals("prerelease", ignoreCase = true)
        val candidates = releases.filter { release ->
            !release.draft && (allowPrerelease || !release.prerelease)
        }

        for (release in candidates) {
            val apkAsset = selectApkAsset(release.assets, assetPrefix = assetPrefix, abiHint = abiHint)
                ?: continue
            val shaAsset = selectSha256Asset(release.assets, apkAsset.name)
            return SelectedReleaseArtifact(
                release = release,
                apkAsset = apkAsset,
                sha256Asset = shaAsset
            )
        }
        return null
    }

    internal fun selectApkAsset(
        assets: List<GitHubAssetDto>,
        assetPrefix: String? = null,
        abiHint: String = "arm64-v8a"
    ): GitHubAssetDto? {
        val apks = assets.filter { it.name.endsWith(".apk", ignoreCase = true) }
        if (apks.isEmpty()) return null

        val filtered = if (!assetPrefix.isNullOrBlank()) {
            val prefixLower = assetPrefix.lowercase(Locale.US)
            apks.filter { it.name.lowercase(Locale.US).contains(prefixLower) }
        } else {
            val nonPluginApks = apks.filterNot {
                it.name.lowercase(Locale.US).startsWith("oorty-runtime-")
            }
            nonPluginApks.ifEmpty { apks }
        }
        if (filtered.isEmpty()) return null

        val signedPreferred = filtered.filterNot {
            it.name.contains("unsigned", ignoreCase = true)
        }.ifEmpty { filtered }

        val abiLower = abiHint.lowercase(Locale.US)
        return signedPreferred.firstOrNull { it.name.lowercase(Locale.US).contains(abiLower) }
            ?: signedPreferred.firstOrNull { it.name.lowercase(Locale.US).contains("universal") }
            ?: signedPreferred.first()
    }

    internal fun selectSha256Asset(
        assets: List<GitHubAssetDto>,
        apkFileName: String
    ): GitHubAssetDto? {
        val lowerApk = apkFileName.lowercase(Locale.US)
        val baseApk = lowerApk.removeSuffix(".apk")
        return assets.firstOrNull { it.name.lowercase(Locale.US) == "$lowerApk.sha256" }
            ?: assets.firstOrNull { it.name.lowercase(Locale.US) == "$baseApk.sha256" }
            ?: assets.firstOrNull {
                val n = it.name.lowercase(Locale.US)
                n == "sha256sums" || n == "sha256sums.txt" || n == "checksums.sha256"
            }
            ?: assets.firstOrNull {
                val n = it.name.lowercase(Locale.US)
                n.endsWith(".sha256") && n.contains(baseApk)
            }
    }

    fun parseSha256Text(content: String, expectedFileName: String? = null): String? {
        val lines = content.lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .toList()
        if (lines.isEmpty()) return null

        val targetLower = expectedFileName?.substringAfterLast("/")?.lowercase(Locale.US)
        if (!targetLower.isNullOrBlank()) {
            for (line in lines) {
                val parts = line.split(Regex("\\s+"), limit = 2)
                if (parts.size == 2) {
                    val filePart = parts[1].trimStart('*').substringAfterLast("/").lowercase(Locale.US)
                    if (filePart == targetLower) {
                        normalizeSha256Hex(parts[0])?.let { return it }
                    }
                }
            }
        }

        if (lines.size == 1) {
            val firstToken = lines.first().split(Regex("\\s+"), limit = 2).first()
            return normalizeSha256Hex(firstToken)
        }

        return null
    }

    fun normalizeSha256Hex(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val cleaned = raw.trim()
            .removePrefix("sha256:")
            .removePrefix("SHA256:")
            .replace(":", "")
            .replace("-", "")
            .replace(" ", "")
            .lowercase(Locale.US)
        return cleaned.takeIf { SHA256_HEX_REGEX.matches(it) }
    }

    fun computeFileSha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(8192)
        FileInputStream(file).use { fis ->
            while (true) {
                val read = fis.read(buffer)
                if (read <= 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    fun verifyFileSha256(
        file: File,
        expectedHex: String,
        deleteOnMismatch: Boolean = true
    ): Boolean {
        if (!file.exists() || !file.isFile) return false
        val normalizedExpected = normalizeSha256Hex(expectedHex)
        if (normalizedExpected == null) {
            if (deleteOnMismatch) file.delete()
            return false
        }
        val actual = runCatching { computeFileSha256(file) }.getOrNull()
        val matched = actual != null && actual.equals(normalizedExpected, ignoreCase = true)
        if (!matched && deleteOnMismatch) {
            file.delete()
        }
        return matched
    }

    fun computeCertificateSha256(certBytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(certBytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun extractPackageSignerSha256List(packageInfo: PackageInfo): List<String> {
        val certs = mutableListOf<ByteArray>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = packageInfo.signingInfo
            if (signingInfo != null) {
                val activeSigners = signingInfo.apkContentsSigners
                if (!activeSigners.isNullOrEmpty()) {
                    activeSigners.forEach { certs.add(it.toByteArray()) }
                } else {
                    signingInfo.signingCertificateHistory?.forEach { certs.add(it.toByteArray()) }
                }
            }
        }
        if (certs.isEmpty()) {
            @Suppress("DEPRECATION")
            packageInfo.signatures?.forEach { certs.add(it.toByteArray()) }
        }
        return certs.map { computeCertificateSha256(it) }.distinct()
    }

    fun verifyPackageSignerSha256(
        packageInfo: PackageInfo,
        expectedSignerSha256: String
    ): Boolean {
        val normalizedExpected = normalizeSha256Hex(expectedSignerSha256) ?: return false
        val actualSigners = extractPackageSignerSha256List(packageInfo)
        return actualSigners.isNotEmpty() && actualSigners.all { it == normalizedExpected }
    }

    fun resolveExpectedSignerSha256(
        repoSlug: String,
        trustedForkSignerSha256: String? = null
    ): String? {
        val normalizedSlug = SedniumBrandConfig.normalizeRepoSlug(repoSlug)
        val forkPin = trustedForkSignerSha256?.trim().orEmpty()
        if (forkPin.isNotEmpty()) {
            return normalizeSha256Hex(forkPin)
                ?: throw IllegalArgumentException("Invalid trusted signer SHA-256 hex digest")
        }
        return if (normalizedSlug.equals(SedniumBrandConfig.DEFAULT_GITHUB_REPO, ignoreCase = true)) {
            OFFICIAL_SIGNER_SHA256
        } else {
            null
        }
    }

    fun getPackageArchiveInfoCompat(context: Context, apkPath: String): PackageInfo? {
        val pm = context.packageManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageArchiveInfo(
                apkPath,
                PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
            )
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNING_CERTIFICATES)
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES)
        }
    }

    fun verifyApkArchiveSignature(
        context: Context,
        apkFile: File,
        expectedSignerSha256: String
    ): Boolean {
        if (!apkFile.exists() || !apkFile.isFile) return false
        val pkgInfo = getPackageArchiveInfoCompat(context, apkFile.absolutePath) ?: return false
        return verifyPackageSignerSha256(pkgInfo, expectedSignerSha256)
    }

    fun compareVersions(candidateTag: String, currentVersion: String): Int {
        val cNorm = candidateTag.trim().removePrefix("v").removePrefix("V")
        val curNorm = currentVersion.trim().removePrefix("v").removePrefix("V")
        val cParts = cNorm.split("-", limit = 2)
        val curParts = curNorm.split("-", limit = 2)

        val cNums = cParts[0].split(".").map { it.toIntOrNull() ?: 0 }
        val curNums = curParts[0].split(".").map { it.toIntOrNull() ?: 0 }
        val maxLen = maxOf(cNums.size, curNums.size)
        for (i in 0 until maxLen) {
            val a = cNums.getOrElse(i) { 0 }
            val b = curNums.getOrElse(i) { 0 }
            if (a != b) return a.compareTo(b)
        }
        val cPre = cParts.getOrNull(1)
        val curPre = curParts.getOrNull(1)
        return when {
            cPre == null && curPre == null -> 0
            cPre == null -> 1
            curPre == null -> -1
            else -> cPre.compareTo(curPre)
        }
    }

    suspend fun fetchReleases(repoSlug: String): Result<List<GitHubReleaseDto>> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanRepo = repoSlug.trim().takeIf { SedniumBrandConfig.isValidRepoSlug(it) }
                ?: throw IllegalArgumentException("Invalid GitHub repository slug: '$repoSlug'")
            val url = "https://api.github.com/repos/$cleanRepo/releases?per_page=20"
            val request = Request.Builder()
                .url(url)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", SedniumBrandConfig.USER_AGENT)
                .build()
            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    throw IllegalStateException("GitHub Releases API returned HTTP ${response.code}")
                }
                val body = response.body?.string().orEmpty()
                parseReleasesJson(body)
            }
        }
    }

    suspend fun checkForUpdate(
        config: ReleaseUpdateConfig,
        currentVersion: String,
        assetPrefix: String? = null
    ): UpdateCheckOutcome = withContext(Dispatchers.IO) {
        val releasesResult = fetchReleases(config.repoSlug)
        if (releasesResult.isFailure) {
            val err = releasesResult.exceptionOrNull()
            return@withContext UpdateCheckOutcome.Error(
                message = err?.message ?: "Failed to query GitHub Releases",
                cause = err
            )
        }
        val releases = releasesResult.getOrThrow()
        val selected = selectReleaseForChannel(
            releases = releases,
            channel = config.channel,
            assetPrefix = assetPrefix
        ) ?: return@withContext UpdateCheckOutcome.UpToDate(currentVersion = currentVersion, latestTag = null)

        val cmp = compareVersions(selected.release.tagName, currentVersion)
        if (cmp > 0) {
            UpdateCheckOutcome.Available(currentVersion = currentVersion, artifact = selected)
        } else {
            UpdateCheckOutcome.UpToDate(currentVersion = currentVersion, latestTag = selected.release.tagName)
        }
    }

    suspend fun downloadAndVerifyApk(
        context: Context,
        artifact: SelectedReleaseArtifact,
        repoSlug: String,
        trustedSignerSha256: String? = null,
        destDir: File = File(context.cacheDir, "updates"),
        onProgress: ((Float) -> Unit)? = null
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val expectedSigner = resolveExpectedSignerSha256(repoSlug, trustedSignerSha256)
                ?: throw SecurityException(
                    "Trusted signing certificate SHA-256 is required for repository '$repoSlug'. " +
                        "Configure a trusted fork signer digest in Update Settings."
                )

            val shaAsset = artifact.sha256Asset
                ?: throw SecurityException(
                    "Release ${artifact.release.tagName} is missing a .sha256 verification asset for ${artifact.apkAsset.name}"
                )

            val shaContent = downloadText(shaAsset.browserDownloadUrl)
            val expectedApkSha256 = parseSha256Text(shaContent, artifact.apkAsset.name)
                ?: throw SecurityException("Invalid or missing SHA-256 digest in ${shaAsset.name}")

            if (!destDir.exists()) destDir.mkdirs()
            val safeName = artifact.apkAsset.name.replace(Regex("[^A-Za-z0-9._-]"), "_")
            val targetApk = File(destDir, safeName)
            if (targetApk.exists()) targetApk.delete()

            downloadBinary(artifact.apkAsset.browserDownloadUrl, targetApk, artifact.apkAsset.size, onProgress)

            if (!verifyFileSha256(targetApk, expectedApkSha256, deleteOnMismatch = true)) {
                throw SecurityException("APK SHA-256 checksum mismatch for ${artifact.apkAsset.name}; file deleted.")
            }

            if (!verifyApkArchiveSignature(context, targetApk, expectedSigner)) {
                targetApk.delete()
                throw SecurityException(
                    "APK signing certificate SHA-256 does not match pinned signer ($expectedSigner); file deleted."
                )
            }

            targetApk
        }
    }

    suspend fun downloadVerifyAndInstall(
        context: Context,
        artifact: SelectedReleaseArtifact,
        config: ReleaseUpdateConfig,
        statusIntentSender: IntentSender? = null,
        onProgress: ((Float) -> Unit)? = null
    ): Result<Int> = withContext(Dispatchers.IO) {
        val expectedSigner = runCatching {
            resolveExpectedSignerSha256(config.repoSlug, config.trustedSignerSha256)
        }.getOrElse { return@withContext Result.failure(it) }
            ?: return@withContext Result.failure(
                SecurityException("Trusted signing certificate SHA-256 is required for '${config.repoSlug}'.")
            )

        val shaAsset = artifact.sha256Asset
            ?: return@withContext Result.failure(
                SecurityException("Release ${artifact.release.tagName} has no .sha256 digest asset.")
            )

        val expectedSha256 = runCatching {
            val txt = downloadText(shaAsset.browserDownloadUrl)
            parseSha256Text(txt, artifact.apkAsset.name)
                ?: throw SecurityException("Malformed .sha256 asset ${shaAsset.name}")
        }.getOrElse { return@withContext Result.failure(it) }

        val apkResult = downloadAndVerifyApk(
            context = context,
            artifact = artifact,
            repoSlug = config.repoSlug,
            trustedSignerSha256 = expectedSigner,
            onProgress = onProgress
        )
        if (apkResult.isFailure) {
            return@withContext Result.failure(apkResult.exceptionOrNull()!!)
        }
        val apkFile = apkResult.getOrThrow()

        stageAndCommitApk(
            context = context,
            verifiedApkFile = apkFile,
            expectedSha256 = expectedSha256,
            expectedSignerSha256 = expectedSigner,
            statusIntentSender = statusIntentSender
        )
    }

    fun stageAndCommitApk(
        context: Context,
        verifiedApkFile: File,
        expectedSha256: String,
        expectedSignerSha256: String?,
        statusIntentSender: IntentSender? = null
    ): Result<Int> {
        return runCatching {
            if (!verifyFileSha256(verifiedApkFile, expectedSha256, deleteOnMismatch = true)) {
                throw SecurityException("Refusing to stage APK: SHA-256 verification failed.")
            }
            val signerPin = expectedSignerSha256?.let { normalizeSha256Hex(it) }
                ?: throw SecurityException("Refusing to stage APK without pinned signing certificate SHA-256.")
            if (!verifyApkArchiveSignature(context, verifiedApkFile, signerPin)) {
                verifiedApkFile.delete()
                throw SecurityException("Refusing to stage APK: signing certificate mismatch.")
            }

            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setSize(verifiedApkFile.length())
            }
            val sessionId = installer.createSession(params)
            val session = installer.openSession(sessionId)
            try {
                FileInputStream(verifiedApkFile).use { input ->
                    session.openWrite("base.apk", 0, verifiedApkFile.length()).use { output ->
                        input.copyTo(output, bufferSize = 8192)
                        session.fsync(output)
                    }
                }
                val sender = statusIntentSender ?: createInstallStatusIntentSender(context, sessionId)
                session.commit(sender)
                sessionId
            } catch (t: Throwable) {
                runCatching { session.abandon() }
                throw t
            }
        }
    }

    private fun createInstallStatusIntentSender(context: Context, sessionId: Int): IntentSender {
        val intent = Intent(context, PackageInstallStatusReceiver::class.java).apply {
            action = ACTION_INSTALL_COMMIT
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getBroadcast(context, sessionId, intent, flags).intentSender
    }

    private fun downloadText(url: String): String {
        val request = Request.Builder()
            .url(url)
            .header("User-Agent", SedniumBrandConfig.USER_AGENT)
            .build()
        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw IllegalStateException("HTTP ${response.code} fetching $url")
            }
            return response.body?.string().orEmpty()
        }
    }

    private fun downloadBinary(
        url: String,
        destFile: File,
        expectedSize: Long,
        onProgress: ((Float) -> Unit)?
    ) {
        val request = Request.Builder()
            .url(url)
            .header("User-Agent", SedniumBrandConfig.USER_AGENT)
            .build()
        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw IllegalStateException("HTTP ${response.code} downloading $url")
            }
            val body = response.body ?: throw IllegalStateException("Empty body from $url")
            val total = if (body.contentLength() > 0L) body.contentLength() else expectedSize
            var downloaded = 0L
            val buffer = ByteArray(16 * 1024)
            body.byteStream().use { input ->
                FileOutputStream(destFile).use { output ->
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        downloaded += read
                        if (total > 0L) {
                            onProgress?.invoke((downloaded.toFloat() / total.toFloat()).coerceIn(0f, 1f))
                        }
                    }
                    output.flush()
                }
            }
            onProgress?.invoke(1f)
        }
    }
}
