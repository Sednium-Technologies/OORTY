package oorty.sednium.app.api

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.withContext
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.GgufModelInfo
import oorty.sednium.app.model.LocalExecutionDevice
import oorty.sednium.app.model.RuntimeEngineKind
import oorty.sednium.app.update.AndroidRuntimeManager
import oorty.sednium.app.update.RuntimeStatus
import java.io.File

/**
 * ExecuTorch (.pte) on-device runtime helper for Oorty.
 * Strictly W^X-compliant: executes only via a verified signed Runtime Plugin APK
 * (`oorty.sednium.runtime.executorch`) or an authorized Termux bridge (`com.termux`).
 * Never emits synthetic/placeholder tokens when the runtime is absent.
 */
class ExecuTorchHelper(
    private val context: Context,
    private val uri: Uri? = null,
    private val executionDevice: LocalExecutionDevice = LocalExecutionDevice.GPU,
    private val cpuThreads: Int = 2
) {
    private val _isLoaded = MutableStateFlow(false)
    val isLoaded: StateFlow<Boolean> = _isLoaded.asStateFlow()

    private val _isLoading = MutableStateFlow(false)
    val isLoading: StateFlow<Boolean> = _isLoading.asStateFlow()

    private val _loadProgress = MutableStateFlow(0f)
    val loadProgress: StateFlow<Float> = _loadProgress.asStateFlow()

    private val _tokensPerSecond = MutableStateFlow(0f)
    val tokensPerSecond: StateFlow<Float> = _tokensPerSecond.asStateFlow()

    private val _errorMessage = MutableStateFlow<String?>(null)
    val errorMessage: StateFlow<String?> = _errorMessage.asStateFlow()

    private val _modelInfo = MutableStateFlow<GgufModelInfo?>(null)
    val modelInfo: StateFlow<GgufModelInfo?> = _modelInfo.asStateFlow()

    private var loadedUri: Uri = uri ?: Uri.EMPTY
    private var activeRuntimeStatus: RuntimeStatus? = null
    @Volatile private var isGenerating = false

    init {
        if (uri != null && uri != Uri.EMPTY) {
            parseUriInfo(uri)
        }
    }

    private fun parseUriInfo(targetUri: Uri) {
        val fileName = targetUri.lastPathSegment?.substringAfterLast("/") ?: "model.pte"
        var fileSize = 0L
        try {
            if (targetUri.scheme == "content") {
                context.contentResolver.openFileDescriptor(targetUri, "r")?.use {
                    fileSize = it.statSize
                }
            } else {
                val file = File(targetUri.path ?: targetUri.toString())
                if (file.exists()) {
                    fileSize = file.length()
                }
            }
        } catch (_: Exception) {
            fileSize = 0L
        }

        val estimatedParams = when {
            fileSize > (2.5 * 1024 * 1024 * 1024).toLong() -> 3.5f
            fileSize > (1.2 * 1024 * 1024 * 1024).toLong() -> 2.0f
            fileSize > 500L * 1024 * 1024 -> 1.0f
            else -> 0.5f
        }

        _modelInfo.value = GgufModelInfo(
            fileName = fileName,
            fileSizeBytes = fileSize,
            estimatedParamsBillion = estimatedParams,
            quantType = "ExecuTorch PTE"
        )
    }

    suspend fun loadModel(
        targetUri: Uri = uri ?: Uri.EMPTY,
        preferredDevice: LocalExecutionDevice = executionDevice
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (targetUri == Uri.EMPTY) {
            val err = "No valid ExecuTorch (.pte) model URI provided"
            _errorMessage.value = err
            return@withContext Result.failure(IllegalArgumentException(err))
        }

        _isLoading.value = true
        _isLoaded.value = false
        _errorMessage.value = null
        _loadProgress.value = 0.1f

        try {
            parseUriInfo(targetUri)
            _loadProgress.value = 0.3f

            if (targetUri.scheme == "content") {
                context.contentResolver.openFileDescriptor(targetUri, "r")?.close()
                    ?: throw IllegalArgumentException("Cannot open file descriptor for $targetUri")
            } else {
                val file = File(targetUri.path ?: targetUri.toString())
                if (!file.exists()) throw IllegalArgumentException("File not found: ${file.absolutePath}")
            }

            OortyNativeEngine.bindThreadToBigCores(0)
            _loadProgress.value = 0.6f

            val status = AndroidRuntimeManager.requireRuntime(context, RuntimeEngineKind.EXECUTORCH)
            activeRuntimeStatus = status
            loadedUri = targetUri

            _loadProgress.value = 1.0f
            _isLoaded.value = true
            _isLoading.value = false
            Result.success(true)
        } catch (t: Throwable) {
            activeRuntimeStatus = null
            _isLoaded.value = false
            _isLoading.value = false
            _loadProgress.value = 0f
            val msg = t.message ?: "Failed to initialize ExecuTorch runtime"
            _errorMessage.value = msg
            Result.failure(t)
        }
    }

    fun generateStream(
        prompt: String,
        systemInstruction: String = "",
        history: List<ChatMessage> = emptyList(),
        temperature: Float = 0.7f,
        maxTokens: Int = 2048
    ): Flow<String> {
        val status = runCatching {
            activeRuntimeStatus?.takeIf { it.installed }
                ?: AndroidRuntimeManager.requireRuntime(context, RuntimeEngineKind.EXECUTORCH)
        }.getOrElse { err ->
            return flow { throw err }
        }

        if (!_isLoaded.value) {
            return flow {
                throw IllegalStateException("ExecuTorch model is not loaded into memory")
            }
        }

        OortyNativeEngine.bindThreadToBigCores(0)
        isGenerating = true
        val startTime = System.currentTimeMillis()
        var emittedTokens = 0

        return RuntimePluginBridge.streamViaVerifiedRuntime(
            context = context,
            engine = RuntimeEngineKind.EXECUTORCH,
            status = status,
            modelUri = loadedUri,
            prompt = prompt,
            systemInstruction = systemInstruction,
            temperature = temperature,
            maxTokens = maxTokens,
            cpuThreads = cpuThreads
        ).onEach {
            emittedTokens++
            val elapsedSec = (System.currentTimeMillis() - startTime) / 1000f
            if (elapsedSec > 0.05f) {
                _tokensPerSecond.value = emittedTokens / elapsedSec
            }
        }
    }

    fun stopGeneration() {
        isGenerating = false
    }

    fun unloadModel() {
        stopGeneration()
        activeRuntimeStatus = null
        _isLoaded.value = false
        _isLoading.value = false
        _loadProgress.value = 0f
        _tokensPerSecond.value = 0f
    }
}
