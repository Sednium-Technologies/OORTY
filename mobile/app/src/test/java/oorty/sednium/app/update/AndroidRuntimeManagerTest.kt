package oorty.sednium.app.update

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest
import oorty.sednium.app.api.RuntimePluginBridge
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.RuntimeEngineKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows

@RunWith(AndroidJUnit4::class)
class AndroidRuntimeManagerTest {

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val trustedPin = SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256

    @Test
    fun wxContractAllowsImmutableApkPathsAndRejectsWritablePaths() {
        assertTrue(AndroidRuntimeManager.isWxCompliantLibraryPath("/data/app/~~abc==/oorty.sednium.runtime.mnn-1/lib/arm64"))
        assertTrue(AndroidRuntimeManager.isWxCompliantLibraryPath("/system/lib64"))
        assertTrue(AndroidRuntimeManager.isWxCompliantLibraryPath("/vendor/lib64"))

        // Android 15 targetSdk 35 W^X violations MUST be rejected
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath("/data/user/0/oorty.sednium.app/files/libmnn.so"))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath("/data/data/oorty.sednium.app/cache/runtime/lib.so"))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath("/data/user/0/oorty.sednium.app/code_cache/bin"))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath("/storage/emulated/0/Download/libmnn.so"))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath("/data/local/tmp/mnn"))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath("/data/app/../files/lib.so"))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath(""))
        assertFalse(AndroidRuntimeManager.isWxCompliantLibraryPath(null))
    }

    @Test
    fun signedPluginTakesPriorityOverTermuxAndBundled() {
        val signedCandidate = RuntimePluginCandidate(
            engine = RuntimeEngineKind.MNN,
            packageName = "oorty.sednium.runtime.mnn",
            versionName = "1.2.0",
            signerSha256 = trustedPin,
            nativeLibraryDir = "/data/app/~~xyz==/oorty.sednium.runtime.mnn-1/lib/arm64"
        )

        val resolution = AndroidRuntimeManager.resolveBestRuntime(
            engine = RuntimeEngineKind.MNN,
            candidates = listOf(signedCandidate),
            termuxAvailable = true,
            trustedSignerSha256 = trustedPin
        )

        assertTrue(resolution.status.installed)
        assertEquals(RuntimeAvailabilitySource.SIGNED_PLUGIN_APK, resolution.status.source)
        assertTrue(resolution.status.signerVerified)
        assertEquals("oorty.sednium.runtime.mnn", resolution.status.packageName)
        assertTrue(resolution.rejectedReasons.isEmpty())
    }

    @Test
    fun unsignedOrSpoofedPluginIsRejectedAndFallsBackToTermuxOrMissing() {
        val spoofedCandidate = RuntimePluginCandidate(
            engine = RuntimeEngineKind.EXECUTORCH,
            packageName = "oorty.sednium.runtime.executorch",
            versionName = "9.9.9",
            signerSha256 = "f".repeat(64),
            nativeLibraryDir = "/data/app/~~evil==/oorty.sednium.runtime.executorch-1/lib/arm64"
        )
        val unsignedCandidate = RuntimePluginCandidate(
            engine = RuntimeEngineKind.EXECUTORCH,
            packageName = "oorty.sednium.runtime.executorch.unsigned",
            versionName = "1.0.0",
            signerSha256 = null,
            nativeLibraryDir = "/data/app/~~nosig==/pkg/lib/arm64"
        )

        // When Termux is available, spoofed/unsigned plugins are rejected and Termux bridge is selected
        val withTermux = AndroidRuntimeManager.resolveBestRuntime(
            engine = RuntimeEngineKind.EXECUTORCH,
            candidates = listOf(spoofedCandidate, unsignedCandidate),
            termuxAvailable = true,
            trustedSignerSha256 = trustedPin
        )
        assertTrue(withTermux.status.installed)
        assertEquals(RuntimeAvailabilitySource.TERMUX_BRIDGE, withTermux.status.source)
        assertFalse(withTermux.status.signerVerified)
        assertEquals(2, withTermux.rejectedReasons.size)

        // When Termux is unavailable, status is MISSING
        val withoutTermux = AndroidRuntimeManager.resolveBestRuntime(
            engine = RuntimeEngineKind.EXECUTORCH,
            candidates = listOf(spoofedCandidate),
            termuxAvailable = false,
            trustedSignerSha256 = trustedPin
        )
        assertFalse(withoutTermux.status.installed)
        assertEquals(RuntimeAvailabilitySource.MISSING, withoutTermux.status.source)
        assertEquals(1, withoutTermux.rejectedReasons.size)
    }

    @Test
    fun signedPluginWithWritableNativeLibDirIsRejectedForWxViolation() {
        val wxViolatingCandidate = RuntimePluginCandidate(
            engine = RuntimeEngineKind.MNN,
            packageName = "oorty.sednium.runtime.mnn",
            versionName = "1.0.0",
            signerSha256 = trustedPin,
            nativeLibraryDir = "/data/user/0/oorty.sednium.app/files/mnn"
        )

        val res = AndroidRuntimeManager.resolveBestRuntime(
            engine = RuntimeEngineKind.MNN,
            candidates = listOf(wxViolatingCandidate),
            termuxAvailable = false,
            trustedSignerSha256 = trustedPin
        )
        assertFalse(res.status.installed)
        assertEquals(RuntimeAvailabilitySource.MISSING, res.status.source)
        assertTrue(res.rejectedReasons.first().contains("W^X"))
    }

    @Test
    fun robolectricTermuxBridgeRequiresPackageAndRunCommandPermission() {
        assertFalse(AndroidRuntimeManager.isTermuxBridgeAvailable(context))

        val shadowPm = Shadows.shadowOf(context.packageManager)
        val termuxInfo = PackageInfo().apply {
            packageName = AndroidRuntimeManager.TERMUX_PACKAGE
            versionName = "0.118.1"
        }
        shadowPm.installPackage(termuxInfo)

        // Installed without granted RUN_COMMAND permission -> still unavailable
        assertFalse(AndroidRuntimeManager.isTermuxBridgeAvailable(context))

        // Grant permission via Robolectric shadow application
        val app = ApplicationProvider.getApplicationContext<android.app.Application>()
        Shadows.shadowOf(app).grantPermissions(AndroidRuntimeManager.TERMUX_RUN_COMMAND_PERMISSION)
        assertTrue(AndroidRuntimeManager.isTermuxBridgeAvailable(context))
    }

    @Test
    fun allSevenRuntimeEnginesAreSupported() {
        val engines = RuntimeEngineKind.entries
        assertEquals(7, engines.size)
        assertTrue(engines.contains(RuntimeEngineKind.LLAMA_CPP))
        assertTrue(engines.contains(RuntimeEngineKind.ONNXRUNTIME))
        assertTrue(engines.contains(RuntimeEngineKind.LITERT))
        assertTrue(engines.contains(RuntimeEngineKind.MNN))
        assertTrue(engines.contains(RuntimeEngineKind.EXECUTORCH))
        assertTrue(engines.contains(RuntimeEngineKind.CLOUDFLARED))
        assertTrue(engines.contains(RuntimeEngineKind.BORE))
    }

    @Test
    fun termuxBridgeEmitsResultWhenResultFileIsPopulatedAndTimesOutCleanlyWhenEmpty() = runTest {
        val modelFile = File.createTempFile("mnn_model_", ".bin", context.cacheDir).apply {
            writeText("dummy-model")
        }
        val resultFile = File(context.cacheDir, "termux_test_result_${System.nanoTime()}.out")
        try {
            val status = RuntimeStatus(
                engine = RuntimeEngineKind.MNN,
                installed = true,
                source = RuntimeAvailabilitySource.TERMUX_BRIDGE,
                packageName = AndroidRuntimeManager.TERMUX_PACKAGE,
                termuxAvailable = true
            )

            // 1. When Termux service writes output to resultFile, flow emits it without throwing
            val writerThread = Thread {
                Thread.sleep(40)
                resultFile.writeText("termux-mnn-output")
            }
            writerThread.start()

            val tokens = RuntimePluginBridge.streamViaVerifiedRuntime(
                context = context,
                engine = RuntimeEngineKind.MNN,
                status = status,
                modelUri = Uri.fromFile(modelFile),
                prompt = "hi",
                systemInstruction = "",
                temperature = 0.7f,
                maxTokens = 32,
                cpuThreads = 4,
                termuxResultTimeoutMs = 2_000L,
                termuxPollIntervalMs = 20L,
                termuxResultFileProvider = { _, _ -> resultFile }
            ).toList()

            writerThread.join(1_000)
            assertEquals(listOf("termux-mnn-output"), tokens)
            assertFalse(resultFile.exists())

            val startedIntent: Intent? = Shadows.shadowOf(context as android.app.Application).nextStartedService
            assertEquals(AndroidRuntimeManager.TERMUX_RUN_COMMAND_ACTION, startedIntent?.action)
            assertEquals(resultFile.name, startedIntent?.getStringExtra("com.termux.RUN_COMMAND_RESULT_FILE_BASENAME"))

            // 2. When no result is written within bounded timeout, fails cleanly with timeout/config hint
            val missingResultFile = File(context.cacheDir, "termux_missing_${System.nanoTime()}.out")
            try {
                RuntimePluginBridge.streamViaVerifiedRuntime(
                    context = context,
                    engine = RuntimeEngineKind.MNN,
                    status = status,
                    modelUri = Uri.fromFile(modelFile),
                    prompt = "hi",
                    systemInstruction = "",
                    temperature = 0.7f,
                    maxTokens = 32,
                    cpuThreads = 4,
                    termuxResultTimeoutMs = 100L,
                    termuxPollIntervalMs = 20L,
                    termuxResultFileProvider = { _, _ -> missingResultFile }
                ).toList()
                fail("Expected RuntimePluginMissingException on Termux result timeout")
            } catch (ex: RuntimePluginMissingException) {
                assertTrue(ex.hint.contains("no result appeared"))
            }
        } finally {
            modelFile.delete()
            resultFile.delete()
        }
    }
}
