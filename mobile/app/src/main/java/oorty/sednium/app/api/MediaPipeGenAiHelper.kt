package oorty.sednium.app.api

import android.content.Context
import android.net.Uri
import com.google.mediapipe.tasks.genai.llminference.LlmInference
import com.google.mediapipe.tasks.genai.llminference.ProgressListener
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.withContext
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.GgufModelInfo
import oorty.sednium.app.model.LocalExecutionDevice
import oorty.sednium.app.model.Role
import java.io.File
import java.io.FileOutputStream

/**
 * Native MediaPipe GenAI runner for Oorty.
 * Executes `.task` LLM models on-device with GPU or CPU acceleration.
 */
class MediaPipeGenAiHelper(
    private val context: Context,
    private val uri: Uri? = null,
    private val executionDevice: LocalExecutionDevice = LocalExecutionDevice.GPU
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

    private var llmInference: LlmInference? = null
    private var resolvedFilePath: String? = null

    init {
        if (uri != null && uri != Uri.EMPTY) {
            parseUriInfo(uri)
        }
    }

    private fun parseUriInfo(targetUri: Uri) {
        val fileName = targetUri.lastPathSegment?.substringAfterLast("/") ?: "model.task"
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
        } catch (e: Exception) {
            fileSize = 0L
        }

        val estimatedParams = when {
            fileSize > 2L * 1024 * 1024 * 1024 -> 2.6f
            fileSize > 800L * 1024 * 1024 -> 1.5f
            fileSize > 300L * 1024 * 1024 -> 0.7f
            else -> 0.3f
        }

        _modelInfo.value = GgufModelInfo(
            fileName = fileName,
            fileSizeBytes = fileSize,
            estimatedParamsBillion = estimatedParams,
            quantType = if (fileName.contains("int4", ignoreCase = true) || fileName.contains("q4", ignoreCase = true)) "INT4" else "INT8"
        )
    }

    private suspend fun resolveLocalPath(targetUri: Uri): String = withContext(Dispatchers.IO) {
        if (targetUri.scheme == "file" || targetUri.scheme == null) {
            val file = File(targetUri.path ?: targetUri.toString())
            if (file.exists()) return@withContext file.absolutePath
        }

        val fileName = targetUri.lastPathSegment?.substringAfterLast("/") ?: "model.task"
        val modelsDir = File(context.filesDir, "models").apply { mkdirs() }
        val targetFile = File(modelsDir, fileName)

        if (targetFile.exists() && targetFile.length() > 0) {
            return@withContext targetFile.absolutePath
        }

        context.contentResolver.openInputStream(targetUri)?.use { input ->
            FileOutputStream(targetFile).use { output ->
                input.copyTo(output)
            }
        }
        targetFile.absolutePath
    }

    suspend fun loadModel(
        targetUri: Uri = uri ?: Uri.EMPTY,
        preferredDevice: LocalExecutionDevice = executionDevice
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (targetUri == Uri.EMPTY) {
            val err = "No valid .task model URI provided"
            _errorMessage.value = err
            _isLoading.value = false
            _isLoaded.value = false
            return@withContext Result.failure(IllegalArgumentException(err))
        }

        _isLoading.value = true
        _isLoaded.value = false
        _errorMessage.value = null
        _loadProgress.value = 0.1f

        try {
            parseUriInfo(targetUri)
            _loadProgress.value = 0.3f

            unloadModel()

            val filePath = resolveLocalPath(targetUri)
            resolvedFilePath = filePath
            _loadProgress.value = 0.5f

            val preferredBackend = if (preferredDevice == LocalExecutionDevice.CPU) {
                LlmInference.Backend.CPU
            } else {
                LlmInference.Backend.GPU
            }

            val options = LlmInference.LlmInferenceOptions.builder()
                .setModelPath(filePath)
                .setMaxTokens(4096)
                .setPreferredBackend(preferredBackend)
                .build()

            val inference = try {
                LlmInference.createFromOptions(context, options)
            } catch (gpuEx: Throwable) {
                if (preferredBackend != LlmInference.Backend.CPU) {
                    val cpuOptions = LlmInference.LlmInferenceOptions.builder()
                        .setModelPath(filePath)
                        .setMaxTokens(4096)
                        .setPreferredBackend(LlmInference.Backend.CPU)
                        .build()
                    LlmInference.createFromOptions(context, cpuOptions)
                } else {
                    throw gpuEx
                }
            }

            llmInference = inference
            _loadProgress.value = 1.0f
            _isLoaded.value = true
            _isLoading.value = false
            Result.success(true)
        } catch (e: Throwable) {
            _isLoaded.value = false
            _isLoading.value = false
            val msg = e.message ?: "Failed to initialize .task model inference"
            _errorMessage.value = msg
            Result.failure(e)
        }
    }

    fun generateStream(
        prompt: String,
        systemInstruction: String = "",
        history: List<ChatMessage> = emptyList(),
        temperature: Float = 0.7f,
        maxTokens: Int = 2048
    ): Flow<String> = callbackFlow {
        val inference = llmInference
        if (inference == null || !_isLoaded.value) {
            close(IllegalStateException(_errorMessage.value ?: ".task model is not loaded"))
            return@callbackFlow
        }

        val startTime = System.currentTimeMillis()
        var emittedTokens = 0

        val formattedPrompt = buildString {
            if (systemInstruction.isNotBlank()) {
                append("<start_of_turn>system\n")
                append(systemInstruction.trim())
                append("<end_of_turn>\n")
            }
            history.forEach { msg ->
                val role = if (msg.role == Role.USER) "user" else "model"
                append("<start_of_turn>$role\n")
                append(msg.content.trim())
                append("<end_of_turn>\n")
            }
            append("<start_of_turn>user\n")
            append(prompt.trim())
            append("<end_of_turn>\n<start_of_turn>model\n")
        }

        val listener = ProgressListener<String> { partialResult, done ->
            if (!partialResult.isNullOrEmpty()) {
                trySend(partialResult)
                emittedTokens++
                val elapsedSec = (System.currentTimeMillis() - startTime) / 1000f
                if (elapsedSec > 0.05f) {
                    _tokensPerSecond.value = emittedTokens / elapsedSec
                }
            }
            if (done) {
                close()
            }
        }

        try {
            inference.generateResponseAsync(formattedPrompt, listener)
        } catch (e: Throwable) {
            close(e)
        }

        awaitClose {
            // Task completed or cancelled
        }
    }.flowOn(Dispatchers.IO)

    fun unloadModel() {
        try {
            llmInference?.close()
        } catch (ignored: Exception) {}
        llmInference = null
        _isLoaded.value = false
        _isLoading.value = false
        _loadProgress.value = 0f
        _tokensPerSecond.value = 0f
    }
}
