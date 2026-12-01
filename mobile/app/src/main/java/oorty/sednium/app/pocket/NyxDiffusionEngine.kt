package oorty.sednium.app.pocket

import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.graphics.Bitmap
import android.os.Environment
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.util.Base64
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

enum class NyxModelVariant(
    val id: String,
    val gridSize: Int,
    val channels: Int,
    val defaultSteps: Int,
    val defaultCfg: Float
) {
    NYX_23M("nyx-image-23m", 16, 1, 16, 3.0f),
    NYX_26M("nyx-image-26m", 16, 1, 24, 3.0f),
    NYX_36M("nyx-image-36m", 32, 4, 30, 4.0f)
}

class NyxMissingArtifactException(
    message: String,
    val missingArtifact: String? = null,
    cause: Throwable? = null
) : IllegalStateException(message, cause)

data class NyxDiffusionProgress(
    val step: Int,
    val totalSteps: Int,
    val maskedRatio: Float,
    val width: Int,
    val height: Int,
    val rgba: ByteArray,
    val bitmap: Bitmap?,
    val isFinal: Boolean,
    val variant: NyxModelVariant
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is NyxDiffusionProgress) return false
        return step == other.step &&
            totalSteps == other.totalSteps &&
            maskedRatio == other.maskedRatio &&
            width == other.width &&
            height == other.height &&
            rgba.contentEquals(other.rgba) &&
            isFinal == other.isFinal &&
            variant == other.variant
    }

    override fun hashCode(): Int {
        var result = step
        result = 31 * result + totalSteps
        result = 31 * result + maskedRatio.hashCode()
        result = 31 * result + width
        result = 31 * result + height
        result = 31 * result + rgba.contentHashCode()
        result = 31 * result + isFinal.hashCode()
        result = 31 * result + variant.hashCode()
        return result
    }
}

/**
 * Pure JVM math & schema helpers for Nyx-Image (23M / 26M MDLM + 36M Rectified Flow Heun ODE).
 */
object NyxDiffusionMath {
    const val MASK_TOKEN_ID = 512
    const val VOCAB_SIZE = 512
    const val NUM_TOKENS_16X16 = 256

    fun detectVariant(
        inputNames: Set<String>,
        outputNames: Set<String> = emptySet(),
        inputShapes: Map<String, LongArray> = emptyMap()
    ): NyxModelVariant {
        if ("x" in inputNames && "text_pool" in inputNames) {
            return NyxModelVariant.NYX_36M
        }
        if ("x" in inputNames && "v_pred" in outputNames) {
            return NyxModelVariant.NYX_36M
        }
        if ("tokens" in inputNames && "self_cond_probs" in inputNames) {
            return NyxModelVariant.NYX_26M
        }
        if ("pixel_tokens" in inputNames && "text_pooled" in inputNames) {
            return NyxModelVariant.NYX_23M
        }
        val xShape = inputShapes["x"]
        if (xShape != null && xShape.size == 4 && xShape[1] == 4L && xShape[2] == 32L && xShape[3] == 32L) {
            return NyxModelVariant.NYX_36M
        }
        throw IllegalStateException(
            "Unrecognized Nyx ONNX input signature: inputs=$inputNames outputs=$outputNames"
        )
    }

    fun cosineRemainingMasked(step: Int, totalSteps: Int, totalEditable: Int = NUM_TOKENS_16X16): Int {
        require(totalSteps > 0) { "totalSteps must be positive" }
        if (step >= totalSteps - 1) return 0
        val frac = (step + 1).toDouble() / totalSteps.toDouble()
        return floor(totalEditable.toDouble() * cos(PI / 2.0 * frac)).toInt().coerceIn(0, totalEditable)
    }

    fun isCfgActiveFor36M(t: Float, cfg: Float): Boolean {
        return cfg > 1.0f && t >= 0.0f && t <= 0.75f
    }

    fun heunAdvance(
        x: FloatArray,
        v1: FloatArray,
        v2: FloatArray?,
        dt: Float
    ): FloatArray {
        require(x.size == v1.size) { "x and v1 size mismatch" }
        if (v2 == null) {
            return FloatArray(x.size) { i -> x[i] + dt * v1[i] }
        }
        require(v2.size == x.size) { "v2 size mismatch" }
        return FloatArray(x.size) { i -> x[i] + 0.5f * dt * (v1[i] + v2[i]) }
    }

    fun sampleGaussianNoise(length: Int, random: java.util.Random = java.util.Random()): FloatArray {
        val out = FloatArray(length)
        var i = 0
        while (i < length) {
            var u1 = random.nextDouble()
            while (u1 <= 1e-12) u1 = random.nextDouble()
            val u2 = random.nextDouble()
            val r = sqrt(-2.0 * ln(u1))
            val theta = 2.0 * PI * u2
            out[i] = (r * cos(theta)).toFloat()
            if (i + 1 < length) {
                out[i + 1] = (r * sin(theta)).toFloat()
            }
            i += 2
        }
        return out
    }

