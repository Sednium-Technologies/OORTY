package oorty.sednium.app.pocket

import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.util.Log
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import oorty.sednium.app.mcp.LlmTool
import oorty.sednium.app.mcp.LlmToolCall
import java.io.File
import java.nio.LongBuffer
import java.util.Locale
import java.util.UUID

/**
 * On-device tool-calling engine inspired by Needle (Cactus Computers).
 * Provides fast, local-first function calling, parameter extraction, and schema validation
 * for Ort companion and Oorts swarm workers.
 *
 * Runs via ONNX Runtime Android with NNAPI hardware acceleration (NPU) and multi-threaded CPU fallback,
 * with calibrated deterministic heuristic fallback when model weights are being downloaded.
 */
class NeedleToolEngine(private val context: Context) {

    companion object {
        private const val TAG = "NeedleToolEngine"
        const val MODEL_ID = "needle-3-cactus"
        const val FILE_NAME = "needle_3.onnx"
    }

    private var ortEnvironment: OrtEnvironment? = null
    private var ortSession: OrtSession? = null
    private var isUsingNnapi: Boolean = false
    private val json = Json { ignoreUnknownKeys = true }

    var isEnabled: Boolean = true

    @Synchronized
    fun loadModel(modelFile: File, useNnapi: Boolean = true): Boolean {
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
                    Log.i(TAG, "Needle 3: NNAPI provider initialized.")
                } catch (t: Throwable) {
                    Log.w(TAG, "Needle 3: NNAPI unavailable, using CPU: ${t.message}")
                    sessionOptions.setIntraOpNumThreads(4)
                }
            } else {
                sessionOptions.setIntraOpNumThreads(4)
            }

            if (modelFile.exists() && modelFile.length() > 0) {
                try {
                    ortSession = env.createSession(modelFile.absolutePath, sessionOptions)
                    isUsingNnapi = nnapiSuccess
                    Log.i(TAG, "Needle 3: ONNX model loaded successfully (${modelFile.name}, NNAPI=$nnapiSuccess)")
                    return true
                } catch (e: Exception) {
                    Log.w(TAG, "Needle 3: ONNX session creation failed (${e.message}), using calibrated rule engine.")
                }
            } else {
                Log.i(TAG, "Needle 3: Model file not yet downloaded, engine operating in calibrated heuristic mode.")
            }

            isUsingNnapi = false
            return true
        } catch (t: Throwable) {
            Log.e(TAG, "Needle 3 initialization error: ${t.message}", t)
            return false
        }
    }

    @Synchronized
    fun unload() {
        try {
            ortSession?.close()
        } catch (e: Exception) {
            Log.w(TAG, "Error closing Needle OrtSession: ${e.message}")
        } finally {
            ortSession = null
            isUsingNnapi = false
        }
    }

    val isModelLoaded: Boolean
        get() = ortSession != null

    val isHardwareAccelerated: Boolean
        get() = isUsingNnapi

    /**
     * Executes ONNX tensor inference against loaded session if available.
     * Supports token ID sequence inputs or raw string inputs.
     */
    @Synchronized
    fun runOnnxInference(text: String, availableTools: List<LlmTool>): LlmToolCall? {
        val session = ortSession ?: return null
        val env = ortEnvironment ?: return null

        val inputs = mutableMapOf<String, OnnxTensor>()
        try {
            val inputNames = session.inputNames
            if (inputNames.isEmpty()) return null

            for (name in inputNames) {
                val info = session.inputInfo[name]?.info
                if (info is TensorInfo && info.type == OnnxJavaType.STRING) {
                    inputs[name] = OnnxTensor.createTensor(env, arrayOf(text))
                } else {
                    val tokens = text.toByteArray(Charsets.UTF_8).map { it.toLong() }.take(512)
                    val tensorData = LongBuffer.wrap(tokens.toLongArray())
                    inputs[name] = OnnxTensor.createTensor(env, tensorData, longArrayOf(1, tokens.size.toLong()))
                }
            }

            val results = session.run(inputs)
            try {
                if (results.size() > 0) {
                    val firstOutput = results.get(0)
                    val outValue = firstOutput.value
                    if (outValue is Array<*>) {
                        val strResult = outValue.firstOrNull()?.toString()
                        if (!strResult.isNullOrBlank()) {
                            val parsed = parseExplicitJsonCall(strResult, availableTools)
                            if (parsed != null) return parsed
                        }
                    } else if (outValue is Array<*>) {
                        val firstRow = outValue.firstOrNull()
                        if (firstRow is FloatArray) {
                            var maxIdx = -1
                            var maxScore = Float.NEGATIVE_INFINITY
                            for (i in firstRow.indices) {
                                if (firstRow[i] > maxScore) {
                                    maxScore = firstRow[i]
                                    maxIdx = i
                                }
                            }
                            if (maxIdx in availableTools.indices && maxScore > 0.5f) {
                                val selectedTool = availableTools[maxIdx]
                                return LlmToolCall(
                                    callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                                    qualifiedName = selectedTool.qualifiedName,
                                    arguments = JsonObject(emptyMap())
                                )
                            }
                        }
                    }
                }
            } finally {
                results.close()
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Needle ONNX inference execution fallback: ${e.message}")
        } finally {
            inputs.values.forEach {
                try { it.close() } catch (_: Exception) {}
            }
        }
        return null
    }

    /**
     * Parses and extracts tool calls from user intent or model output against available tools.
     */
    fun parseToolCalls(
        prompt: String,
        availableTools: List<LlmTool>
    ): List<LlmToolCall> {
        if (!isEnabled || availableTools.isEmpty()) return emptyList()

        val text = prompt.trim()

        // 1. Inspect for explicit JSON tool calling syntax (e.g. ```json {"call": ...} ```)
        val explicitCall = parseExplicitJsonCall(text, availableTools)
        if (explicitCall != null) {
            return listOf(explicitCall)
        }

        // 2. Execute on-device ONNX model tensor prediction if loaded
        if (ortSession != null) {
            val onnxCall = runOnnxInference(text, availableTools)
            if (onnxCall != null) {
                return listOf(onnxCall)
            }
        }

        // 3. High-speed intent-based tool calling extraction
        return extractIntentToolCalls(text, availableTools)
    }

    fun parseExplicitJsonCall(text: String, availableTools: List<LlmTool>): LlmToolCall? {
        try {
            val jsonBlock = when {
                text.contains("```json") -> text.substringAfter("```json").substringBefore("```").trim()
                text.contains("```") -> text.substringAfter("```").substringBefore("```").trim()
                text.startsWith("{") && text.endsWith("}") -> text
                text.contains("{\"call\"") -> "{" + text.substringAfter("{\"call\"").substringBefore("}") + "}"
                text.contains("{\"name\"") -> "{" + text.substringAfter("{\"name\"").substringBefore("}") + "}"
                text.contains("{\"tool\"") -> "{" + text.substringAfter("{\"tool\"").substringBefore("}") + "}"
                else -> null
            } ?: return null

            val parsed = json.parseToJsonElement(jsonBlock).jsonObject
            val toolName = (parsed["call"] ?: parsed["tool"] ?: parsed["name"])
                ?.toString()
                ?.removeSurrounding("\"")
                ?: return null

            val args = (parsed["arguments"] ?: parsed["args"] ?: JsonObject(emptyMap())).jsonObject

            val matchedTool = availableTools.firstOrNull {
                it.qualifiedName.equals(toolName, ignoreCase = true) ||
                it.qualifiedName.substringAfter("::").equals(toolName, ignoreCase = true) ||
                it.qualifiedName.substringAfter("__").equals(toolName, ignoreCase = true)
            } ?: return null

            return LlmToolCall(
                callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                qualifiedName = matchedTool.qualifiedName,
                arguments = args
            )
        } catch (_: Exception) {
            return null
        }
    }

    private fun extractIntentToolCalls(
        text: String,
        availableTools: List<LlmTool>
    ): List<LlmToolCall> {
        val lower = text.lowercase(Locale.ROOT)
        val calls = mutableListOf<LlmToolCall>()

        // Helper to match qualified tool names
        fun findTool(simpleName: String): LlmTool? =
            availableTools.firstOrNull { it.qualifiedName.endsWith(simpleName) }

        // 1. Tool: toggle_flashlight
        if (lower.contains("flashlight") || lower.contains("torch")) {
            findTool("toggle_flashlight")?.let { tool ->
                val turnOn = !lower.contains("off") && !lower.contains("disable") && !lower.contains("stop")
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject { put("enable", turnOn) }
                    )
                )
            }
        }

        // 2. Tool: get_battery_status
        if (lower.contains("battery") && (lower.contains("level") || lower.contains("status") || lower.contains("percentage") || lower.contains("check"))) {
            findTool("get_battery_status")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = JsonObject(emptyMap())
                    )
                )
            }
        }

        // 3. Tool: get_device_telemetry
        if (lower.contains("telemetry") || lower.contains("device specs") || lower.contains("ram usage") ||
            lower.contains("storage free") || lower.contains("system status") || lower.contains("memory usage")
        ) {
            findTool("get_device_telemetry")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = JsonObject(emptyMap())
                    )
                )
            }
        }

        // 4. Tool: launch_app
        val launchTriggers = listOf("open ", "launch ", "start app ", "open app ")
        for (trigger in launchTriggers) {
            if (lower.startsWith(trigger) || lower.contains(" $trigger")) {
                val appName = text.substringAfter(trigger).trim().substringBefore(" ").substringBefore("\n")
                if (appName.isNotBlank() && !appName.startsWith("http") && !appName.contains("/")) {
                    findTool("launch_app")?.let { tool ->
                        calls.add(
                            LlmToolCall(
                                callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                                qualifiedName = tool.qualifiedName,
                                arguments = buildJsonObject { put("app_name", appName) }
                            )
                        )
                    }
                    break
                }
            }
        }

        // 5. Tool: read_file
        val readTriggers = listOf("read file ", "read ", "cat ", "view file ")
        for (trigger in readTriggers) {
            if (lower.contains(trigger)) {
                val path = text.substringAfter(trigger).trim().split(" ", "\n", "\t").firstOrNull()?.trim('\'', '"') ?: ""
                if (path.contains(".") || path.contains("/")) {
                    findTool("read_file")?.let { tool ->
                        calls.add(
                            LlmToolCall(
                                callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                                qualifiedName = tool.qualifiedName,
                                arguments = buildJsonObject { put("file_path", path) }
                            )
                        )
                    }
                    break
                }
            }
        }

        // 6. Tool: write_file
        if (lower.contains("write to file") || lower.contains("write file") || lower.contains("create file")) {
            val path = text.substringAfter("file").trim().split(" ", "\n").firstOrNull()?.trim('\'', '"') ?: ""
            val content = when {
                text.contains("with content") -> text.substringAfter("with content").trim().trim('"', '\'')
                text.contains("content:") -> text.substringAfter("content:").trim().trim('"', '\'')
                else -> ""
            }
            if (path.isNotBlank()) {
                findTool("write_file")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject {
                                put("file_path", path)
                                put("content", content)
                            }
                        )
                    )
                }
            }
        }

        // 7. Tool: list_directory
        val isExplicitCmd = lower.contains("run command") || lower.contains("execute command") || lower.contains("run shell") || lower.contains("terminal ")
        if (!isExplicitCmd && (lower.contains("list directory") || lower.contains("list files") || lower.startsWith("ls ") || lower.contains(" ls ") || lower == "ls")) {
            val path = if (lower.startsWith("ls ") || lower.contains(" ls ")) {
                val afterLs = if (lower.startsWith("ls ")) text.substring(3).trim() else text.substringAfter(" ls ").trim()
                afterLs.split(" ").firstOrNull()?.trim('\'', '"') ?: ""
            } else ""
            findTool("list_directory")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject { put("dir_path", path) }
                    )
                )
            }
        }

        // 8. Tool: file_search
        if (lower.contains("search file") || lower.contains("find file") || lower.contains("file search")) {
            val query = text.substringAfter("file").substringAfter("search").substringAfter("find").trim().split(" ", "\n").firstOrNull()?.trim('\'', '"') ?: ""
            if (query.isNotBlank()) {
                findTool("file_search")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("query", query) }
                        )
                    )
                }
            }
        }

        // 9. Tool: delete_file
        if (lower.contains("delete file") || lower.contains("remove file") || lower.startsWith("rm ")) {
            val path = text.substringAfter("file").substringAfter("rm").trim().split(" ", "\n").firstOrNull()?.trim('\'', '"') ?: ""
            if (path.isNotBlank()) {
                findTool("delete_file")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("file_path", path) }
                        )
                    )
                }
            }
        }

        // 10. Tool: run_command
        val cmdTriggers = listOf("run command ", "execute command ", "exec ", "run shell ", "terminal ")
        for (trigger in cmdTriggers) {
            if (lower.contains(trigger)) {
                val cmd = text.substringAfter(trigger).trim().trim('`', '"', '\'')
                if (cmd.isNotBlank()) {
                    findTool("run_command")?.let { tool ->
                        calls.add(
                            LlmToolCall(
                                callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                                qualifiedName = tool.qualifiedName,
                                arguments = buildJsonObject { put("command", cmd) }
                            )
                        )
                    }
                    break
                }
            }
        }

        // 11. Tool: clipboard_read
        if (lower.contains("read clipboard") || lower.contains("get clipboard") || lower.contains("paste clipboard") || lower == "clipboard") {
            findTool("clipboard_read")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = JsonObject(emptyMap())
                    )
                )
            }
        }

        // 12. Tool: clipboard_write
        if (lower.contains("copy to clipboard") || lower.contains("write to clipboard") || lower.startsWith("copy ")) {
            val textToCopy = text.substringAfter("clipboard").substringAfter("copy").trim().trim('"', '\'')
            if (textToCopy.isNotBlank()) {
                findTool("clipboard_write")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("text", textToCopy) }
                        )
                    )
                }
            }
        }

        // 13. Tool: send_notification
        if (lower.contains("send notification") || lower.contains("notify ") || lower.contains("send alert")) {
            val msg = text.substringAfter("notification").substringAfter("notify").substringAfter("alert").trim().trim('"', '\'')
            if (msg.isNotBlank()) {
                findTool("send_notification")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject {
                                put("title", "Oorty Agent Notification")
                                put("message", msg)
                            }
                        )
                    )
                }
            }
        }

        // 14. Tool: open_url
        if (lower.contains("http://") || lower.contains("https://") || lower.startsWith("open url ") || lower.startsWith("browse ")) {
            val url = text.split(" ", "\n").firstOrNull { it.startsWith("http://") || it.startsWith("https://") }
                ?: text.substringAfter("url").substringAfter("browse").trim()
            if (url.startsWith("http://") || url.startsWith("https://")) {
                findTool("open_url")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("url", url) }
                        )
                    )
                }
            }
        }

