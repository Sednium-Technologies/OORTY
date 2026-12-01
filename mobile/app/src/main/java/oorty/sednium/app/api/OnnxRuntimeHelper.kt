package oorty.sednium.app.api

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.GgufModelInfo
import oorty.sednium.app.model.LocalExecutionDevice
import oorty.sednium.app.model.RuntimeEngineKind
import oorty.sednium.app.update.AndroidRuntimeManager
import oorty.sednium.app.update.RuntimePluginMissingException
import java.io.File
import java.nio.LongBuffer

/**
 * ONNX Runtime Mobile (.ort / .onnx) helper for Oorty.
 * Directly wired to `ai.onnxruntime.OrtEnvironment` / `OrtSession` with optional NNAPI.
 * Fails explicitly with [RuntimePluginMissingException] when native ONNX Runtime or
 * generative model/tokenizer artifacts are unavailable — never emits fake placeholder tokens.
 */
class OnnxRuntimeHelper(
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

    private var ortEnvironment: OrtEnvironment? = null
    private var ortSession: OrtSession? = null
    private var tokenizer: SimpleOnnxJsonTokenizer? = null
    @Volatile private var isGenerating = false

    init {
        if (uri != null && uri != Uri.EMPTY) {
            parseUriInfo(uri)
        }
    }

    private fun parseUriInfo(targetUri: Uri) {
        val fileName = targetUri.lastPathSegment?.substringAfterLast("/") ?: "model.ort"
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
            fileSize > (1.5 * 1024 * 1024 * 1024).toLong() -> 2.0f
            fileSize > 500L * 1024 * 1024 -> 0.8f
            fileSize > 100L * 1024 * 1024 -> 0.3f
            else -> 0.1f
        }

        _modelInfo.value = GgufModelInfo(
            fileName = fileName,
            fileSizeBytes = fileSize,
            estimatedParamsBillion = estimatedParams,
            quantType = "ONNX Runtime Mobile (ORT)"
        )
    }

    suspend fun loadModel(
        targetUri: Uri = uri ?: Uri.EMPTY,
        preferredDevice: LocalExecutionDevice = executionDevice
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (targetUri == Uri.EMPTY) {
            val err = "No valid ONNX (.ort / .onnx) model URI provided"
            _errorMessage.value = err
            return@withContext Result.failure(IllegalArgumentException(err))
        }

        _isLoading.value = true
        _isLoaded.value = false
        _errorMessage.value = null
        _loadProgress.value = 0.1f

        try {
            unloadSessionOnly()
            parseUriInfo(targetUri)
            _loadProgress.value = 0.25f

            OortyNativeEngine.bindThreadToBigCores(0)

            val env = try {
                OrtEnvironment.getEnvironment()
            } catch (e: UnsatisfiedLinkError) {
                throw RuntimePluginMissingException(
                    engine = RuntimeEngineKind.ONNXRUNTIME,
                    hint = "ONNX Runtime native library unavailable on this host/ABI. Install the signed ONNX Runtime plugin APK (${AndroidRuntimeManager.PLUGIN_PACKAGE_BY_ENGINE[RuntimeEngineKind.ONNXRUNTIME]}).",
                    cause = e
                )
            }
            ortEnvironment = env

            val options = OrtSession.SessionOptions().apply {
                setIntraOpNumThreads(cpuThreads.coerceAtLeast(1))
                setInterOpNumThreads(1)
                if (preferredDevice == LocalExecutionDevice.NPU) {
                    runCatching { addNnapi() }
                }
            }
            _loadProgress.value = 0.5f

            val session = if (targetUri.scheme == "content") {
                val bytes = context.contentResolver.openInputStream(targetUri)?.use { it.readBytes() }
                    ?: throw IllegalArgumentException("Cannot open input stream for $targetUri")
                tokenizer = null
                env.createSession(bytes, options)
            } else {
                val file = File(targetUri.path ?: targetUri.toString())
                if (!file.exists()) {
                    throw IllegalArgumentException("ONNX model file not found: ${file.absolutePath}")
                }
                val tokFile = File(file.parentFile, "tokenizer.json")
                tokenizer = if (tokFile.exists() && tokFile.isFile) {
                    SimpleOnnxJsonTokenizer.fromFile(tokFile)
                } else {
                    null
                }
                env.createSession(file.absolutePath, options)
            }

            ortSession = session
            _loadProgress.value = 1.0f
            _isLoaded.value = true
            _isLoading.value = false
            Result.success(true)
        } catch (t: Throwable) {
            unloadSessionOnly()
            _isLoaded.value = false
            _isLoading.value = false
            _loadProgress.value = 0f
            val msg = t.message ?: "Failed to load ONNX model"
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
    ): Flow<String> = flow {
        val session = ortSession
        val env = ortEnvironment
        if (!_isLoaded.value || session == null || env == null) {
            throw RuntimePluginMissingException(
                engine = RuntimeEngineKind.ONNXRUNTIME,
                hint = "ONNX Runtime session is not loaded. Load a valid generative .onnx/.ort model folder containing tokenizer.json or install the signed ONNX Runtime plugin APK."
            )
        }

        val tok = tokenizer
        val inputNames = session.inputNames
        val outputNames = session.outputNames
        val hasInputIds = inputNames.contains("input_ids")
        val logitsName = outputNames.firstOrNull { it.contains("logits", ignoreCase = true) }
            ?: outputNames.firstOrNull()

        if (tok == null || !hasInputIds || logitsName == null) {
            throw RuntimePluginMissingException(
                engine = RuntimeEngineKind.ONNXRUNTIME,
                hint = "Loaded ONNX model '${_modelInfo.value?.fileName ?: "model"}' lacks generative tokenizer.json or autoregressive input_ids/logits tensors. Supply an autoregressive ONNX model folder or install the signed ONNX Runtime plugin APK."
            )
        }

        OortyNativeEngine.bindThreadToBigCores(0)
        isGenerating = true
        val startTime = System.currentTimeMillis()
        var emittedTokens = 0

        try {
            val fullPrompt = buildString {
                if (systemInstruction.isNotBlank()) {
                    append(systemInstruction.trim())
                    append("\n\n")
                }
                history.takeLast(6).forEach { msg ->
                    append(msg.role.name).append(": ").append(msg.content).append('\n')
                }
                append("USER: ").append(prompt).append("\nMODEL: ")
            }

            val tokenIds = tok.encode(fullPrompt).toMutableList()
            if (tokenIds.isEmpty()) {
                throw IllegalStateException("Tokenizer produced 0 input tokens for ONNX inference")
            }

            val stepLimit = maxTokens.coerceIn(1, 512)
            for (step in 0 until stepLimit) {
                if (!isGenerating) break

                val seqLen = tokenIds.size
                val idsArray = tokenIds.toLongArray()
                val inputs = mutableMapOf<String, OnnxTensor>()
                try {
                    inputs["input_ids"] = OnnxTensor.createTensor(
                        env,
                        LongBuffer.wrap(idsArray),
                        longArrayOf(1L, seqLen.toLong())
                    )
                    if (inputNames.contains("attention_mask")) {
                        val mask = LongArray(seqLen) { 1L }
                        inputs["attention_mask"] = OnnxTensor.createTensor(
                            env,
                            LongBuffer.wrap(mask),
                            longArrayOf(1L, seqLen.toLong())
                        )
                    }
                    if (inputNames.contains("position_ids")) {
                        val pos = LongArray(seqLen) { it.toLong() }
                        inputs["position_ids"] = OnnxTensor.createTensor(
                            env,
                            LongBuffer.wrap(pos),
                            longArrayOf(1L, seqLen.toLong())
                        )
                    }

                    session.run(inputs).use { result ->
                        val outTensor = result.get(logitsName).orElse(null) as? OnnxTensor
                            ?: throw IllegalStateException("ONNX session did not return logits tensor '$logitsName'")
                        val nextId = selectNextTokenId(outTensor, temperature)
                        if (nextId == tok.eosTokenId) {
                            isGenerating = false
                        } else {
                            tokenIds.add(nextId.toLong())
                            val piece = tok.decodeToken(nextId)
                            if (piece.isNotEmpty()) {
                                emit(piece)
                            }
                            emittedTokens++
                            val elapsedSec = (System.currentTimeMillis() - startTime) / 1000f
                            if (elapsedSec > 0.05f) {
                                _tokensPerSecond.value = emittedTokens / elapsedSec
                            }
                        }
                    }
                } finally {
                    inputs.values.forEach { runCatching { it.close() } }
                }
            }
        } finally {
            isGenerating = false
        }
    }.flowOn(Dispatchers.IO)

    private fun selectNextTokenId(logitsTensor: OnnxTensor, temperature: Float): Int {
        val info = logitsTensor.info as? TensorInfo
        val shape = info?.shape ?: longArrayOf()
        val vocabSize = shape.lastOrNull()?.toInt()?.coerceAtLeast(1)
            ?: throw IllegalStateException("Invalid ONNX logits tensor shape")

        val floatBuf = logitsTensor.floatBuffer
        val total = floatBuf.remaining()
        val lastOffset = (total - vocabSize).coerceAtLeast(0)

        var bestId = 0
        var bestVal = Float.NEGATIVE_INFINITY
        for (i in 0 until vocabSize) {
            val v = floatBuf.get(lastOffset + i)
            if (v > bestVal) {
                bestVal = v
                bestId = i
            }
        }
        return bestId
    }

    fun stopGeneration() {
        isGenerating = false
    }

    private fun unloadSessionOnly() {
        runCatching { ortSession?.close() }
        ortSession = null
        tokenizer = null
    }

    fun unloadModel() {
        stopGeneration()
        unloadSessionOnly()
        _isLoaded.value = false
        _isLoading.value = false
        _loadProgress.value = 0f
        _tokensPerSecond.value = 0f
    }
}