    fun rgbaTensorToU8(
        x: FloatArray,
        isFinal: Boolean,
        width: Int = 32,
        height: Int = 32
    ): ByteArray {
        val plane = width * height
        require(x.size >= 4 * plane) { "Expected ${4 * plane} floats for [4, $height, $width], got ${x.size}" }
        val out = ByteArray(plane * 4)
        for (hw in 0 until plane) {
            val rVal = x[0 * plane + hw].coerceIn(-1.0f, 1.0f)
            val gVal = x[1 * plane + hw].coerceIn(-1.0f, 1.0f)
            val bVal = x[2 * plane + hw].coerceIn(-1.0f, 1.0f)
            val aVal = x[3 * plane + hw].coerceIn(-1.0f, 1.0f)

            val alphaU8 = floor((aVal + 1.0f) * 127.5f).toInt().coerceIn(0, 255)
            val pIdx = hw * 4
            if (isFinal) {
                if (alphaU8 >= 128) {
                    out[pIdx + 0] = ((rVal + 1.0f) * 127.5f).roundToInt().coerceIn(0, 255).toByte()
                    out[pIdx + 1] = ((gVal + 1.0f) * 127.5f).roundToInt().coerceIn(0, 255).toByte()
                    out[pIdx + 2] = ((bVal + 1.0f) * 127.5f).roundToInt().coerceIn(0, 255).toByte()
                    out[pIdx + 3] = 255.toByte()
                } else {
                    out[pIdx + 0] = 0
                    out[pIdx + 1] = 0
                    out[pIdx + 2] = 0
                    out[pIdx + 3] = 0
                }
            } else {
                out[pIdx + 0] = ((rVal + 1.0f) * 127.5f).roundToInt().coerceIn(0, 255).toByte()
                out[pIdx + 1] = ((gVal + 1.0f) * 127.5f).roundToInt().coerceIn(0, 255).toByte()
                out[pIdx + 2] = ((bVal + 1.0f) * 127.5f).roundToInt().coerceIn(0, 255).toByte()
                out[pIdx + 3] = alphaU8.toByte()
            }
        }
        return out
    }

    fun tokensToRgbaBytes(
        tokens: IntArray,
        palette: IntArray,
        width: Int = 16,
        height: Int = 16
    ): ByteArray {
        val plane = width * height
        val out = ByteArray(plane * 4)
        for (i in 0 until min(plane, tokens.size)) {
            val tok = tokens[i]
            val argb = if (tok in palette.indices) palette[tok] else 0x00000000
            val pIdx = i * 4
            out[pIdx + 0] = ((argb ushr 16) and 0xFF).toByte()
            out[pIdx + 1] = ((argb ushr 8) and 0xFF).toByte()
            out[pIdx + 2] = (argb and 0xFF).toByte()
            out[pIdx + 3] = ((argb ushr 24) and 0xFF).toByte()
        }
        return out
    }

    fun rgbaBytesToArgbPixels(rgba: ByteArray, width: Int, height: Int, upscale: Int): IntArray {
        val outW = width * upscale
        val outH = height * upscale
        val pixels = IntArray(outW * outH)
        for (y in 0 until height) {
            for (x in 0 until width) {
                val pIdx = (y * width + x) * 4
                val r = rgba[pIdx + 0].toInt() and 0xFF
                val g = rgba[pIdx + 1].toInt() and 0xFF
                val b = rgba[pIdx + 2].toInt() and 0xFF
                val a = rgba[pIdx + 3].toInt() and 0xFF
                val argb = (a shl 24) or (r shl 16) or (g shl 8) or b
                val startY = y * upscale
                val startX = x * upscale
                for (py in 0 until upscale) {
                    val rowOffset = (startY + py) * outW
                    for (px in 0 until upscale) {
                        pixels[rowOffset + startX + px] = argb
                    }
                }
            }
        }
        return pixels
    }

    fun loadPaletteFromJson(jsonText: String): IntArray {
        val arr = Json.parseToJsonElement(jsonText).jsonArray
        val out = IntArray(513) { idx ->
            when (idx) {
                0 -> 0x00000000
                512 -> 0xFF808080.toInt()
                else -> 0xFF000000.toInt()
            }
        }
        val count = min(arr.size, 513)
        for (i in 0 until count) {
            if (i == 0) {
                out[0] = 0x00000000
                continue
            }
            val rgb = arr[i].jsonArray
            val r = rgb[0].jsonPrimitive.int.coerceIn(0, 255)
            val g = rgb[1].jsonPrimitive.int.coerceIn(0, 255)
            val b = rgb[2].jsonPrimitive.int.coerceIn(0, 255)
            out[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
        }
        out[512] = 0xFF808080.toInt()
        return out
    }
}

/**
 * On-device Neural Pixel Art Diffusion Engine for Nyx-Image (23M / 26M MDLM + 36M Rectified Flow).
 *
 * Enforces strict artifact validation (never falls back to synthetic mocks) and sequential
 * OrtSession lifecycle (text encoder is closed before opening the diffusion model so peak RAM
 * fits comfortably on 4 GB Android devices).
 */
class NyxDiffusionEngine private constructor(private val context: Context) {

    companion object {
        private const val TAG = "NyxDiffusionEngine"
        const val MODEL_ID = "nyx-26"
        const val FILE_NAME = "nyx-26.onnx"
        const val VOCAB_SIZE = NyxDiffusionMath.VOCAB_SIZE
        const val MASK_ID = NyxDiffusionMath.MASK_TOKEN_ID
        const val NUM_TOKENS = NyxDiffusionMath.NUM_TOKENS_16X16

        private val DIFFUSION_FILE_CANDIDATES = listOf(
            "nyx-image-36m.onnx",
            "nyx-image-26m.onnx",
            "nyx-image-23m.onnx",
            "nyx-26.onnx"
        )
        private val CLIP_ENCODER_CANDIDATES = listOf(
            "clip_text_quantized.onnx",
            "clip_text.onnx"
        )
        private val SIGLIP_ENCODER_CANDIDATES = listOf(
            "siglip_text_quantized.onnx",
            "siglip_text.onnx"
        )

        @Volatile
        private var INSTANCE: NyxDiffusionEngine? = null

        fun getInstance(context: Context): NyxDiffusionEngine {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: NyxDiffusionEngine(context.applicationContext).also { INSTANCE = it }
            }
        }

