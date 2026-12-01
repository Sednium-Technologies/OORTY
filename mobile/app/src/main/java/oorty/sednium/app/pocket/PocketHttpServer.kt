package oorty.sednium.app.pocket

import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.util.UUID

/**
 * Lightweight, high-throughput Coroutine-based HTTP Server running on-device.
 * Exposes OpenAI-compatible REST endpoints (/v1/chat/completions, /v1/embeddings, /v1/models)
 * along with Laya System 1 endpoints (/route, /prune, /risk, /evaluate).
 */
class PocketHttpServer(
    val port: Int = 8000,
    private val layaEngine: LayaOnnxEngine,
    private val getActiveModel: () -> PocketModelInfo,
    private val getHardwareProvider: () -> String,
    private val generateCompletion: suspend (prompt: String, maxTokens: Int, temperature: Float, systemInstruction: String, onToken: (String) -> Unit) -> String,
    private val generateEmbedding: (text: String) -> FloatArray,
    private val getAllModels: () -> List<PocketModelInfo>,
    private val onTelemetryUpdate: (latencyMs: Long, tokensSaved: Long) -> Unit,
    private val context: android.content.Context? = null,
    private val needleEngine: NeedleToolEngine? = null
) {
    companion object {
        private const val TAG = "PocketHttpServer"
    }

    private var serverSocket: ServerSocket? = null
    private var serverScope: CoroutineScope? = null
    @Volatile var isRunning: Boolean = false
        private set

    @Synchronized
    fun start(): Boolean {
        if (isRunning) return true
        return try {
            val sSocket = ServerSocket(port).apply {
                reuseAddress = true
            }
            serverSocket = sSocket
            isRunning = true

            val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
            serverScope = scope

            scope.launch {
                Log.i(TAG, "PocketHttpServer started listening on port $port")
                while (isActive && isRunning) {
                    try {
                        val clientSocket = sSocket.accept()
                        launch {
                            handleClientSocket(clientSocket)
                        }
                    } catch (se: SocketException) {
                        // Expected when serverSocket.close() is called
                        break
                    } catch (e: Exception) {
                        Log.w(TAG, "Error accepting client connection: ${e.message}")
                    }
                }
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to bind PocketHttpServer to port $port: ${e.message}", e)
            isRunning = false
            false
        }
    }

    @Synchronized
    fun stop() {
        if (!isRunning) return
        isRunning = false
        try {
            serverSocket?.close()
        } catch (e: Exception) {
            Log.w(TAG, "Error closing serverSocket: ${e.message}")
        } finally {
            serverSocket = null
        }
        serverScope?.cancel()
        serverScope = null
        Log.i(TAG, "PocketHttpServer stopped.")
    }

    private suspend fun handleClientSocket(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 30000
            val startTime = System.currentTimeMillis()
            try {
                val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
                val outputStream = s.getOutputStream()

                // Read Request Line
                val requestLine = reader.readLine() ?: return
                val parts = requestLine.split(" ")
                if (parts.size < 2) {
                    sendResponse(outputStream, 400, "Bad Request", """{"error":"Malformed request line"}""")
                    return
                }

                val method = parts[0].uppercase()
                val path = parts[1].substringBefore("?")

                // Read Headers
                var contentLength = 0
                var line: String? = reader.readLine()
                while (!line.isNullOrEmpty()) {
                    val headerLower = line.lowercase()
                    if (headerLower.startsWith("content-length:")) {
                        contentLength = headerLower.substringAfter("content-length:").trim().toIntOrNull() ?: 0
                    }
                    line = reader.readLine()
                }

                // Handle CORS Preflight
                if (method == "OPTIONS") {
                    sendCorsPreflight(outputStream)
                    return
                }

                // Read Body
                val body = if (contentLength > 0) {
                    val charArray = CharArray(contentLength)
                    var readTotal = 0
                    while (readTotal < contentLength) {
                        val read = reader.read(charArray, readTotal, contentLength - readTotal)
                        if (read == -1) break
                        readTotal += read
                    }
                    String(charArray, 0, readTotal)
                } else {
                    ""
                }

                routeRequest(method, path, body, outputStream, startTime)
            } catch (e: Exception) {
                Log.w(TAG, "Exception handling request: ${e.message}")
            }
        }
    }

    private suspend fun routeRequest(
        method: String,
        path: String,
        body: String,
        outputStream: OutputStream,
        startTime: Long
    ) {
        when {
            // GET / or GET /health
            method == "GET" && (path == "/" || path == "/health") -> {
                val active = getActiveModel()
                val resp = JSONObject().apply {
                    put("status", "healthy")
                    put("service", "Oorty Pocket Server")
                    put("model", active.name)
                    put("engine", active.engineType.name)
                    put("hardware_acceleration", getHardwareProvider())
                    put("port", port)
                    put("timestamp", System.currentTimeMillis())
                }
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // GET /v1/models (OpenAI-compatible)
            method == "GET" && path == "/v1/models" -> {
                val modelsList = getAllModels()
                val dataArray = JSONArray()
                for (m in modelsList) {
                    dataArray.put(JSONObject().apply {
                        put("id", m.id)
                        put("object", "model")
                        put("created", 1700000000L)
                        put("owned_by", "oorty-pocket")
                        put("root", m.id)
                        put("parent", JSONObject.NULL)
                        put("permission", JSONArray())
                    })
                }
                val resp = JSONObject().apply {
                    put("object", "list")
                    put("data", dataArray)
                }
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // POST /v1/chat/completions (OpenAI-compatible)
            method == "POST" && path == "/v1/chat/completions" -> {
                val json = parseJsonSafe(body)
                val modelId = json?.optString("model")?.takeIf { it.isNotBlank() } ?: getActiveModel().id
                val stream = json?.optBoolean("stream", false) ?: false
                val temperature = json?.optDouble("temperature", 0.7)?.toFloat() ?: 0.7f
                val maxTokens = json?.optInt("max_tokens", 1024) ?: 1024

                // Extract conversation prompt
                val messagesArray = json?.optJSONArray("messages") ?: JSONArray()
                var systemInstruction = ""
                val promptBuilder = StringBuilder()

                for (i in 0 until messagesArray.length()) {
                    val msgObj = messagesArray.optJSONObject(i) ?: continue
                    val role = msgObj.optString("role", "user").lowercase()
                    val content = msgObj.optString("content", "")

                    if (role == "system") {
                        systemInstruction = content
                    } else {
                        val roleTag = if (role == "assistant") "Assistant" else "User"
                        promptBuilder.append("$roleTag: $content\n")
                    }
                }
                val finalPrompt = promptBuilder.toString().trim()
                val completionId = "chatcmpl-" + UUID.randomUUID().toString().replace("-", "").take(16)
                val createdTime = System.currentTimeMillis() / 1000L

                if (stream) {
                    sendSseHeader(outputStream)
                    var generatedTokens = 0

                    try {
                        generateCompletion(finalPrompt, maxTokens, temperature, systemInstruction) { token ->
                            generatedTokens++
                            val chunkObj = JSONObject().apply {
                                put("id", completionId)
                                put("object", "chat.completion.chunk")
                                put("created", createdTime)
                                put("model", modelId)
                                put("choices", JSONArray().put(JSONObject().apply {
                                    put("index", 0)
                                    put("delta", JSONObject().put("content", token))
                                    put("finish_reason", JSONObject.NULL)
                                }))
                            }
                            sendSseChunk(outputStream, chunkObj)
                        }

                        // Terminal chunk
                        val finishChunk = JSONObject().apply {
                            put("id", completionId)
                            put("object", "chat.completion.chunk")
                            put("created", createdTime)
                            put("model", modelId)
                            put("choices", JSONArray().put(JSONObject().apply {
                                put("index", 0)
                                put("delta", JSONObject())
                                put("finish_reason", "stop")
                            }))
                        }
                        sendSseChunk(outputStream, finishChunk)
                        outputStream.write("data: [DONE]\n\n".toByteArray(Charsets.UTF_8))
                        outputStream.flush()
                    } catch (t: Throwable) {
                        Log.w(TAG, "Streaming error: ${t.message}")
                    }

                    val latency = System.currentTimeMillis() - startTime
                    onTelemetryUpdate(latency, 0L)
                } else {
                    val result = generateCompletion(finalPrompt, maxTokens, temperature, systemInstruction) { /* non-streaming */ }
                    val promptTokens = (finalPrompt.length / 4).coerceAtLeast(1)
                    val completionTokens = (result.length / 4).coerceAtLeast(1)

                    val resp = JSONObject().apply {
                        put("id", completionId)
                        put("object", "chat.completion")
                        put("created", createdTime)
                        put("model", modelId)
                        put("choices", JSONArray().put(JSONObject().apply {
                            put("index", 0)
                            put("message", JSONObject().apply {
                                put("role", "assistant")
                                put("content", result)
                            })
                            put("finish_reason", "stop")
                        }))
                        put("usage", JSONObject().apply {
                            put("prompt_tokens", promptTokens)
                            put("completion_tokens", completionTokens)
                            put("total_tokens", promptTokens + completionTokens)
                        })
                    }
                    val latency = System.currentTimeMillis() - startTime
                    onTelemetryUpdate(latency, 0L)
                    sendResponse(outputStream, 200, "OK", resp.toString())
                }
            }

            // POST /v1/embeddings (OpenAI-compatible)
            method == "POST" && path == "/v1/embeddings" -> {
                val json = parseJsonSafe(body)
                val modelId = json?.optString("model")?.takeIf { it.isNotBlank() } ?: "embedding-gemma-2"
                val dataArray = JSONArray()
                var totalPromptChars = 0

                val rawInput = json?.opt("input")
                if (rawInput is JSONArray) {
                    for (i in 0 until rawInput.length()) {
                        val text = rawInput.optString(i, "")
                        totalPromptChars += text.length
                        val vector = generateEmbedding(text)
                        val vectorArray = JSONArray()
                        for (v in vector) vectorArray.put(v.toDouble())

                        dataArray.put(JSONObject().apply {
                            put("object", "embedding")
                            put("embedding", vectorArray)
                            put("index", i)
                        })
                    }
                } else {
                    val text = json?.optString("input", "") ?: ""
                    totalPromptChars += text.length
                    val vector = generateEmbedding(text)
                    val vectorArray = JSONArray()
                    for (v in vector) vectorArray.put(v.toDouble())

                    dataArray.put(JSONObject().apply {
                        put("object", "embedding")
                        put("embedding", vectorArray)
                        put("index", 0)
                    })
                }

                val promptTokens = (totalPromptChars / 4).coerceAtLeast(1)
                val resp = JSONObject().apply {
                    put("object", "list")
                    put("data", dataArray)
                    put("model", modelId)
                    put("usage", JSONObject().apply {
                        put("prompt_tokens", promptTokens)
                        put("total_tokens", promptTokens)
                    })
                }
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // POST /route
            method == "POST" && path == "/route" -> {
                val json = parseJsonSafe(body)
                val query = json?.optString("query")?.ifEmpty { null }
                    ?: json?.optString("prompt")
                    ?: ""

                val decision = layaEngine.route(query)
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)

                val resp = JSONObject().apply {
                    put("route", decision)
                    put("query_length", query.length)
                    put("model", getActiveModel().name)
                    put("latency_ms", latency)
                }
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // POST /prune
            method == "POST" && path == "/prune" -> {
                val json = parseJsonSafe(body)
                val output = json?.optString("output") ?: json?.optString("content") ?: ""
                val maxLines = json?.optInt("max_lines", 80) ?: 80

                val pruned = layaEngine.prune(output, maxLines)
                val latency = System.currentTimeMillis() - startTime
                val savedBytes = (output.length - pruned.length).coerceAtLeast(0)
                val savedTokens = (savedBytes / 4).toLong()

                onTelemetryUpdate(latency, savedTokens)

                val resp = JSONObject().apply {
                    put("pruned_output", pruned)
                    put("original_length", output.length)
                    put("pruned_length", pruned.length)
                    put("original_lines", output.lines().size)
                    put("pruned_lines", pruned.lines().size)
                    put("tokens_saved_estimate", savedTokens)
                    put("latency_ms", latency)
                }
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // POST /risk
            method == "POST" && path == "/risk" -> {
                val json = parseJsonSafe(body)
                val command = json?.optString("command") ?: json?.optString("script") ?: ""

                val assessment = layaEngine.risk(command)
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)

                val resp = JSONObject().apply {
                    put("level", assessment["level"])
                    put("score", assessment["score"])
                    put("reason", assessment["reason"])
                    put("safe_to_execute", assessment["safe_to_execute"])
                    put("command", command)
                    put("latency_ms", latency)
                }
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // POST /evaluate
            method == "POST" && path == "/evaluate" -> {
                val json = parseJsonSafe(body)
                val stateText = json?.optString("state") ?: ""
                val choicesArray = json?.optJSONArray("choices") ?: JSONArray()
                val choices = (0 until choicesArray.length()).map { choicesArray.getString(it) }

                val scores = layaEngine.evaluate(stateText, choices)
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)

                val scoresJson = JSONObject()
                scores.forEach { (k, v) -> scoresJson.put(k, v) }

                val resp = JSONObject().apply {
                    put("scores", scoresJson)
                    put("choices_count", choices.size)
                    put("latency_ms", latency)
                }
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // GET /v1/tools/list
            method == "GET" && (path == "/v1/tools/list" || path == "/tools/list") -> {
                val tools = oorty.sednium.app.mcp.DeviceTools.getBuiltInTools()
                val dataArray = JSONArray()
                for (qt in tools) {
                    dataArray.put(JSONObject().apply {
                        put("name", qt.tool.name)
                        put("description", qt.tool.description ?: "")
                        put("qualified_name", qt.qualifiedName)
                        put("parameters", JSONObject(qt.tool.inputSchema.toString()))
                    })
                }
                val resp = JSONObject().apply {
                    put("object", "list")
                    put("tools", dataArray)
                }
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            // POST /v1/tools/execute
            method == "POST" && (path == "/v1/tools/execute" || path == "/tools/execute") -> {
                if (context != null) {
                    val json = parseJsonSafe(body)
                    val toolName = json?.optString("name") ?: ""
                    val argsObj = json?.optJSONObject("arguments") ?: JSONObject()
                    val argsMap = mutableMapOf<String, kotlinx.serialization.json.JsonElement>()
                    val keys = argsObj.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        argsMap[k] = kotlinx.serialization.json.JsonPrimitive(argsObj.optString(k))
                    }
                    val arguments = kotlinx.serialization.json.JsonObject(argsMap)
                    val res = oorty.sednium.app.mcp.DeviceTools.execute(context, toolName, arguments)
                    val outText = res.content.joinToString("\n") { block ->
                        if (block is oorty.sednium.app.mcp.ContentBlock.Text) block.text else ""
                    }
                    val latency = System.currentTimeMillis() - startTime
                    onTelemetryUpdate(latency, 0L)
                    val resp = JSONObject().apply {
                        put("name", toolName)
                        put("is_error", res.isError)
                        put("result", outText)
                    }
                    sendResponse(outputStream, 200, "OK", resp.toString())
                } else {
                    sendResponse(outputStream, 500, "Internal Server Error", """{"error":"Android context unavailable"}""")
                }
            }

            // POST /v1/needle/parse
            method == "POST" && (path == "/v1/needle/parse" || path == "/needle/parse") -> {
                val json = parseJsonSafe(body)
                val promptText = json?.optString("prompt") ?: json?.optString("query") ?: ""
                val availableTools = oorty.sednium.app.mcp.DeviceTools.getBuiltInTools().map {
                    oorty.sednium.app.mcp.LlmTool(
                        qualifiedName = it.qualifiedName,
                        description = it.tool.description,
                        parameters = it.tool.inputSchema
                    )
                }
                val calls = needleEngine?.parseToolCalls(promptText, availableTools) ?: emptyList()
                val callsArray = JSONArray()
                for (call in calls) {
                    callsArray.put(JSONObject().apply {
                        put("id", call.callId)
                        put("name", call.qualifiedName)
                        put("arguments", JSONObject(call.arguments.toString()))
                    })
                }
                val latency = System.currentTimeMillis() - startTime
                onTelemetryUpdate(latency, 0L)
                val resp = JSONObject().apply {
                    put("tool_calls", callsArray)
                    put("count", calls.size)
                    put("latency_ms", latency)
                }
                sendResponse(outputStream, 200, "OK", resp.toString())
            }

            else -> {
                sendResponse(outputStream, 404, "Not Found", """{"error":"Endpoint not found: $method $path"}""")
            }
        }
    }

    private fun parseJsonSafe(raw: String): JSONObject? {
        return try {
            if (raw.isNotBlank()) JSONObject(raw) else JSONObject()
        } catch (e: Exception) {
            null
        }
    }

    private fun sendResponse(
        outputStream: OutputStream,
        statusCode: Int,
        statusMsg: String,
        jsonBody: String
    ) {
        val bodyBytes = jsonBody.toByteArray(Charsets.UTF_8)
        val header = buildString {
            append("HTTP/1.1 $statusCode $statusMsg\r\n")
            append("Content-Type: application/json; charset=utf-8\r\n")
            append("Content-Length: ${bodyBytes.size}\r\n")
            append("Connection: close\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type, Authorization\r\n")
            append("\r\n")
        }
        outputStream.write(header.toByteArray(Charsets.UTF_8))
        outputStream.write(bodyBytes)
        outputStream.flush()
    }

    private fun sendSseHeader(outputStream: OutputStream) {
        val header = buildString {
            append("HTTP/1.1 200 OK\r\n")
            append("Content-Type: text/event-stream; charset=utf-8\r\n")
            append("Cache-Control: no-cache\r\n")
            append("Connection: close\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type, Authorization\r\n")
            append("\r\n")
        }
        outputStream.write(header.toByteArray(Charsets.UTF_8))
        outputStream.flush()
    }

    private fun sendSseChunk(outputStream: OutputStream, json: JSONObject) {
        val chunk = "data: ${json}\n\n"
        outputStream.write(chunk.toByteArray(Charsets.UTF_8))
        outputStream.flush()
    }

    private fun sendCorsPreflight(outputStream: OutputStream) {
        val header = buildString {
            append("HTTP/1.1 204 No Content\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type, Authorization\r\n")
            append("Access-Control-Max-Age: 86400\r\n")
            append("Content-Length: 0\r\n")
            append("Connection: close\r\n")
            append("\r\n")
        }
        outputStream.write(header.toByteArray(Charsets.UTF_8))
        outputStream.flush()
    }
}
