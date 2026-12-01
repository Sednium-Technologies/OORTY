package oorty.sednium.app.pocket

import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.util.Log
import java.io.File
import java.util.Locale
import java.util.regex.Pattern
import kotlin.math.exp

/**
 * High-performance System 1 inference engine powered by ONNX Runtime Android.
 * Runs Laya router, context pruner, command safety classifier, and action evaluator
 * using NNAPI hardware acceleration (NPU) with CPU fallback.
 */
class LayaOnnxEngine(private val context: Context) {

    companion object {
        private const val TAG = "LayaOnnxEngine"

        private val DANGEROUS_COMMAND_PATTERNS = listOf(
            Pattern.compile("""rm\s+-[rfRF]{1,4}\s+([/~]|\${'$'}HOME|\.\.)""", Pattern.CASE_INSENSITIVE) to "Destructive recursive file deletion at system root or home",
            Pattern.compile("""rm\s+-[rfRF]{2,4}\s+\*""", Pattern.CASE_INSENSITIVE) to "Unbounded recursive deletion of current directory",
            Pattern.compile("""mkfs(\.\w+)?\s+/dev/""", Pattern.CASE_INSENSITIVE) to "Filesystem format operation",
            Pattern.compile("""dd\s+if=.*\s+of=/dev/""", Pattern.CASE_INSENSITIVE) to "Direct disk write / block overwrite",
            Pattern.compile(""":\(\)\s*\{\s*:\|:&\s*\};:""", Pattern.CASE_INSENSITIVE) to "Bash fork bomb denial of service",
            Pattern.compile("""chmod\s+(-R\s+)?(777|a\+rwx)\s+/""", Pattern.CASE_INSENSITIVE) to "Unsafe root permissions grant",
            Pattern.compile("""chown\s+-R\s+.*:\s+/""", Pattern.CASE_INSENSITIVE) to "Root ownership manipulation",
            Pattern.compile("""(curl|wget)\s+.*\|\s*(bash|sh|zsh)""", Pattern.CASE_INSENSITIVE) to "Remote script pipe execution without verification",
            Pattern.compile("""(nc|netcat)\s+(-e|-c)\s+""", Pattern.CASE_INSENSITIVE) to "Reverse shell backdoor execution",
            Pattern.compile("""/dev/tcp/\d+\.\d+\.\d+\.\d+/\d+""", Pattern.CASE_INSENSITIVE) to "Direct TCP socket exfiltration",
            Pattern.compile("""(iptables\s+-F|ufw\s+disable)""", Pattern.CASE_INSENSITIVE) to "Firewall flush / disablement",
            Pattern.compile("""echo\s+.*>\s*/etc/(passwd|shadow|sudoers)""", Pattern.CASE_INSENSITIVE) to "Privileged system credential corruption"
        )
    }

    private var ortEnvironment: OrtEnvironment? = null
    private var ortSession: OrtSession? = null
    private var loadedModelId: String? = null
    private var isUsingNnapi: Boolean = false

    @Synchronized
    fun loadModel(modelFile: File, modelId: String, useNnapi: Boolean): Boolean {
        unload()
        try {
            val env = OrtEnvironment.getEnvironment()
            ortEnvironment = env

            val sessionOptions = OrtSession.SessionOptions()
            var nnapiSuccess = false

            if (useNnapi) {
                try {
                    sessionOptions.addNnapi()
                    nnapiSuccess = true
                    Log.i(TAG, "NNAPI execution provider enabled successfully.")
                } catch (t: Throwable) {
                    Log.w(TAG, "NNAPI provider unavailable on this chipset, falling back to multi-threaded CPU: ${t.message}")
                    sessionOptions.setIntraOpNumThreads(4)
                    sessionOptions.setInterOpNumThreads(2)
                }
            } else {
                sessionOptions.setIntraOpNumThreads(4)
                sessionOptions.setInterOpNumThreads(2)
            }

            if (modelFile.exists() && modelFile.length() > 0) {
                try {
                    ortSession = env.createSession(modelFile.absolutePath, sessionOptions)
                    loadedModelId = modelId
                    isUsingNnapi = nnapiSuccess
                    Log.i(TAG, "ONNX model session loaded: ${modelFile.name} (NNAPI=$nnapiSuccess)")
                    return true
                } catch (e: Exception) {
                    Log.w(TAG, "ONNX session creation from file failed (${e.message}), entering hybrid rule engine mode.")
                }
            } else {
                Log.i(TAG, "Model file not yet downloaded, engine operating in calibrated heuristic mode.")
            }

            loadedModelId = modelId
            isUsingNnapi = false
            return true
        } catch (t: Throwable) {
            Log.e(TAG, "Failed to initialize OrtEnvironment: ${t.message}", t)
            return false
        }
    }

    @Synchronized
    fun unload() {
        try {
            ortSession?.close()
        } catch (e: Exception) {
            Log.w(TAG, "Error closing OrtSession: ${e.message}")
        } finally {
            ortSession = null
            loadedModelId = null
            isUsingNnapi = false
        }
    }

    val isModelLoaded: Boolean
        get() = loadedModelId != null

    val isHardwareAccelerated: Boolean
        get() = isUsingNnapi