        // 513 RGB triplets packed from palette.json (index 0 = transparent, index 512 = mask #808080)
        private const val PALETTE_B64 =
            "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"

        val PALETTE_COLORS: IntArray by lazy {
            try {
                val raw = Base64.getDecoder().decode(PALETTE_B64)
                val out = IntArray(513)
                for (i in 0 until 513) {
                    if (i == 0) {
                        out[i] = 0x00000000
                    } else if (i * 3 + 2 < raw.size) {
                        val r = raw[i * 3].toInt() and 0xFF
                        val g = raw[i * 3 + 1].toInt() and 0xFF
                        val b = raw[i * 3 + 2].toInt() and 0xFF
                        out[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
                    } else {
                        out[i] = (0xFF shl 24) or (0x80 shl 16) or (0x80 shl 8) or 0x80
                    }
                }
                out
            } catch (t: Throwable) {
                Log.w(TAG, "Palette decode failed: ${t.message}")
                IntArray(513) { idx ->
                    when (idx) {
                        0 -> 0x00000000
                        512 -> 0xFF808080.toInt()
                        else -> 0xFF222222.toInt()
                    }
                }
            }
        }
    }

    private var ortEnvironment: OrtEnvironment? = null
    private var ortSession: OrtSession? = null
    private var loadedModelFile: File? = null
    private var detectedVariant: NyxModelVariant? = null

    init {
        findAndLoadModel()
    }

    private fun candidateDirs(extraDir: File? = null): List<File> {
        val dirs = LinkedHashSet<File>()
        extraDir?.let { dirs.add(it) }
        dirs.add(context.filesDir)
        dirs.add(File(context.filesDir, "models"))
        dirs.add(File(context.filesDir, "models/pocket"))
        context.getExternalFilesDir(null)?.let { dirs.add(it) }
        try {
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)?.let {
                dirs.add(it)
            }
        } catch (_: Exception) {}
        return dirs.toList()
    }