internal class SimpleOnnxJsonTokenizer(
    private val tokenToId: Map<String, Int>,
    private val idToToken: Map<Int, String>,
    val eosTokenId: Int
) {
    fun encode(text: String): List<Long> {
        if (text.isEmpty()) return emptyList()
        val ids = mutableListOf<Long>()
        val parts = text.split(Regex("(?<=\\s)|(?=\\s)"))
        for (part in parts) {
            if (part.isEmpty()) continue
            val normalized = part.replace(" ", "Ġ")
            val direct = tokenToId[normalized] ?: tokenToId[part]
            if (direct != null) {
                ids.add(direct.toLong())
            } else {
                for (ch in part) {
                    val chId = tokenToId[ch.toString()] ?: tokenToId["<unk>"] ?: 0
                    ids.add(chId.toLong())
                }
            }
        }
        return ids
    }

    fun decodeToken(id: Int): String {
        val raw = idToToken[id] ?: return ""
        return raw.replace("Ġ", " ").replace("▁", " ")
    }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        fun fromFile(file: File): SimpleOnnxJsonTokenizer? {
            return runCatching {
                val root = json.parseToJsonElement(file.readText()).jsonObject
                val tokenToId = HashMap<String, Int>()
                val idToToken = HashMap<Int, String>()

                val modelVocab = root["model"]?.jsonObject?.get("vocab")?.jsonObject
                modelVocab?.forEach { (tok, idEl) ->
                    val id = idEl.jsonPrimitive.intOrNull ?: return@forEach
                    tokenToId[tok] = id
                    idToToken[id] = tok
                }

                root["added_tokens"]?.jsonArray?.forEach { el ->
                    val obj = el.jsonObject
                    val content = obj["content"]?.jsonPrimitive?.content ?: return@forEach
                    val id = obj["id"]?.jsonPrimitive?.intOrNull ?: return@forEach
                    tokenToId[content] = id
                    idToToken[id] = content
                }

                if (tokenToId.isEmpty()) return null
                val eosId = tokenToId["</s>"]
                    ?: tokenToId["<|endoftext|>"]
                    ?: tokenToId["<|eot_id|>"]
                    ?: 2

                SimpleOnnxJsonTokenizer(tokenToId, idToToken, eosId)
            }.getOrNull()
        }
    }
}
