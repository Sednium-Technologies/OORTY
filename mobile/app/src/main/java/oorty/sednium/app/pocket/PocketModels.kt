package oorty.sednium.app.pocket

import android.content.Context
import android.os.Environment
import java.io.File
import java.util.Locale

/**
 * Engine types supported by Pocket Server daemon.
 */
enum class PocketModelEngineType(val displayName: String) {
    ONNX_SYSTEM_1("System 1 Decision Classifier"),
    GGUF_LLM("Local Language Model (GGUF)"),
    LITERT_LLM("Google LiteRT-LM"),
    EMBEDDING("Dense Embedding Engine"),
    TOOL_CALLING("Agentic Tool-Calling Engine"),
    DIFFUSION_IMAGE("Discrete Diffusion Image Generator")
}

/**
 * Metadata descriptor for downloadable and local Pocket models.
 */
data class PocketModelInfo(
    val id: String,
    val name: String,
    val sizeBytes: Long,
    val downloadUrl: String = "",
    val fileName: String = downloadUrl.substringAfterLast("/").ifEmpty { id },
    val description: String,
    val backbone: String,
    val engineType: PocketModelEngineType = PocketModelEngineType.ONNX_SYSTEM_1,
    val isSystemOne: Boolean = (engineType == PocketModelEngineType.ONNX_SYSTEM_1),
    val isUserDiscovered: Boolean = false,
    val localFilePath: String? = null,
    val tag: String? = null
) {
    val formattedSize: String
        get() {
            if (sizeBytes <= 0L) return "0 MB"
            val mb = sizeBytes.toDouble() / (1024 * 1024)
            return if (mb >= 1024) {
                String.format(Locale.US, "%.1f GB", mb / 1024.0)
            } else {
                String.format(Locale.US, "%.0f MB", mb)
            }
        }
}

/**
 * Predefined catalog of optimized Pocket models.
 */
val AVAILABLE_POCKET_MODELS: List<PocketModelInfo> = listOf(
    PocketModelInfo(
        id = "laya-multilingual-fp16",
        name = "Laya Multilingual Classifier",
        sizeBytes = 3_572_287L,
        downloadUrl = "https://huggingface.co/onnx-community/laya-multilingual-ONNX/resolve/main/onnx/model_fp16.onnx",
        fileName = "model_fp16.onnx",
        description = "Compact multilingual decision & text classifier (mmBERT) that quickly evaluates candidate options and returns calibrated probabilities without hallucinations.",
        backbone = "Laya-Transformer-FP16",
        engineType = PocketModelEngineType.ONNX_SYSTEM_1,
        isSystemOne = true
    ),
    PocketModelInfo(
        id = "modernbert-quantized-int8",
        name = "ModernBERT Quantized (INT8)",
        sizeBytes = 151_074_492L,
        downloadUrl = "https://huggingface.co/onnx-community/ModernBERT-base-ONNX/resolve/main/onnx/model_quantized.onnx",
        fileName = "model_quantized.onnx",
        description = "High-throughput 8-bit quantized backbone for agent action evaluation, sequence classification, and context compression.",
        backbone = "ModernBERT-Base-INT8",
        engineType = PocketModelEngineType.ONNX_SYSTEM_1,
        isSystemOne = true
    ),
    PocketModelInfo(
        id = "embedding-gemma-2",
        name = "EmbeddingGemma 2 (Dense RAG)",
        sizeBytes = 142_000_000L,
        downloadUrl = "https://huggingface.co/google/embeddinggemma-2b-it/resolve/main/model.tflite",
        fileName = "embedding_gemma_2.tflite",
        description = "Google EmbeddingGemma 2 high-precision dense text embedding model for zero-cloud semantic search, document retrieval, and OpenAI-compatible /v1/embeddings.",
        backbone = "Gemma-Embedding-2",
        engineType = PocketModelEngineType.EMBEDDING,
        isSystemOne = false
    ),
    PocketModelInfo(
        id = "needle-3-cactus",
        name = "Needle 3 (Cactus Compute)",
        sizeBytes = 125_829_120L,
        downloadUrl = "https://huggingface.co/cactus-compute/needle-3-toolcalling/resolve/main/needle_3.onnx",
        fileName = "needle_3.onnx",
        description = "Needle 3 by Cactus Compute specialized agentic tool-calling engine for fast function parsing, JSON schema validation, and tool invocation.",
        backbone = "Needle-3-Cactus-ONNX",
        engineType = PocketModelEngineType.TOOL_CALLING,
        isSystemOne = false
    ),
    PocketModelInfo(
        id = "nyx-26",
        name = "Nyx 26",
        tag = "Our own LLM",
        sizeBytes = 94_758_203L,
        downloadUrl = "https://huggingface.co/Bhoidy/nyx-26/resolve/main/nyx-26.onnx",
        fileName = "nyx-26.onnx",
        description = "Sednium in-house compact edge model. High-efficiency generation and local reasoning with ultra-low latency.",
        backbone = "Nyx-26-Sednium",
        engineType = PocketModelEngineType.DIFFUSION_IMAGE,
        isSystemOne = false
    ),
    PocketModelInfo(
        id = "nyx-36m",
        name = "Nyx 36M (Rectified Flow)",
        tag = "Our own LLM",
        sizeBytes = 146_939_536L,
        downloadUrl = "https://huggingface.co/Bhoidy/nyx-36m/resolve/main/nyx-image-36m.onnx",
        fileName = "nyx-image-36m.onnx",
        description = "Sednium in-house 36M rectified-flow diffusion model for local discrete image generation.",
        backbone = "Nyx-36M-RectifiedFlow",
        engineType = PocketModelEngineType.DIFFUSION_IMAGE,
        isSystemOne = false
    )
)

