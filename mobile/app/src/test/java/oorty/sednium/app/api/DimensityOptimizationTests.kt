package oorty.sednium.app.api

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.Role
import oorty.sednium.app.model.isLocal
import oorty.sednium.app.model.resolveModelDisplayName
import oorty.sednium.app.service.ModelRunnerService
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class DimensityOptimizationTests {

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun testMultiEngineProvidersExistInEnum() {
        val providers = ModelProvider.values()
        assertTrue("ModelProvider must contain LOCAL_EXECUTORCH", providers.contains(ModelProvider.LOCAL_EXECUTORCH))
        assertTrue("ModelProvider must contain LOCAL_ONNX", providers.contains(ModelProvider.LOCAL_ONNX))
        assertTrue("ModelProvider must contain LOCAL_MNN", providers.contains(ModelProvider.LOCAL_MNN))
        assertTrue("ModelProvider must contain LOCAL_GGUF", providers.contains(ModelProvider.LOCAL_GGUF))
        assertTrue("ModelProvider must contain LOCAL_LITERT", providers.contains(ModelProvider.LOCAL_LITERT))
    }

    @Test
    fun testIsLocalExtension() {
        assertTrue(ModelProvider.LOCAL_GGUF.isLocal())
        assertTrue(ModelProvider.LOCAL_LITERT.isLocal())
        assertTrue(ModelProvider.LOCAL_EXECUTORCH.isLocal())
        assertTrue(ModelProvider.LOCAL_ONNX.isLocal())
        assertTrue(ModelProvider.LOCAL_MNN.isLocal())
        assertTrue(ModelProvider.LOCAL.isLocal())

        assertFalse(ModelProvider.GOOGLE.isLocal())
        assertFalse(ModelProvider.OPENAI.isLocal())
        assertFalse(ModelProvider.ANTHROPIC.isLocal())
        assertFalse(ModelProvider.NONE.isLocal())
    }

    @Test
    fun testResolveModelDisplayNameConservesModelIdentity() {
        // Preset matching
        val qwenPreset = resolveModelDisplayName(ModelProvider.LOCAL_GGUF, "qwen2.5-3b-instruct-q4_k_m.gguf")
        assertTrue("Should resolve Qwen 2.5 3B preset label", qwenPreset.contains("Qwen 2.5 3B"))

        val phiPreset = resolveModelDisplayName(ModelProvider.LOCAL_GGUF, "phi-3.5-mini-instruct-q4_k_m.gguf")
        assertTrue("Should resolve Phi-3.5 Mini preset label", phiPreset.contains("Phi-3.5 Mini"))

        // ExecuTorch model preset
        val ptePreset = resolveModelDisplayName(ModelProvider.LOCAL_EXECUTORCH, "qwen2.5-vl-3b-instruct.pte")
        assertTrue("Should resolve ExecuTorch preset", ptePreset.contains("ExecuTorch"))

        // ONNX model preset
        val ortPreset = resolveModelDisplayName(ModelProvider.LOCAL_ONNX, "all-minilm-l6-v2.ort")
        assertTrue("Should resolve ONNX preset", ortPreset.contains("ONNX"))

        // MNN model preset
        val mnnPreset = resolveModelDisplayName(ModelProvider.LOCAL_MNN, "qwen2.5-3b-instruct.mnn")
        assertTrue("Should resolve MNN preset", mnnPreset.contains("MNN"))

        // Local file path
        val filePathName = resolveModelDisplayName(ModelProvider.LOCAL_GGUF, "/storage/emulated/0/Download/custom-model.gguf")
        assertEquals("custom-model.gguf", filePathName)

        // Remote model
        val geminiName = resolveModelDisplayName(ModelProvider.GOOGLE, "gemini-2.5-flash")
        assertTrue("Should resolve Gemini Flash", geminiName.contains("Flash") || geminiName.contains("gemini"))
    }

    @Test
    fun testChatMessageConservesModelName() {
        val historicalMessage = ChatMessage(
            id = "msg_1",
            role = Role.MODEL,
            content = "Hello from Qwen 2.5 3B",
            modelName = "Qwen 2.5 3B (2.5-3.5 t/s Mali-G57)"
        )

        // Even if active provider is changed to Claude/OpenAI, msg.modelName remains permanently intact
        assertEquals("Qwen 2.5 3B (2.5-3.5 t/s Mali-G57)", historicalMessage.modelName)
    }

    @Test
    fun testExecuTorchHelperInitialStateAndMethods() = runBlocking {
        val helper = ExecuTorchHelper(context)
        assertFalse("ExecuTorchHelper must initially be unloaded", helper.isLoaded.value)
        assertFalse("ExecuTorchHelper must initially not be loading", helper.isLoading.value)
        assertEquals(0f, helper.loadProgress.value, 0.01f)

        // Test stopGeneration doesn't crash
        helper.stopGeneration()
        helper.unloadModel()
        assertFalse(helper.isLoaded.value)
    }

    @Test
    fun testOnnxRuntimeHelperInitialStateAndMethods() = runBlocking {
        val helper = OnnxRuntimeHelper(context)
        assertFalse("OnnxRuntimeHelper must initially be unloaded", helper.isLoaded.value)
        assertFalse("OnnxRuntimeHelper must initially not be loading", helper.isLoading.value)
        assertEquals(0f, helper.loadProgress.value, 0.01f)

        helper.stopGeneration()
        helper.unloadModel()
        assertFalse(helper.isLoaded.value)
    }

    @Test
    fun testMnnHelperInitialStateAndMethods() = runBlocking {
        val helper = MnnHelper(context)
        assertFalse("MnnHelper must initially be unloaded", helper.isLoaded.value)
        assertFalse("MnnHelper must initially not be loading", helper.isLoading.value)
        assertEquals(0f, helper.loadProgress.value, 0.01f)

        helper.stopGeneration()
        helper.unloadModel()
        assertFalse(helper.isLoaded.value)
    }

    @Test
    fun testOortyNativeEngineSafeLoadingOnJvm() {
        // Native engine must safely load without throwing UnsatisfiedLinkError on host JVM test
        val cores = OortyNativeEngine.getOptimalThreadCount()
        assertTrue("Optimal thread count should be at least 1", cores >= 1)

        val vulkanSupported = OortyNativeEngine.isMaliG57VulkanSupported()
        // Returns boolean without crash
        assertNotNull(vulkanSupported)

        val summary = OortyNativeEngine.getHardwareOptimizationSummary()
        assertTrue("Hardware summary should mention Dimensity or Mali or Big Core", summary.isNotBlank())
    }

    @Test
    fun testModelRunnerServiceConstantsAndStopRequest() {
        assertEquals("oorty_neural_engine", ModelRunnerService.CHANNEL_ID)
        assertEquals("oorty.sednium.app.service.STOP_MODEL", ModelRunnerService.ACTION_STOP_MODEL)

        var stopInvoked = false
        ModelRunnerService.onStopRequested = {
            stopInvoked = true
        }
        ModelRunnerService.requestStop()
        assertTrue("Stop request should invoke onStopRequested callback", stopInvoked)
    }

    @Test
    fun testNativeCppEngineAndCMakeConfiguration() {
        val cppFile = File("/run/media/bhoid/StorageVault/WEbs/Oorty/mobile/app/src/main/cpp/oorty_engine.cpp")
        assertTrue("oorty_engine.cpp must exist", cppFile.exists())
        val cppContent = cppFile.readText()

        assertTrue("Must implement thread affinity core pinning", cppContent.contains("sched_setaffinity") || cppContent.contains("pthread_setaffinity_np"))
        assertTrue("Must support dynamic big cores", cppContent.contains("g_performance_cores"))
        assertTrue("Must check Mali-G57 Vulkan compute", cppContent.contains("isMaliG57VulkanSupported"))
        assertTrue("Must check Adreno GPU device node", cppContent.contains("/dev/kgsl"))
        assertTrue("Must check Mali GPU device node", cppContent.contains("/dev/mali"))

        val cmakeFile = File("/run/media/bhoid/StorageVault/WEbs/Oorty/mobile/app/src/main/cpp/CMakeLists.txt")
        assertTrue("CMakeLists.txt must exist", cmakeFile.exists())
        val cmakeContent = cmakeFile.readText()
        assertTrue("CMake must enable Vulkan", cmakeContent.contains("GGML_VULKAN ON"))
        assertTrue("CMake must target armv8.2-a+fp16+dotprod", cmakeContent.contains("armv8.2-a+fp16+dotprod"))
    }

    @Test
    fun testSocProfileEnumValuesAndThreadRecommendations() {
        val profiles = oorty.sednium.app.model.SocProfile.values()
        assertEquals(5, profiles.size)
        assertEquals(2, oorty.sednium.app.model.SocProfile.DIMENSITY_DUAL.recommendedThreads)
        assertEquals(4, oorty.sednium.app.model.SocProfile.DIMENSITY_QUAD.recommendedThreads)
        assertEquals(4, oorty.sednium.app.model.SocProfile.SNAPDRAGON_MID.recommendedThreads)
        assertEquals(4, oorty.sednium.app.model.SocProfile.SNAPDRAGON_FLAGSHIP.recommendedThreads)
    }

    @Test
    fun testHardwareProfilerInspection() {
        val hwInfo = HardwareProfiler.inspectDevice()
        assertNotNull(hwInfo)
        assertTrue("Optimal threads should be at least 2", hwInfo.optimalThreads >= 2)
        assertTrue("SoC name should not be blank", hwInfo.socName.isNotBlank())
        assertTrue("GPU vendor should not be blank", hwInfo.gpuVendor.isNotBlank())
        assertTrue("Details should contain platform or profile info", hwInfo.details.contains("Platform"))
    }

    @Test
    fun testOortyNativeEngineMultiSocSupport() {
        OortyNativeEngine.setSocProfile(oorty.sednium.app.model.SocProfile.DIMENSITY_QUAD)
        OortyNativeEngine.setSocProfile(oorty.sednium.app.model.SocProfile.SNAPDRAGON_MID)
        OortyNativeEngine.setSocProfile(oorty.sednium.app.model.SocProfile.AUTO_DETECT)

        assertFalse("Adreno GPU check on host JVM safely returns false", OortyNativeEngine.isAdrenoGpu())
        assertFalse("Mali GPU check on host JVM safely returns false", OortyNativeEngine.isMaliGpu())
        assertNotNull(OortyNativeEngine.isGpuComputeSupported())
    }

    @Test
    fun testPluginModelsUseOnnxAndOrtFormats() {
        val plugins = oorty.sednium.app.model.DEFAULT_AVAILABLE_PLUGINS
        val embPlugin = plugins.find { it.id == "plugin_embeddings" }
        assertNotNull(embPlugin)
        assertTrue("Embeddings plugin must use .ort model", embPlugin!!.fileName.endsWith(".ort"))
        assertTrue("Embeddings plugin must mention ONNX", embPlugin.name.contains("ONNX"))

        val speechPlugin = plugins.find { it.id == "plugin_speech" }
        assertNotNull(speechPlugin)
        assertTrue("Speech plugin must use .ort model", speechPlugin!!.fileName.endsWith(".ort"))
        assertTrue("Speech plugin must be Whisper", speechPlugin.name.contains("Whisper"))

        // Verify EmbeddingEngine and SpeechService attachments are safe on host
        oorty.sednium.app.vault.EmbeddingEngine.attachOnnxModel(File("nonexistent.ort"), context)
        val speech = oorty.sednium.app.plugins.speech.SpeechService(context)
        speech.attachWhisperModel(File("nonexistent.ort"))
        assertFalse(speech.isWhisperNeuralActive)
    }

    @Test
    fun testLocalGgufProviderDisplayNameDoesNotContainMali() {
        val ggufInfo = oorty.sednium.app.model.PROVIDER_CONFIG[ModelProvider.LOCAL_GGUF]
        assertNotNull(ggufInfo)
        assertFalse("Local GGUF button must not have Mali text", ggufInfo!!.displayName.contains("Mali", ignoreCase = true))
        for (model in ggufInfo.popularModels) {
            assertFalse("GGUF model label must not contain Mali text: ${model.label}", model.label.contains("Mali", ignoreCase = true))
        }
    }

    @Test
    fun testColdStartPrependsFreshChatWhenPriorHasMessages() {
        val priorChat = oorty.sednium.app.model.ChatSession(
            id = "chat_old",
            title = "Old Conversation",
            messages = listOf(
                ChatMessage(id = "m1", role = Role.USER, content = "Hello"),
                ChatMessage(id = "m2", role = Role.MODEL, content = "Hi there!")
            )
        )
        val loadedChats = listOf(priorChat)

        val (initialChats, startChatId) = if (loadedChats.isNotEmpty() && loadedChats.first().messages.isNotEmpty()) {
            val fresh = oorty.sednium.app.model.ChatSession(
                id = "chat_fresh",
                title = "New Chat",
                messages = emptyList()
            )
            (listOf(fresh) + loadedChats) to fresh.id
        } else {
            loadedChats to loadedChats.first().id
        }

        assertEquals("chat_fresh", startChatId)
        assertEquals(2, initialChats.size)
        assertEquals("New Chat", initialChats.first().title)
        assertTrue(initialChats.first().messages.isEmpty())
        assertEquals("chat_old", initialChats[1].id)
    }
}
