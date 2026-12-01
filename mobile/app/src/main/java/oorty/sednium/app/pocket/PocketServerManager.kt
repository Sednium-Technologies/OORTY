package oorty.sednium.app.pocket

import android.content.Context
import android.net.Uri
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import oorty.sednium.app.api.LiteRtHelper
import oorty.sednium.app.api.LlamaHelper
import oorty.sednium.app.api.OortyNativeEngine
import oorty.sednium.app.model.LocalExecutionDevice
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.service.ModelRunnerService
import oorty.sednium.app.vault.EmbeddingEngine
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * Central orchestrator for Pocket Server.
 * Manages multi-engine lifecycles (ONNX System 1, GGUF llama.cpp, LiteRT-LM, EmbeddingGemma),
 * OpenAI-compatible HTTP daemon, hardware acceleration mapping, and foreground LMK immunity.
 */
class PocketServerManager private constructor(context: Context) {

    companion object {
        private const val TAG = "PocketServerManager"

        @Volatile
        private var INSTANCE: PocketServerManager? = null

        fun getInstance(context: Context): PocketServerManager {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: PocketServerManager(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    private val appContext = context.applicationContext
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())

    val engine = LayaOnnxEngine(appContext)
    val needleEngine = NeedleToolEngine(appContext)
    val downloader = ModelDownloader(appContext)

    private var activeLlamaHelper: LlamaHelper? = null
    private var activeLiteRtHelper: LiteRtHelper? = null

    private val _uiState = MutableStateFlow(
        PocketServerUiState(
            localIpAddress = getDeviceIpAddress()
        )
    )
    val uiState: StateFlow<PocketServerUiState> = _uiState.asStateFlow()

    private var httpServer: PocketHttpServer? = null
    private val downloadJobs = mutableMapOf<String, Job>()

    init {
        // Discover any user-installed models from storage
        refreshDiscoveredModels()

        // Refresh initial model download states
        refreshDownloadStates()

        // Initialize active model engine
        loadActiveModel()

        // Auto-initialize Needle tool calling engine if needle_3.onnx exists locally
        scope.launch(Dispatchers.IO) {
            val needleFile = File(appContext.filesDir, NeedleToolEngine.FILE_NAME)
            if (needleFile.exists() && needleFile.length() > 0) {
                needleEngine.loadModel(needleFile, useNnapi = true)
            }
        }

        // Register stop listener from notification
        val existingListener = ModelRunnerService.onStopRequested
        ModelRunnerService.onStopRequested = {
            existingListener?.invoke()
            if (_uiState.value.isServerRunning) {
                stopServer()
            }
        }
    }

    fun getSelectedModel(): PocketModelInfo {
        val selectedId = _uiState.value.selectedModelId
        return _uiState.value.allModels.find { it.id == selectedId } ?: AVAILABLE_POCKET_MODELS.first()
    }

    fun getModelFile(model: PocketModelInfo): File {
        if (model.isUserDiscovered && model.localFilePath != null) {
            val f = File(model.localFilePath)
            if (f.exists()) return f
        }
        return downloader.getModelFile(model)
    }

    fun selectModel(modelId: String) {
        val model = _uiState.value.allModels.find { it.id == modelId } ?: return
        _uiState.update { it.copy(selectedModelId = modelId) }
        loadActiveModel()

        if (_uiState.value.isServerRunning) {
            ModelRunnerService.updateStatus(
                appContext,
                "Pocket Server active (${model.name}) on port ${_uiState.value.port}"
            )
        }
    }

    fun setHardwareAcceleration(providerName: String) {
        _uiState.update { it.copy(hardwareAcceleration = providerName) }
        loadActiveModel()
    }

    private fun loadActiveModel() {
        val model = getSelectedModel()
        val file = getModelFile(model)
        val hwProvider = _uiState.value.hardwareAcceleration
        val useNnapi = hwProvider.startsWith("NNAPI")

        val executionDevice = when {
            hwProvider.startsWith("GPU") -> LocalExecutionDevice.GPU
            hwProvider.startsWith("NNAPI") -> LocalExecutionDevice.NPU
            else -> LocalExecutionDevice.CPU
        }
        val cpuThreads = OortyNativeEngine.getOptimalThreadCount().coerceIn(2, 6)

        scope.launch(Dispatchers.IO) {
            when (model.engineType) {
                PocketModelEngineType.ONNX_SYSTEM_1 -> {
                    activeLlamaHelper?.unloadModel()
                    activeLlamaHelper = null
                    activeLiteRtHelper?.unloadModel()
                    activeLiteRtHelper = null
                    engine.loadModel(file, model.id, useNnapi)
                }
                PocketModelEngineType.GGUF_LLM -> {
                    activeLiteRtHelper?.unloadModel()
                    activeLiteRtHelper = null
                    engine.unload()

                    if (file.exists() && file.length() > 0) {
                        val llama = LlamaHelper(
                            context = appContext,
                            uri = Uri.fromFile(file),
                            executionDevice = executionDevice,
                            cpuThreads = cpuThreads
                        )
                        activeLlamaHelper = llama
                        llama.loadModel(Uri.fromFile(file), preferredDevice = executionDevice)
                    }
                }
                PocketModelEngineType.LITERT_LLM -> {
                    activeLlamaHelper?.unloadModel()
                    activeLlamaHelper = null
                    engine.unload()

                    if (file.exists() && file.length() > 0) {
                        val liteRt = LiteRtHelper(
                            context = appContext,
                            uri = Uri.fromFile(file),
                            executionDevice = executionDevice,
                            cpuThreads = cpuThreads
                        )
                        activeLiteRtHelper = liteRt
                        liteRt.loadModel(Uri.fromFile(file), preferredDevice = executionDevice)
                    }
                }
                PocketModelEngineType.EMBEDDING -> {
                    activeLlamaHelper?.unloadModel()
                    activeLlamaHelper = null
                    activeLiteRtHelper?.unloadModel()
                    activeLiteRtHelper = null
                    engine.unload()

                    if (file.exists() && file.length() > 0) {
                        EmbeddingEngine.attachModel(file, appContext)
                    }
                }
                PocketModelEngineType.TOOL_CALLING -> {
                    activeLlamaHelper?.unloadModel()
                    activeLlamaHelper = null
                    activeLiteRtHelper?.unloadModel()
                    activeLiteRtHelper = null
                    engine.unload()
                    needleEngine.loadModel(file, useNnapi)
                }
                PocketModelEngineType.DIFFUSION_IMAGE -> {
                    activeLlamaHelper?.unloadModel()
                    activeLlamaHelper = null
                    activeLiteRtHelper?.unloadModel()
                    activeLiteRtHelper = null
                    engine.unload()
                    NyxDiffusionEngine.getInstance(appContext).loadModel(file)
                }
            }
        }
    }

    fun refreshDiscoveredModels() {
        val discovered = discoverStorageModels(appContext)
        _uiState.update { current ->
            current.copy(
                discoveredModels = discovered,
                localIpAddress = getDeviceIpAddress()
            )
        }
        refreshDownloadStates()
    }

    fun refreshDownloadStates() {
        val all = _uiState.value.allModels
        val states = all.associate { model ->
            val file = getModelFile(model)
            val isReady = file.exists() && file.isFile && file.length() > 100 * 1024
            model.id to (if (isReady) DownloadState.Ready else DownloadState.Idle)
        }
        _uiState.update { current ->
            current.copy(
                downloadStates = current.downloadStates + states,
                localIpAddress = getDeviceIpAddress()
            )
        }
    }

    fun startDownload(model: PocketModelInfo) {
        if (downloadJobs[model.id]?.isActive == true) return

        _uiState.update { state ->
            val updated = state.downloadStates.toMutableMap()
            updated[model.id] = DownloadState.Downloading(0f, 0L, model.sizeBytes)
            state.copy(downloadStates = updated)
        }

        val job = scope.launch(Dispatchers.IO) {
            val result = downloader.downloadModel(model) { progress, downloaded, total ->
                _uiState.update { state ->
                    val updated = state.downloadStates.toMutableMap()
                    updated[model.id] = DownloadState.Downloading(progress, downloaded, total)
                    state.copy(downloadStates = updated)
                }
            }

            result.fold(
                onSuccess = {
                    _uiState.update { state ->
                        val updated = state.downloadStates.toMutableMap()
                        updated[model.id] = DownloadState.Ready
                        state.copy(downloadStates = updated)
                    }
                    if (_uiState.value.selectedModelId == model.id) {
                        loadActiveModel()
                    }
                },
                onFailure = { err ->
                    Log.w(TAG, "Download failed for ${model.name}: ${err.message}")
                    _uiState.update { state ->
                        val updated = state.downloadStates.toMutableMap()
                        updated[model.id] = DownloadState.Error(err.message ?: "Download failed")
                        state.copy(downloadStates = updated)
                    }
                }
            )
            downloadJobs.remove(model.id)
        }
        downloadJobs[model.id] = job
    }

    fun cancelDownload(modelId: String) {
        downloader.cancelDownload(modelId)
        downloadJobs.remove(modelId)?.cancel()
        _uiState.update { state ->
            val updated = state.downloadStates.toMutableMap()
            updated[modelId] = DownloadState.Idle
            state.copy(downloadStates = updated)
        }
    }

    fun deleteModel(model: PocketModelInfo) {
        cancelDownload(model.id)
        downloader.deleteModel(model)
        _uiState.update { state ->
            val updated = state.downloadStates.toMutableMap()
            updated[model.id] = DownloadState.Idle
            state.copy(downloadStates = updated)
        }
        if (_uiState.value.selectedModelId == model.id) {
            loadActiveModel()
        }
    }

    suspend fun generateCompletion(
        prompt: String,
        maxTokens: Int = 1024,
        temperature: Float = 0.7f,
        systemInstruction: String = "",
        onToken: (String) -> Unit
    ): String {
        val model = getSelectedModel()
        return when (model.engineType) {
            PocketModelEngineType.GGUF_LLM -> {
                val llama = activeLlamaHelper
                if (llama != null && llama.isLoaded.value) {
                    val sb = StringBuilder()
                    llama.generateStream(
                        prompt = prompt,
                        systemInstruction = systemInstruction,
                        temperature = temperature,
                        maxTokens = maxTokens
                    ).collect { token ->
                        sb.append(token)
                        onToken(token)
                    }
                    sb.toString()
                } else {
                    val fallback = "Model '${model.name}' weights not loaded or not found in storage."
                    onToken(fallback)
                    fallback
                }
            }
            PocketModelEngineType.LITERT_LLM -> {
                val liteRt = activeLiteRtHelper
                if (liteRt != null && liteRt.isLoaded.value) {
                    val sb = StringBuilder()
                    liteRt.generateStream(
                        prompt = prompt,
                        systemInstruction = systemInstruction,
                        temperature = temperature,
                        maxTokens = maxTokens
                    ).collect { token ->
                        sb.append(token)
                        onToken(token)
                    }
                    sb.toString()
                } else {
                    val fallback = "LiteRT model '${model.name}' weights not loaded or not found in storage."
                    onToken(fallback)
                    fallback
                }
            }
            PocketModelEngineType.ONNX_SYSTEM_1 -> {
                val route = engine.route(prompt)
                val result = "Intent classification: $route (System 1 Active)"
                onToken(result)
                result
            }
            PocketModelEngineType.EMBEDDING -> {
                val vector = EmbeddingEngine.embed(prompt)
                val result = "Dense embedding computed (${vector.size} dimensions). Query /v1/embeddings to retrieve vectors."
                onToken(result)
                result
            }
            PocketModelEngineType.TOOL_CALLING -> {
                val result = "Needle 3 (Cactus Compute): Tool-calling engine active. Ready for function argument schema validation and tool dispatch."
                onToken(result)
                result
            }
            PocketModelEngineType.DIFFUSION_IMAGE -> {
                val result = "Nyx Image (23.19M ONNX): Discrete Masked Diffusion Image Generator active. Use /image or 'draw <prompt>' to synthesize 16×16 retro game sprites in 16 steps."
                onToken(result)
                result
            }
        }
    }

    fun getActiveModelSystemPromptNotice(): String {
        if (!_uiState.value.isServerRunning) return ""
        val model = getSelectedModel()
        val endpoint = "http://${_uiState.value.localIpAddress}:${_uiState.value.port}"
        return "\n\n[Active Pocket Server / Local Companion]:\n" +
            "Pocket Server is running locally at $endpoint serving '${model.name}' (${model.engineType.displayName}).\n" +
            "Companion capabilities: ${model.description}\n" +
            "Coordinate your tool dispatch, schema verification, and offloading decisions with this local companion."
    }

    fun generateEmbedding(text: String): FloatArray {
        return EmbeddingEngine.embed(text)
    }

    fun startServer() {
        if (_uiState.value.isServerRunning) return

        loadActiveModel()

        val activeModel = getSelectedModel()
        val server = PocketHttpServer(
            port = _uiState.value.port,
            layaEngine = engine,
            getActiveModel = { getSelectedModel() },
            getHardwareProvider = { _uiState.value.hardwareAcceleration },
            generateCompletion = { prompt, maxTokens, temperature, systemInstruction, onToken ->
                generateCompletion(prompt, maxTokens, temperature, systemInstruction, onToken)
            },
            generateEmbedding = { text ->
                generateEmbedding(text)
            },
            getAllModels = { _uiState.value.allModels },
            onTelemetryUpdate = { latencyMs, tokensSaved ->
                recordTelemetry(latencyMs, tokensSaved)
            },
            context = appContext,
            needleEngine = needleEngine
        )

        if (server.start()) {
            httpServer = server
            val ip = getDeviceIpAddress()
            _uiState.update { it.copy(isServerRunning = true, localIpAddress = ip) }

            // LMK Immunity Notification
            ModelRunnerService.start(
                context = appContext,
                modelName = "Pocket Server (${activeModel.name})",
                provider = ModelProvider.LOCAL_ONNX,
                customStatus = "Pocket Server listening on http://$ip:${_uiState.value.port}"
            )
        }
    }

    fun stopServer() {
        httpServer?.stop()
        httpServer = null
        _uiState.update { it.copy(isServerRunning = false) }
        ModelRunnerService.stop(appContext)
    }

    private fun recordTelemetry(latencyMs: Long, tokensSaved: Long) {
        _uiState.update { state ->
            val prev = state.telemetry
            val newTotal = prev.totalRequests + 1
            val newAvg = if (newTotal == 1L) {
                latencyMs.toFloat()
            } else {
                (prev.averageLatencyMs * 0.85f) + (latencyMs * 0.15f)
            }
            val newSaved = prev.tokensSavedEstimate + tokensSaved
            state.copy(
                telemetry = ServerTelemetry(
                    totalRequests = newTotal,
                    averageLatencyMs = newAvg,
                    lastDecisionTime = System.currentTimeMillis(),
                    tokensSavedEstimate = newSaved
                )
            )
        }
    }

    private fun getDeviceIpAddress(): String {
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "127.0.0.1"
            for (nInterface in interfaces) {
                if (!nInterface.isUp || nInterface.isLoopback) continue
                val addresses = nInterface.inetAddresses
                for (addr in addresses) {
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val host = addr.hostAddress
                        if (host != null && !host.startsWith("127.")) {
                            return host
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Error acquiring device IP: ${e.message}")
        }
        return "127.0.0.1"
    }
}