/**
 * Discovers user-installed GGUF, LiteRT, and Embedding models from device storage.
 */
fun discoverStorageModels(context: Context): List<PocketModelInfo> {
    val results = mutableListOf<PocketModelInfo>()
    val candidateDirs = mutableListOf<File>()

    try {
        val publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        if (publicDownloads != null && publicDownloads.exists() && publicDownloads.canRead()) {
            candidateDirs.add(publicDownloads)
        }
    } catch (_: Exception) {}

    context.getExternalFilesDir(null)?.let { candidateDirs.add(it) }
    candidateDirs.add(context.filesDir)
    candidateDirs.add(File(context.filesDir, "models"))
    candidateDirs.add(File(context.filesDir, "models/pocket"))

    val scannedPaths = mutableSetOf<String>()

    for (dir in candidateDirs) {
        if (!dir.exists() || !dir.isDirectory) continue
        val files = dir.listFiles() ?: continue
        for (file in files) {
            if (!file.isFile || file.length() < 100 * 1024) continue
            val path = file.absolutePath
            if (!scannedPaths.add(path)) continue

            val nameLower = file.name.lowercase(Locale.ROOT)
            val extension = file.extension.lowercase(Locale.ROOT)

            val engineType = when {
                extension == "gguf" -> PocketModelEngineType.GGUF_LLM
                extension == "litertlm" || extension == "task" -> PocketModelEngineType.LITERT_LLM
                nameLower.contains("needle") || nameLower.contains("tool") -> PocketModelEngineType.TOOL_CALLING
                extension == "tflite" && (nameLower.contains("embed") || nameLower.contains("gemma") || nameLower.contains("minilm")) -> PocketModelEngineType.EMBEDDING
                extension == "tflite" -> PocketModelEngineType.LITERT_LLM
                extension == "onnx" || extension == "ort" -> {
                    if (nameLower.contains("embed") || nameLower.contains("minilm")) {
                        PocketModelEngineType.EMBEDDING
                    } else if (nameLower.contains("nyx") || nameLower.contains("diffusion") || nameLower.contains("image")) {
                        PocketModelEngineType.DIFFUSION_IMAGE
                    } else {
                        PocketModelEngineType.ONNX_SYSTEM_1
                    }
                }
                else -> null
            } ?: continue

            if (AVAILABLE_POCKET_MODELS.any { it.fileName.equals(file.name, ignoreCase = true) }) {
                continue
            }

            val humanName = file.nameWithoutExtension
                .replace('_', ' ')
                .replace('-', ' ')
                .split(" ")
                .filter { it.isNotBlank() }
                .joinToString(" ") { word ->
                    word.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.US) else it.toString() }
                }

            results.add(
                PocketModelInfo(
                    id = "local-${file.name}",
                    name = "$humanName (Local)",
                    sizeBytes = file.length(),
                    downloadUrl = "",
                    fileName = file.name,
                    description = "Discovered in ${dir.name}. Engine: ${engineType.displayName}.",
                    backbone = engineType.name,
                    engineType = engineType,
                    isSystemOne = (engineType == PocketModelEngineType.ONNX_SYSTEM_1),
                    isUserDiscovered = true,
                    localFilePath = file.absolutePath
                )
            )
        }
    }
    return results
}

/**
 * State of model weights download on the device.
 */
sealed interface DownloadState {
    data object Idle : DownloadState
    data class Downloading(
        val progress: Float,
        val downloadedBytes: Long,
        val totalBytes: Long
    ) : DownloadState
    data object Ready : DownloadState
    data class Error(val message: String) : DownloadState
}

/**
 * Live inference and operational metrics reported by Pocket Server.
 */
data class ServerTelemetry(
    val totalRequests: Long = 0L,
    val averageLatencyMs: Float = 0f,
    val lastDecisionTime: Long = 0L,
    val tokensSavedEstimate: Long = 0L
)

/**
 * UI State for the Pocket Server screen and background manager.
 */
data class PocketServerUiState(
    val isServerRunning: Boolean = false,
    val selectedModelId: String = AVAILABLE_POCKET_MODELS.first().id,
    val discoveredModels: List<PocketModelInfo> = emptyList(),
    val downloadStates: Map<String, DownloadState> = emptyMap(),
    val telemetry: ServerTelemetry = ServerTelemetry(),
    val hardwareAcceleration: String = "NNAPI (NPU)", // "NNAPI (NPU)", "GPU (Vulkan / OpenCL)", "CPU (Multi-thread)"
    val port: Int = 8000,
    val localIpAddress: String = "127.0.0.1"
) {
    val allModels: List<PocketModelInfo>
        get() = AVAILABLE_POCKET_MODELS + discoveredModels
}
