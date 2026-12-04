package oorty.sednium.app.api

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import oorty.sednium.app.TestPathResolver
import oorty.sednium.app.model.RuntimeEngineKind
import oorty.sednium.app.update.RuntimePluginMissingException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class LocalRuntimeNoMockTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun mnnHelperFailsWithRuntimePluginMissingExceptionAndEmitsZeroFakeTokens() = runBlocking {
        val dummyModel = tempFolder.newFile("qwen2.5-3b-instruct.mnn").apply {
            writeBytes(byteArrayOf(0x4D, 0x4E, 0x4E, 0x01))
        }
        val helper = MnnHelper(context = context, uri = Uri.fromFile(dummyModel))

        val loadResult = helper.loadModel()
        assertTrue("MnnHelper loadModel must fail when no signed plugin/Termux is installed", loadResult.isFailure)
        assertFalse(helper.isLoaded.value)
        assertTrue(loadResult.exceptionOrNull() is RuntimePluginMissingException)
        assertEquals(
            RuntimeEngineKind.MNN,
            (loadResult.exceptionOrNull() as RuntimePluginMissingException).engine
        )

        val emitted = mutableListOf<String>()
        var caught: Throwable? = null
        try {
            helper.generateStream("Say hello").collect { emitted.add(it) }
        } catch (t: Throwable) {
            caught = t
        }
        assertTrue("generateStream must throw RuntimePluginMissingException", caught is RuntimePluginMissingException)
        assertTrue("MnnHelper must emit zero synthetic tokens", emitted.isEmpty())
    }

    @Test
    fun execuTorchHelperFailsWithRuntimePluginMissingExceptionAndEmitsZeroFakeTokens() = runBlocking {
        val dummyPte = tempFolder.newFile("llama-3.2-3b-instruct.pte").apply {
            writeBytes(byteArrayOf(0x50, 0x54, 0x45, 0x01))
        }
        val helper = ExecuTorchHelper(context = context, uri = Uri.fromFile(dummyPte))

        val loadResult = helper.loadModel()
        assertTrue("ExecuTorchHelper loadModel must fail when no signed plugin/Termux is installed", loadResult.isFailure)
        assertFalse(helper.isLoaded.value)
        assertTrue(loadResult.exceptionOrNull() is RuntimePluginMissingException)
        assertEquals(
            RuntimeEngineKind.EXECUTORCH,
            (loadResult.exceptionOrNull() as RuntimePluginMissingException).engine
        )

        val emitted = mutableListOf<String>()
        var caught: Throwable? = null
        try {
            helper.generateStream("Explain quantum computing").collect { emitted.add(it) }
        } catch (t: Throwable) {
            caught = t
        }
        assertTrue("generateStream must throw RuntimePluginMissingException", caught is RuntimePluginMissingException)
        assertTrue("ExecuTorchHelper must emit zero synthetic tokens", emitted.isEmpty())
    }

    @Test
    fun onnxRuntimeHelperFailsHonestlyWhenModelOrTokenizerArtifactsMissing() = runBlocking {
        val helperUnloaded = OnnxRuntimeHelper(context = context)
        val loadEmpty = helperUnloaded.loadModel()
        assertTrue(loadEmpty.isFailure)
        assertFalse(helperUnloaded.isLoaded.value)

        val emitted = mutableListOf<String>()
        var caught: Throwable? = null
        try {
            helperUnloaded.generateStream("Hello ONNX").toList().forEach { emitted.add(it) }
        } catch (t: Throwable) {
            caught = t
        }
        assertTrue("Unloaded OnnxRuntimeHelper must fail with RuntimePluginMissingException", caught is RuntimePluginMissingException)
        assertTrue("OnnxRuntimeHelper must emit zero synthetic tokens", emitted.isEmpty())

        // Even with a nonexistent .ort path, loadModel must fail cleanly and not pretend isLoaded=true
        val missingFile = File(tempFolder.root, "missing_model.ort")
        val missingHelper = OnnxRuntimeHelper(context = context, uri = Uri.fromFile(missingFile))
        val missingRes = missingHelper.loadModel()
        assertTrue(missingRes.isFailure)
        assertFalse(missingHelper.isLoaded.value)
    }

    @Test
    fun helperSourceFilesContainZeroPlaceholderWordLoopsOrSimulatedDelays() {
        val baseDir = "src/main/java/oorty/sednium/app/api"
        val mnnSrc = TestPathResolver.resolveRepoFile("$baseDir/MnnHelper.kt").readText()
        val pteSrc = TestPathResolver.resolveRepoFile("$baseDir/ExecuTorchHelper.kt").readText()
        val ortSrc = TestPathResolver.resolveRepoFile("$baseDir/OnnxRuntimeHelper.kt").readText()

        for ((name, src) in listOf("MnnHelper" to mnnSrc, "ExecuTorchHelper" to pteSrc, "OnnxRuntimeHelper" to ortSrc)) {
            assertFalse("$name must not contain fake word list", src.contains("val words = listOf("))
            assertFalse("$name must not contain fake delay loop", src.contains("delay(25)") || src.contains("delay(30)"))
            assertFalse("$name must not contain fake execution banner", src.contains("Execution via"))
            assertFalse("$name must not use Random() mock tokens", src.contains("Random("))
        }

        assertTrue("OnnxRuntimeHelper must wire OrtEnvironment and OrtSession", ortSrc.contains("OrtEnvironment") && ortSrc.contains("OrtSession"))
        assertTrue("MnnHelper must wire AndroidRuntimeManager", mnnSrc.contains("AndroidRuntimeManager"))
        assertTrue("ExecuTorchHelper must wire AndroidRuntimeManager", pteSrc.contains("AndroidRuntimeManager"))
    }
}