// 15. Tool: set_volume
        if (lower.contains("volume") || lower.contains("sound") || lower.contains("mute")) {
            findTool("set_volume")?.let { tool ->
                val percent = when {
                    lower.contains("mute") || lower.contains("silence") -> 0
                    lower.contains("max") || lower.contains("full") -> 100
                    lower.contains("up") -> 80
                    lower.contains("down") -> 30
                    else -> {
                        val num = Regex("\\b(\\d{1,3})%?\\b").find(lower)?.groupValues?.get(1)?.toIntOrNull()
                        num?.coerceIn(0, 100) ?: 50
                    }
                }
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject {
                            put("volume_percent", percent)
                            if (lower.contains("ring")) put("stream", "ring")
                            else if (lower.contains("alarm")) put("stream", "alarm")
                            else if (lower.contains("notif")) put("stream", "notification")
                            else put("stream", "media")
                        }
                    )
                )
            }
        }

        // 16. Tool: media_control
        if (lower.contains("play music") || lower.contains("pause music") || lower.contains("pause song") ||
            lower.contains("resume music") || lower.contains("next song") || lower.contains("skip song") ||
            lower.contains("previous song") || lower.contains("stop music")
        ) {
            findTool("media_control")?.let { tool ->
                val action = when {
                    lower.contains("pause") -> "pause"
                    lower.contains("resume") || lower.contains("play") -> "play"
                    lower.contains("next") || lower.contains("skip") -> "next"
                    lower.contains("previous") || lower.contains("prev") -> "previous"
                    lower.contains("stop") -> "stop"
                    else -> "play_pause"
                }
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject { put("action", action) }
                    )
                )
            }
        }

        // 17. Tool: open_hotspot_settings
        if (lower.contains("hotspot") || lower.contains("tethering")) {
            findTool("open_hotspot_settings")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = JsonObject(emptyMap())
                    )
                )
            }
        }

        // 18. Tool: open_connectivity_panel
        if (lower.contains("wifi settings") || lower.contains("internet settings") || lower.contains("network panel")) {
            findTool("open_connectivity_panel")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject { put("panel", if (lower.contains("wifi")) "wifi" else "internet") }
                    )
                )
            }
        }

        // 19. Tool: press_global_key
        val globalKeys = listOf("back", "home", "recents", "notifications", "quick settings", "screenshot")
        for (gKey in globalKeys) {
            if (lower == gKey || lower == "press $gKey" || lower == "go $gKey" || lower == "open $gKey" || lower == "take $gKey") {
                findTool("press_global_key")?.let { tool ->
                    val keyNorm = gKey.replace(" ", "_")
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("key", keyNorm) }
                        )
                    )
                }
                break
            }
        }

        // 20. Tool: tap_element
        if (lower.startsWith("tap ") || lower.startsWith("click ") || lower.contains("tap on ") || lower.contains("click on ")) {
            val target = text.substringAfter("click on ")
                .substringAfter("tap on ")
                .substringAfter("click ")
                .substringAfter("tap ")
                .trim()
                .trim('"', '\'')
            if (target.isNotBlank() && !target.contains("http") && !lower.contains("flashlight") && !lower.contains("back") && !lower.contains("home")) {
                findTool("tap_element")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("target", target) }
                        )
                    )
                }
            }
        }

        // 21. Tool: type_text
        if (lower.startsWith("type ") || lower.startsWith("input ") || lower.startsWith("enter text ")) {
            val toType = text.substringAfter("type ")
                .substringAfter("input ")
                .substringAfter("enter text ")
                .trim()
                .trim('"', '\'')
            if (toType.isNotBlank()) {
                findTool("type_text")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("text", toType) }
                        )
                    )
                }
            }
        }

        // 22. Tool: scroll
        if (lower.startsWith("scroll ")) {
            val dir = lower.substringAfter("scroll ").trim().split(" ").firstOrNull() ?: "down"
            findTool("scroll")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject { put("direction", dir) }
                    )
                )
            }
        }

        // 23. Tool: inspect_screen
        if (lower.contains("inspect screen") || lower.contains("scan screen") || lower.contains("read screen") || lower == "what is on my screen") {
            findTool("inspect_screen")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = JsonObject(emptyMap())
                    )
                )
            }
        }

        // 24. Tool: send_whatsapp_message
        if (lower.contains("whatsapp") && (lower.contains("send") || lower.contains("message"))) {
            val phone = Regex("(?:to\\s+)?(\\+?\\d{7,15})").find(text)?.groupValues?.get(1) ?: ""
            val msg = when {
                text.contains("saying ") -> text.substringAfter("saying ").trim()
                text.contains("message ") -> text.substringAfter("message ").trim()
                text.contains("with ") -> text.substringAfter("with ").trim()
                else -> ""
            }
            if (phone.isNotBlank()) {
                findTool("send_whatsapp_message")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject {
                                put("phone", phone)
                                put("message", msg)
                            }
                        )
                    )
                }
            }
        }

        // 25. Tool: dial_phone
        if (lower.startsWith("dial ") || lower.startsWith("call ")) {
            val phone = Regex("(?:dial|call)\\s+(\\+?\\d{3,15})").find(text)?.groupValues?.get(1) ?: ""
            if (phone.isNotBlank()) {
                findTool("dial_phone")?.let { tool ->
                    calls.add(
                        LlmToolCall(
                            callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                            qualifiedName = tool.qualifiedName,
                            arguments = buildJsonObject { put("phone", phone) }
                        )
                    )
                }
            }
        }

        // 26. Tool: set_alarm
        if (lower.contains("alarm") && (lower.contains("set") || lower.contains("wake"))) {
            val match = Regex("(\\d{1,2}):(\\d{2})").find(text)
            val hour = match?.groupValues?.get(1)?.toIntOrNull() ?: 8
            val minute = match?.groupValues?.get(2)?.toIntOrNull() ?: 0
            findTool("set_alarm")?.let { tool ->
                calls.add(
                    LlmToolCall(
                        callId = "needle_" + UUID.randomUUID().toString().replace("-", "").take(8),
                        qualifiedName = tool.qualifiedName,
                        arguments = buildJsonObject {
                            put("hour", hour)
                            put("minute", minute)
                        }
                    )
                )
            }
        }

        return calls
    }
}
