package oorty.sednium.app.api

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import oorty.sednium.app.model.ModelProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class LocalEngineZeroMockTests {

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun testLlamaHelperContainsNoCannedMockResponses() {
        val helperSourceFile = File("/run/media/bhoid/StorageVault/WEbs/Oorty/mobile/app/src/main/java/oorty/sednium/app/api/LlamaHelper.kt")
        val content = helperSourceFile.readText()

        // Verify all legacy hardcoded canned response mocks have been eliminated
        assertFalse("Must not contain canned 'strawberry' response", content.contains("strawberry has 3 'r's"))
        assertFalse("Must not contain canned 'hello' greeting", content.contains("Hello! I am your local AI assistant"))
        assertFalse("Must not contain canned 'Received on-device request' mock", content.contains("Received on-device request:"))
        assertFalse("Must not contain fake delay loop mocks", content.contains("delay(150)") && content.contains("mockResponse"))
        
        // Verify native bindings are hooked to org.nehuatl.llamacpp
        assertTrue("Must bind to org.nehuatl.llamacpp.LlamaHelper", content.contains("org.nehuatl.llamacpp.LlamaHelper"))
    }

    @Test
    fun testLiteRtHelperImplementationExistsAndIntegratesWithEdgeRuntime() {
        val liteRtSourceFile = File("/run/media/bhoid/StorageVault/WEbs/Oorty/mobile/app/src/main/java/oorty/sednium/app/api/LiteRtHelper.kt")
        assertTrue("LiteRtHelper.kt must exist", liteRtSourceFile.exists())
        val content = liteRtSourceFile.readText()

        assertTrue("Must reference LiteRT / TFLite runtime", content.contains("org.tensorflow.lite.Interpreter"))
        assertTrue("Must track memory load state", content.contains("isLoaded") && content.contains("isLoading"))
    }

    @Test
    fun testModelProviderEnumIncludesBothGgufAndLiteRt() {
        val providers = ModelProvider.values()
        assertTrue("ModelProvider must contain LOCAL_GGUF", providers.contains(ModelProvider.LOCAL_GGUF))
        assertTrue("ModelProvider must contain LOCAL_LITERT", providers.contains(ModelProvider.LOCAL_LITERT))
    }

    @Test
    fun testLlamaHelperInitialStateIsUnloaded() = runBlocking {
        val helper = LlamaHelper(context)
        assertFalse("Initial isLoaded state must be false", helper.isLoaded.value)
        assertFalse("Initial isLoading state must be false", helper.isLoading.value)
        assertEquals("Initial loadProgress must be 0", 0f, helper.loadProgress.value, 0.01f)
    }

    @Test
    fun testLiteRtLmAndMediaPipeGenAiZeroMockImplementationsExist() {
        val litertlmFile = File("/run/media/bhoid/StorageVault/WEbs/Oorty/mobile/app/src/main/java/oorty/sednium/app/api/LiteRtLmHelper.kt")
        assertTrue("LiteRtLmHelper.kt must exist", litertlmFile.exists())
        val litertlmContent = litertlmFile.readText()
        assertTrue("Must bind to com.google.ai.edge.litertlm.Engine", litertlmContent.contains("com.google.ai.edge.litertlm.Engine"))

        val mediaPipeFile = File("/run/media/bhoid/StorageVault/WEbs/Oorty/mobile/app/src/main/java/oorty/sednium/app/api/MediaPipeGenAiHelper.kt")
        assertTrue("MediaPipeGenAiHelper.kt must exist", mediaPipeFile.exists())
        val mediaPipeContent = mediaPipeFile.readText()
        assertTrue("Must bind to com.google.mediapipe.tasks.genai.llminference.LlmInference", mediaPipeContent.contains("com.google.mediapipe.tasks.genai.llminference.LlmInference"))
    }

    @Test
    fun testHardwareBackendAndKvCacheEnums() {
        val devices = oorty.sednium.app.model.LocalExecutionDevice.values()
        assertTrue("Must contain GPU", devices.contains(oorty.sednium.app.model.LocalExecutionDevice.GPU))
        assertTrue("Must contain NPU", devices.contains(oorty.sednium.app.model.LocalExecutionDevice.NPU))
        assertTrue("Must contain CPU", devices.contains(oorty.sednium.app.model.LocalExecutionDevice.CPU))

        val kvQuants = oorty.sednium.app.model.LocalKvCacheQuant.values()
        assertTrue("Must contain AUTO", kvQuants.contains(oorty.sednium.app.model.LocalKvCacheQuant.AUTO))
        assertTrue("Must contain Q8_0", kvQuants.contains(oorty.sednium.app.model.LocalKvCacheQuant.Q8_0))
        assertTrue("Must contain Q4_0", kvQuants.contains(oorty.sednium.app.model.LocalKvCacheQuant.Q4_0))
    }

    @Test
    fun testLiteRtHelperInitialStateIsUnloaded() = runBlocking {
        val helper = LiteRtHelper(context)
        assertFalse("Initial isLoaded state must be false", helper.isLoaded.value)
        assertFalse("Initial isLoading state must be false", helper.isLoading.value)
        assertEquals("Initial loadProgress must be 0", 0f, helper.loadProgress.value, 0.01f)
    }
}