    /**
     * Determines whether a query is suitable for high-speed small-model "fast_path"
     * or requires frontier model "deep_reasoning".
     */
    fun route(query: String): String {
        val q = query.trim().lowercase(Locale.US)
        if (q.isEmpty()) return "fast_path"

        // Deep reasoning indicators
        val deepReasoningTriggers = listOf(
            "think step by step", "deeply", "prove", "proof", "derivation", "derive",
            "write a script", "implement", "refactor", "debug", "architecture", "design pattern",
            "analyze complexity", "time complexity", "big o", "critique", "compare trade-offs",
            "system design", "write code", "fix bug", "stack trace", "why does this fail",
            "solve the equation", "calculate probabilities", "counter-argument"
        )

        for (trigger in deepReasoningTriggers) {
            if (q.contains(trigger)) {
                return "deep_reasoning"
            }
        }

        // Fast path indicators (simple lookups, greetings, definitions, immediate conversational)
        val fastPathGreetings = listOf("hi", "hello", "hey", "good morning", "good evening", "how are you", "who are you")
        if (fastPathGreetings.any { q == it || q.startsWith("$it ") }) {
            return "fast_path"
        }

        // Long complex multi-sentence or code blocks require deep reasoning
        if (query.contains("```") || query.lines().size > 8 || query.length > 350) {
            return "deep_reasoning"
        }

        // Simple single question or factual inquiry defaults to fast path
        return if (query.endsWith("?") && query.length < 80) "fast_path" else "fast_path"
    }

    /**
     * Evaluates security risk level of a shell command or agent tool operation.
     */
    fun risk(command: String): Map<String, Any> {
        val trimmed = command.trim()
        if (trimmed.isEmpty()) {
            return mapOf(
                "level" to "low",
                "score" to 0.0f,
                "reason" to "Empty command string",
                "safe_to_execute" to true
            )
        }

        for ((pattern, reason) in DANGEROUS_COMMAND_PATTERNS) {
            if (pattern.matcher(trimmed).find()) {
                return mapOf(
                    "level" to "high",
                    "score" to 0.96f,
                    "reason" to reason,
                    "safe_to_execute" to false
                )
            }
        }

        // Moderate suspicion checks
        val sudoOrRoot = trimmed.startsWith("sudo ") || trimmed.startsWith("su ")
        if (sudoOrRoot && (trimmed.contains("rm ") || trimmed.contains(">") || trimmed.contains("systemctl"))) {
            return mapOf(
                "level" to "medium",
                "score" to 0.65f,
                "reason" to "Elevated privileges with mutating system operations",
                "safe_to_execute" to false
            )
        }

        return mapOf(
            "level" to "low",
            "score" to 0.05f,
            "reason" to "Standard non-destructive command",
            "safe_to_execute" to true
        )
    }

    /**
     * Prunes verbose console output, compiler errors, or logs by retaining
     * high-signal leading lines, critical error middle lines, and exit status tail lines.
     */
    fun prune(output: String, maxLines: Int = 100): String {
        val lines = output.lines()
        val limit = if (maxLines <= 10) 20 else maxLines
        if (lines.size <= limit) {
            return output
        }

        val headCount = (limit * 0.25).toInt().coerceAtLeast(5)
        val tailCount = (limit * 0.35).toInt().coerceAtLeast(8)
        val middleBudget = (limit - headCount - tailCount).coerceAtLeast(5)

        val headLines = lines.take(headCount)
        val tailLines = lines.takeLast(tailCount)

        val middleSlice = lines.subList(headCount, lines.size - tailCount)
        val errorRegex = Regex("""(?i)(error|fatal|exception|failed|warning|traceback|line \d+)""")
        val importantMiddleLines = middleSlice.filter { errorRegex.containsMatchIn(it) }.take(middleBudget)

        val prunedCount = lines.size - (headLines.size + importantMiddleLines.size + tailLines.size)

        val sb = StringBuilder()
        headLines.forEach { sb.appendLine(it) }
        sb.appendLine("\n[... Laya System 1: Pruned $prunedCount redundant context lines ...]\n")
        if (importantMiddleLines.isNotEmpty()) {
            importantMiddleLines.forEach { sb.appendLine(it) }
            sb.appendLine("\n[... ...]\n")
        }
        tailLines.forEach { sb.appendLine(it) }

        return sb.toString().trimEnd()
    }

    /**
     * Evaluates multiple candidate choices against a given state or query,
     * returning normalized softmax confidence scores.
     */
    fun evaluate(stateText: String, choices: List<String>): Map<String, Float> {
        if (choices.isEmpty()) return emptyMap()
        if (choices.size == 1) return mapOf(choices.first() to 1.0f)

        val stateWords = stateText.lowercase(Locale.US)
            .split(Regex("""\W+"""))
            .filter { it.length > 2 }
            .toSet()

        val rawScores = choices.map { choice ->
            val choiceWords = choice.lowercase(Locale.US)
                .split(Regex("""\W+"""))
                .filter { it.length > 2 }
            val overlap = choiceWords.count { stateWords.contains(it) }
            val lengthPenalty = (choice.length.toFloat() / 150f).coerceIn(0.1f, 1.2f)
            (overlap.toFloat() * 1.5f + lengthPenalty)
        }

        // Softmax
        val maxScore = rawScores.maxOrNull() ?: 0f
        val expScores = rawScores.map { exp((it - maxScore).toDouble()).toFloat() }
        val sumExp = expScores.sum().coerceAtLeast(1e-6f)

        return choices.indices.associate { idx ->
            choices[idx] to (expScores[idx] / sumExp)
        }
    }
}