    private fun createSessionOptions(): OrtSession.SessionOptions {
        return OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(4)
            setInterOpNumThreads(2)
        }
    }

    @Synchronized
    fun findAndLoadModel(): Boolean {
        if (ortSession != null && loadedModelFile != null) return true
        try {
            val dirs = candidateDirs()
            for (name in DIFFUSION_FILE_CANDIDATES) {
                for (dir in dirs) {
                    val candidate = File(dir, name)
                    if (candidate.isFile && candidate.length() > 10_000_000L) {
                        if (loadModel(candidate)) {
                            Log.i(TAG, "Loaded Nyx diffusion model (${detectedVariant?.id}) from ${candidate.absolutePath}")
                            return true
                        }
                    }
                }
            }
            for (dir in dirs) {
                val files = dir.listFiles() ?: continue
                for (file in files) {
                    val lower = file.name.lowercase(java.util.Locale.ROOT)
                    if (file.isFile &&
                        lower.endsWith(".onnx") &&
                        lower.contains("nyx") &&
                        !lower.contains("clip") &&
                        !lower.contains("siglip") &&
                        file.length() > 10_000_000L
                    ) {
                        if (loadModel(file)) return true
                    }
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Nyx model discovery notice: ${t.message}")
        }
        return false
    }

    @Synchronized
    fun loadModel(modelFile: File): Boolean {
        unload()
        if (!modelFile.isFile || modelFile.length() <= 0L) {
            return false
        }
        return try {
            val env = OrtEnvironment.getEnvironment()
            ortEnvironment = env
            val session = env.createSession(modelFile.absolutePath, createSessionOptions())
            val variant = inspectVariant(session)
            ortSession = session
            loadedModelFile = modelFile
            detectedVariant = variant
            true
        } catch (t: Throwable) {
            Log.w(TAG, "Failed to load Nyx ONNX session: ${t.message}")
            false
        }
    }

    @Synchronized
    private fun closeDiffusionSessionOnly() {
        try {
            ortSession?.close()
        } catch (_: Exception) {}
        ortSession = null
    }

    @Synchronized
    fun unload() {
        closeDiffusionSessionOnly()
        loadedModelFile = null
        detectedVariant = null
    }

    val isModelLoaded: Boolean
        get() = ortSession != null || loadedModelFile != null

    val currentVariant: NyxModelVariant?
        get() = detectedVariant

    private fun inspectVariant(session: OrtSession): NyxModelVariant {
        val shapes = HashMap<String, LongArray>()
        for ((name, info) in session.inputInfo) {
            val tensorInfo = info.info as? ai.onnxruntime.TensorInfo
            if (tensorInfo != null) {
                shapes[name] = tensorInfo.shape
            }
        }
        return NyxDiffusionMath.detectVariant(
            inputNames = session.inputNames,
            outputNames = session.outputNames,
            inputShapes = shapes
        )
    }

    private fun resolveArtifactFile(
        candidates: List<String>,
        preferredDir: File?,
        minBytes: Long = 1L
    ): File? {
        for (dir in candidateDirs(preferredDir)) {
            if (!dir.isDirectory) continue
            for (name in candidates) {
                val f = File(dir, name)
                if (f.isFile && f.length() >= minBytes) return f
            }
        }
        return null
    }

    private fun resolveDiffusionFileOrThrow(): File {
        loadedModelFile?.takeIf { it.isFile && it.length() > 0L }?.let { return it }
        if (findAndLoadModel()) {
            loadedModelFile?.let { return it }
        }
        throw NyxMissingArtifactException(
            "Nyx Image ONNX model is missing. Download nyx-26.onnx (or nyx-image-36m.onnx) in Pocket Models before generating sprites.",
            missingArtifact = FILE_NAME
        )
    }

    private fun resolvePalette(modelDir: File?): IntArray {
        val paletteFile = resolveArtifactFile(listOf("palette.json"), modelDir)
        if (paletteFile != null) {
            try {
                return NyxDiffusionMath.loadPaletteFromJson(paletteFile.readText())
            } catch (t: Throwable) {
                Log.w(TAG, "Failed to parse palette.json at ${paletteFile.absolutePath}: ${t.message}")
            }
        }
        return PALETTE_COLORS
    }

    private data class EncodedTextEmbeddings(
        val condTokens: FloatArray,
        val condPooled: FloatArray,
        val condMask: BooleanArray?,
        val uncondTokens: FloatArray?,
        val uncondPooled: FloatArray?,
        val uncondMask: BooleanArray?
    )

    /**
     * Tokenizes and encodes text embeddings with the matching ONNX text tower, then explicitly
     * closes the text encoder OrtSession before returning so the diffusion session never coexists
     * with the text tower in RAM.
     */
    private fun encodeTextAndUnloadEncoder(
        env: OrtEnvironment,
        variant: NyxModelVariant,
        modelDir: File?,
        prompt: String
    ): EncodedTextEmbeddings {
        if (variant == NyxModelVariant.NYX_36M) {
            val tokFile = resolveArtifactFile(listOf("tokenizer.json", "siglip_tokenizer.json"), modelDir)
                ?: throw NyxMissingArtifactException(
                    "SigLIP tokenizer.json is missing for Nyx 36M. Place tokenizer.json alongside nyx-image-36m.onnx.",
                    missingArtifact = "tokenizer.json"
                )
            val encoderFile = resolveArtifactFile(SIGLIP_ENCODER_CANDIDATES, modelDir, minBytes = 1024L)
                ?: throw NyxMissingArtifactException(
                    "SigLIP text encoder (siglip_text_quantized.onnx) is missing for Nyx 36M.",
                    missingArtifact = "siglip_text_quantized.onnx"
                )

            val tokenizer = SiglipTokenizer.fromJsonFile(tokFile)
            val condTok = tokenizer.encodeWrapped(prompt)
            val uncondTok = tokenizer.encodeRaw("")
            val condMask = tokenizer.textMaskFor(condTok)
            val uncondMask = tokenizer.textMaskFor(uncondTok)

            // Unload diffusion session first so text encoder + diffusion are never open together
            closeDiffusionSessionOnly()

            var textSession: OrtSession? = null
            try {
                textSession = env.createSession(encoderFile.absolutePath, createSessionOptions())
                val (condTokens, condPool) = runSiglipForward(env, textSession, condTok.inputIds)
                val (uncondTokens, uncondPool) = runSiglipForward(env, textSession, uncondTok.inputIds)
                return EncodedTextEmbeddings(
                    condTokens = condTokens,
                    condPooled = condPool,
                    condMask = condMask,
                    uncondTokens = uncondTokens,
                    uncondPooled = uncondPool,
                    uncondMask = uncondMask
                )
            } finally {
                try {
                    textSession?.close()
                } catch (_: Exception) {}
                textSession = null
            }
        } else {
            val tokFile = resolveArtifactFile(listOf("tokenizer.json", "clip_tokenizer.json"), modelDir)
                ?: throw NyxMissingArtifactException(
                    "CLIP tokenizer.json is missing for ${variant.id}. Place tokenizer.json alongside the Nyx ONNX model.",
                    missingArtifact = "tokenizer.json"
                )
            val encoderFile = resolveArtifactFile(CLIP_ENCODER_CANDIDATES, modelDir, minBytes = 1024L)
                ?: throw NyxMissingArtifactException(
                    "CLIP text encoder (clip_text_quantized.onnx) is missing for ${variant.id}.",
                    missingArtifact = "clip_text_quantized.onnx"
                )

            val tokenizer = ClipBpeTokenizer.fromJsonFile(tokFile, maxLength = 24)
            val encoded = tokenizer.encode(prompt)

            closeDiffusionSessionOnly()

            var textSession: OrtSession? = null
            try {
                textSession = env.createSession(encoderFile.absolutePath, createSessionOptions())
                val (textTokens, textPooled) = runClipForward(env, textSession, encoded.inputIds)
                return EncodedTextEmbeddings(
                    condTokens = textTokens,
                    condPooled = textPooled,
                    condMask = null,
                    uncondTokens = null,
                    uncondPooled = null,
                    uncondMask = null
                )
            } finally {
                try {
                    textSession?.close()
                } catch (_: Exception) {}
                textSession = null
            }
        }
    }

    private fun runClipForward(
        env: OrtEnvironment,
        session: OrtSession,
        inputIds: LongArray
    ): Pair<FloatArray, FloatArray> {
        val inputName = session.inputNames.firstOrNull { it == "input_ids" } ?: session.inputNames.first()
        val idsTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(inputIds), longArrayOf(1L, inputIds.size.toLong()))
        try {
            val res = session.run(mapOf(inputName to idsTensor))
            try {
                val outNames = session.outputNames.toList()
                val tokensIdx = outNames.indexOf("text_tokens").takeIf { it >= 0 } ?: 0
                val pooledIdx = outNames.indexOf("text_pooled").takeIf { it >= 0 } ?: 1
                val tokensTensor = res.get(tokensIdx) as OnnxTensor
                val pooledTensor = res.get(pooledIdx) as OnnxTensor
                val tokensOut = FloatArray(24 * 512)
                val pooledOut = FloatArray(512)
                tokensTensor.floatBuffer.get(tokensOut)
                pooledTensor.floatBuffer.get(pooledOut)
                return tokensOut to pooledOut
            } finally {
                res.close()
            }
        } finally {
            idsTensor.close()
        }
    }

    private fun runSiglipForward(
        env: OrtEnvironment,
        session: OrtSession,
        inputIds: LongArray
    ): Pair<FloatArray, FloatArray> {
        val inputName = session.inputNames.firstOrNull { it == "input_ids" } ?: session.inputNames.first()
        val idsTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(inputIds), longArrayOf(1L, inputIds.size.toLong()))
        try {
            val res = session.run(mapOf(inputName to idsTensor))
            try {
                val outNames = session.outputNames.toList()
                val tokensIdx = outNames.indexOf("text_tokens").takeIf { it >= 0 } ?: 0
                val poolIdx = outNames.indexOf("text_pool").takeIf { it >= 0 } ?: 1
                val tokensTensor = res.get(tokensIdx) as OnnxTensor
                val poolTensor = res.get(poolIdx) as OnnxTensor

                val tokBuf = tokensTensor.floatBuffer
                val tokensOut = FloatArray(32 * 768)
                tokBuf.get(tokensOut, 0, min(tokensOut.size, tokBuf.remaining()))

                val poolBuf = poolTensor.floatBuffer
                val poolOut = FloatArray(768)
                poolBuf.get(poolOut, 0, min(poolOut.size, poolBuf.remaining()))
                return tokensOut to poolOut
            } finally {
                res.close()
            }
        } finally {
            idsTensor.close()
        }
    }

    suspend fun generateSprite(
        prompt: String,
        steps: Int = 16,
        symmetryStrength: Float = 0.5f,
        cfgScale: Float = 3.0f,
        onProgress: suspend (step: Int, totalSteps: Int, currentTokens: IntArray) -> Unit = { _, _, _ -> }
    ): File {
        return generateSpriteWithProgress(
            prompt = prompt,
            steps = steps,
            symmetryStrength = symmetryStrength,
            cfgScale = cfgScale
        ) { progress ->
            val dummyTokens = IntArray(NUM_TOKENS) { idx ->
                val maskedCount = (progress.maskedRatio * NUM_TOKENS).roundToInt().coerceIn(0, NUM_TOKENS)
                if (idx < NUM_TOKENS - maskedCount) 1 else MASK_ID
            }
            onProgress(progress.step, progress.totalSteps, dummyTokens)
        }
    }

    suspend fun generateSpriteWithProgress(
        prompt: String,
        steps: Int? = null,
        symmetryStrength: Float = 0.5f,
        cfgScale: Float? = null,
        onProgress: suspend (NyxDiffusionProgress) -> Unit = {}
    ): File = withContext(Dispatchers.Default) {
        val modelFile = resolveDiffusionFileOrThrow()
        val env = ortEnvironment ?: OrtEnvironment.getEnvironment().also { ortEnvironment = it }

        // Ensure variant is known (opening briefly only if needed)
        val variant = detectedVariant ?: run {
            val probe = env.createSession(modelFile.absolutePath, createSessionOptions())
            try {
                inspectVariant(probe).also { detectedVariant = it }
            } finally {
                probe.close()
            }
        }

        val effectiveSteps = (steps ?: variant.defaultSteps).coerceAtLeast(1)
        val effectiveCfg = cfgScale ?: variant.defaultCfg
        val modelDir = modelFile.parentFile

        // 1. Run text encoder and immediately close its OrtSession before loading diffusion session
        val textEmbeddings = encodeTextAndUnloadEncoder(env, variant, modelDir, prompt)

        // 2. Open diffusion OrtSession cleanly
        val session = synchronized(this@NyxDiffusionEngine) {
            ortSession ?: env.createSession(modelFile.absolutePath, createSessionOptions()).also {
                ortSession = it
                loadedModelFile = modelFile
                detectedVariant = variant
            }
        }

        val finalRgba: ByteArray
        val width = variant.gridSize
        val height = variant.gridSize

        if (variant == NyxModelVariant.NYX_36M) {
            finalRgba = runRectifiedFlowHeunLoop(
                session = session,
                env = env,
                embeddings = textEmbeddings,
                steps = effectiveSteps,
                cfgScale = effectiveCfg,
                onProgress = onProgress
            )
        } else {
            val palette = resolvePalette(modelDir)
            finalRgba = runMdlmLoop(
                session = session,
                env = env,
                variant = variant,
                embeddings = textEmbeddings,
                palette = palette,
                steps = effectiveSteps,
                symmetryStrength = symmetryStrength,
                cfgScale = effectiveCfg,
                onProgress = onProgress
            )
        }

        val upscale = if (width == 32) 8 else 16
        val bitmap = rgbaBytesToBitmap(finalRgba, width, height, upscale)
        val imageDir = File(context.cacheDir, "images").apply { mkdirs() }
        val outputFile = File(imageDir, "nyx_sprite_${System.currentTimeMillis()}.png")
        FileOutputStream(outputFile).use { out ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            out.flush()
        }
        outputFile
    }

    private suspend fun runMdlmLoop(
        session: OrtSession,
        env: OrtEnvironment,
        variant: NyxModelVariant,
        embeddings: EncodedTextEmbeddings,
        palette: IntArray,
        steps: Int,
        symmetryStrength: Float,
        cfgScale: Float,
        onProgress: suspend (NyxDiffusionProgress) -> Unit
    ): ByteArray {
        val curTokens = IntArray(NUM_TOKENS) { MASK_ID }
        val masked = BooleanArray(NUM_TOKENS) { true }
        val sc = FloatArray(NUM_TOKENS * VOCAB_SIZE) { 0f }

        val initRgba = NyxDiffusionMath.tokensToRgbaBytes(curTokens, palette, 16, 16)
        onProgress(
            NyxDiffusionProgress(
                step = 0,
                totalSteps = steps,
                maskedRatio = 1.0f,
                width = 16,
                height = 16,
                rgba = initRgba,
                bitmap = rgbaBytesToBitmap(initRgba, 16, 16, 16),
                isFinal = false,
                variant = variant
            )
        )

        val ttTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(embeddings.condTokens), longArrayOf(1L, 24L, 512L))
        val tpTensor = if (variant == NyxModelVariant.NYX_23M) {
            OnnxTensor.createTensor(env, FloatBuffer.wrap(embeddings.condPooled), longArrayOf(1L, 512L))
        } else {
            null
        }

        try {
            for (s in 0 until steps) {
                val frac = (s + 1).toFloat() / steps.toFloat()
                val tVal = 1.0f - frac

                val tokensLong = LongArray(NUM_TOKENS) { curTokens[it].toLong() }
                val tokTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(tokensLong), longArrayOf(1L, NUM_TOKENS.toLong()))
                val timeTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(floatArrayOf(tVal)), longArrayOf(1L))
                val scTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(sc), longArrayOf(1L, NUM_TOKENS.toLong(), VOCAB_SIZE.toLong()))

                val logitsFinal: FloatArray
                try {
                    val logitsCond = runMdlmPass(session, env, variant, tokTensor, timeTensor, ttTensor, tpTensor, scTensor, dropText = false)
                    if (cfgScale > 1.0f) {
                        val logitsUncond = runMdlmPass(session, env, variant, tokTensor, timeTensor, ttTensor, tpTensor, scTensor, dropText = true)
                        logitsFinal = FloatArray(NUM_TOKENS * VOCAB_SIZE) { i ->
                            logitsUncond[i] + cfgScale * (logitsCond[i] - logitsUncond[i])
                        }
                    } else {
                        logitsFinal = logitsCond
                    }
                } finally {
                    tokTensor.close()
                    timeTensor.close()
                    scTensor.close()
                }

                // Softmax self-conditioning update
                for (i in 0 until NUM_TOKENS) {
                    val off = i * VOCAB_SIZE
                    var maxL = Float.NEGATIVE_INFINITY
                    for (v in 0 until VOCAB_SIZE) {
                        if (logitsFinal[off + v] > maxL) maxL = logitsFinal[off + v]
                    }
                    var sumExp = 0.0f
                    for (v in 0 until VOCAB_SIZE) {
                        val e = exp(max(-50.0f, logitsFinal[off + v] - maxL))
                        sc[off + v] = e
                        sumExp += e
                    }
                    val invSum = 1.0f / (if (sumExp > 0f) sumExp else 1.0f)
                    for (v in 0 until VOCAB_SIZE) {
                        sc[off + v] *= invSum
                    }
                }

                // Bilateral symmetry blending
                if (symmetryStrength > 0.0f) {
                    for (y in 0 until 16) {
                        for (x in 0 until 8) {
                            val idxA = y * 16 + x
                            val idxB = y * 16 + (15 - x)
                            for (v in 0 until VOCAB_SIZE) {
                                val valA = logitsFinal[idxA * VOCAB_SIZE + v]
                                val valB = logitsFinal[idxB * VOCAB_SIZE + v]
                                logitsFinal[idxA * VOCAB_SIZE + v] = (1.0f - symmetryStrength) * valA + symmetryStrength * valB
                                logitsFinal[idxB * VOCAB_SIZE + v] = (1.0f - symmetryStrength) * valB + symmetryStrength * valA
                            }
                        }
                    }
                }

                // Spatial NMS & Gumbel-top-k priority sampling
                val rawConf = FloatArray(NUM_TOKENS) { Float.NEGATIVE_INFINITY }
                val gumbelScore = FloatArray(NUM_TOKENS) { Float.NEGATIVE_INFINITY }
                val candidates = IntArray(NUM_TOKENS)
                for (idx in 0 until NUM_TOKENS) {
                    if (!masked[idx]) {
                        candidates[idx] = curTokens[idx]
                        continue
                    }
                    var maxLogit = Float.NEGATIVE_INFINITY
                    var bestTok = 0
                    for (v in 0 until VOCAB_SIZE) {
                        val l = logitsFinal[idx * VOCAB_SIZE + v]
                        if (l > maxLogit) {
                            maxLogit = l
                            bestTok = v
                        }
                    }
                    candidates[idx] = bestTok
                    rawConf[idx] = maxLogit
                    val u = Random.nextFloat().coerceIn(1e-10f, 1.0f - 1e-10f)
                    val gumbel = -ln(-ln(u))
                    gumbelScore[idx] = maxLogit + 0.8f * (1.0f - frac) * gumbel
                }

                val priorities = FloatArray(NUM_TOKENS) { Float.NEGATIVE_INFINITY }
                for (idx in 0 until NUM_TOKENS) {
                    if (!masked[idx]) continue
                    val y = idx / 16
                    val x = idx % 16
                    var localMax = Float.NEGATIVE_INFINITY
                    for (dy in -1..1) {
                        for (dx in -1..1) {
                            val ny = y + dy
                            val nx = x + dx
                            if (ny in 0 until 16 && nx in 0 until 16) {
                                val nIdx = ny * 16 + nx
                                if (masked[nIdx] && rawConf[nIdx] > localMax) {
                                    localMax = rawConf[nIdx]
                                }
                            }
                        }
                    }
                    priorities[idx] = if (rawConf[idx] >= localMax - 1e-5f) gumbelScore[idx] else gumbelScore[idx] - 50.0f
                }

                val remVal = NyxDiffusionMath.cosineRemainingMasked(s, steps, NUM_TOKENS)
                var numMasked = 0
                for (i in 0 until NUM_TOKENS) if (masked[i]) numMasked++
                val numCommit = max(1, min(numMasked, numMasked - remVal))

                val sortedIndices = (0 until NUM_TOKENS).filter { masked[it] }.sortedByDescending { priorities[it] }
                for (c in 0 until min(numCommit, sortedIndices.size)) {
                    val commitIdx = sortedIndices[c]
                    curTokens[commitIdx] = candidates[commitIdx]
                    masked[commitIdx] = false
                }

                var afterMasked = 0
                for (i in 0 until NUM_TOKENS) if (masked[i]) afterMasked++
                val stepRgba = NyxDiffusionMath.tokensToRgbaBytes(curTokens, palette, 16, 16)
                val isFinal = s == steps - 1
                onProgress(
                    NyxDiffusionProgress(
                        step = s + 1,
                        totalSteps = steps,
                        maskedRatio = afterMasked.toFloat() / NUM_TOKENS.toFloat(),
                        width = 16,
                        height = 16,
                        rgba = stepRgba,
                        bitmap = rgbaBytesToBitmap(stepRgba, 16, 16, 16),
                        isFinal = isFinal,
                        variant = variant
                    )
                )
            }
        } finally {
            ttTensor.close()
            tpTensor?.close()
        }

        return NyxDiffusionMath.tokensToRgbaBytes(curTokens, palette, 16, 16)
    }

    private fun runMdlmPass(
        session: OrtSession,
        env: OrtEnvironment,
        variant: NyxModelVariant,
        tokTensor: OnnxTensor,
        timeTensor: OnnxTensor,
        ttTensor: OnnxTensor,
        tpTensor: OnnxTensor?,
        scTensor: OnnxTensor,
        dropText: Boolean
    ): FloatArray {
        val dropBuf = ByteBuffer.allocateDirect(1).order(ByteOrder.nativeOrder()).apply {
            put(if (dropText) 1.toByte() else 0.toByte())
            flip()
        }
        val dropTensor = OnnxTensor.createTensor(env, dropBuf, longArrayOf(1L), OnnxJavaType.BOOL)
        try {
            val feeds = if (variant == NyxModelVariant.NYX_26M) {
                mapOf(
                    "tokens" to tokTensor,
                    "timesteps" to timeTensor,
                    "text_tokens" to ttTensor,
                    "self_cond_probs" to scTensor,
                    "drop_text_mask" to dropTensor
                )
            } else {
                mapOf(
                    "pixel_tokens" to tokTensor,
                    "timesteps" to timeTensor,
                    "text_tokens" to ttTensor,
                    "text_pooled" to requireNotNull(tpTensor),
                    "x0_self_cond" to scTensor,
                    "drop_text_mask" to dropTensor
                )
            }
            val res = session.run(feeds)
            try {
                val logitsTensor = res.get(0) as OnnxTensor
                val logits = FloatArray(NUM_TOKENS * VOCAB_SIZE)
                logitsTensor.floatBuffer.get(logits)
                return logits
            } finally {
                res.close()
            }
        } finally {
            dropTensor.close()
        }
    }

    private suspend fun runRectifiedFlowHeunLoop(
        session: OrtSession,
        env: OrtEnvironment,
        embeddings: EncodedTextEmbeddings,
        steps: Int,
        cfgScale: Float,
        onProgress: suspend (NyxDiffusionProgress) -> Unit
    ): ByteArray {
        val totalLen = 4 * 32 * 32
        var x = NyxDiffusionMath.sampleGaussianNoise(totalLen)

        val condTokensTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(embeddings.condTokens), longArrayOf(1L, 32L, 768L))
        val condPoolTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(embeddings.condPooled), longArrayOf(1L, 768L))
        val uncondTokensTensor = OnnxTensor.createTensor(
            env,
            FloatBuffer.wrap(embeddings.uncondTokens ?: FloatArray(32 * 768)),
            longArrayOf(1L, 32L, 768L)
        )
        val uncondPoolTensor = OnnxTensor.createTensor(
            env,
            FloatBuffer.wrap(embeddings.uncondPooled ?: FloatArray(768)),
            longArrayOf(1L, 768L)
        )
        val condMaskTensor = createBoolTensor(env, embeddings.condMask ?: BooleanArray(32) { true })
        val uncondMaskTensor = createBoolTensor(env, embeddings.uncondMask ?: BooleanArray(32) { idx -> idx == 0 })

        try {
            val initRgba = NyxDiffusionMath.rgbaTensorToU8(x, isFinal = false, 32, 32)
            onProgress(
                NyxDiffusionProgress(
                    step = 0,
                    totalSteps = steps,
                    maskedRatio = 1.0f,
                    width = 32,
                    height = 32,
                    rgba = initRgba,
                    bitmap = rgbaBytesToBitmap(initRgba, 32, 32, 8),
                    isFinal = false,
                    variant = NyxModelVariant.NYX_36M
                )
            )

            fun predictVelocity(xState: FloatArray, tVal: Float): FloatArray {
                val xTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(xState), longArrayOf(1L, 4L, 32L, 32L))
                val tTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(floatArrayOf(tVal)), longArrayOf(1L))
                try {
                    val vCond = run36mPass(session, xTensor, tTensor, condPoolTensor, condTokensTensor, condMaskTensor)
                    if (NyxDiffusionMath.isCfgActiveFor36M(tVal, cfgScale)) {
                        val vUncond = run36mPass(session, xTensor, tTensor, uncondPoolTensor, uncondTokensTensor, uncondMaskTensor)
                        return FloatArray(totalLen) { i -> vUncond[i] + cfgScale * (vCond[i] - vUncond[i]) }
                    }
                    return vCond
                } finally {
                    xTensor.close()
                    tTensor.close()
                }
            }

            for (s in 0 until steps) {
                val tCurr = 1.0f - s.toFloat() / steps.toFloat()
                val tNext = 1.0f - (s + 1).toFloat() / steps.toFloat()
                val dt = tNext - tCurr

                val v1 = predictVelocity(x, tCurr)
                x = if (tNext <= 1e-6f) {
                    NyxDiffusionMath.heunAdvance(x, v1, null, dt)
                } else {
                    val xEuler = NyxDiffusionMath.heunAdvance(x, v1, null, dt)
                    val v2 = predictVelocity(xEuler, tNext)
                    NyxDiffusionMath.heunAdvance(x, v1, v2, dt)
                }

                val isFinal = s == steps - 1
                val stepRgba = NyxDiffusionMath.rgbaTensorToU8(x, isFinal = isFinal, 32, 32)
                onProgress(
                    NyxDiffusionProgress(
                        step = s + 1,
                        totalSteps = steps,
                        maskedRatio = tNext.coerceIn(0f, 1f),
                        width = 32,
                        height = 32,
                        rgba = stepRgba,
                        bitmap = rgbaBytesToBitmap(stepRgba, 32, 32, 8),
                        isFinal = isFinal,
                        variant = NyxModelVariant.NYX_36M
                    )
                )
            }
        } finally {
            condTokensTensor.close()
            condPoolTensor.close()
            uncondTokensTensor.close()
            uncondPoolTensor.close()
            condMaskTensor.close()
            uncondMaskTensor.close()
        }

        return NyxDiffusionMath.rgbaTensorToU8(x, isFinal = true, 32, 32)
    }

    private fun run36mPass(
        session: OrtSession,
        xTensor: OnnxTensor,
        tTensor: OnnxTensor,
        poolTensor: OnnxTensor,
        tokensTensor: OnnxTensor,
        maskTensor: OnnxTensor
    ): FloatArray {
        val feeds = mapOf(
            "x" to xTensor,
            "t" to tTensor,
            "text_pool" to poolTensor,
            "text_tokens" to tokensTensor,
            "text_mask" to maskTensor
        )
        val res = session.run(feeds)
        try {
            val outTensor = res.get(0) as OnnxTensor
            val vOut = FloatArray(4 * 32 * 32)
            outTensor.floatBuffer.get(vOut)
            return vOut
        } finally {
            res.close()
        }
    }

    private fun createBoolTensor(env: OrtEnvironment, mask: BooleanArray): OnnxTensor {
        val buf = ByteBuffer.allocateDirect(mask.size).order(ByteOrder.nativeOrder())
        for (b in mask) {
            buf.put(if (b) 1.toByte() else 0.toByte())
        }
        buf.flip()
        return OnnxTensor.createTensor(env, buf, longArrayOf(1L, mask.size.toLong()), OnnxJavaType.BOOL)
    }

    private fun rgbaBytesToBitmap(rgba: ByteArray, width: Int, height: Int, upscale: Int): Bitmap {
        val pixels = NyxDiffusionMath.rgbaBytesToArgbPixels(rgba, width, height, upscale)
        return Bitmap.createBitmap(pixels, width * upscale, height * upscale, Bitmap.Config.ARGB_8888)
    }

    /**
     * Converts 256 discrete tokens into a high-resolution crisp RGBA Bitmap (256x256).
     */
    fun tokensToBitmap(tokens: IntArray, upscale: Int = 16): Bitmap {
        val rgba = NyxDiffusionMath.tokensToRgbaBytes(tokens, PALETTE_COLORS, 16, 16)
        return rgbaBytesToBitmap(rgba, 16, 16, upscale)
    }
}
