package oorty.sednium.app.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.ModelIconType
import oorty.sednium.app.model.ModelOption
import java.io.IOException
import java.util.concurrent.TimeUnit

enum class RosetteEndpointFlavor {
    VERCEL_GATEWAY,
    ROSETTE_SERVER
}

data class RockyGatewayState(
    val telemetry: JsonObject? = null,
    val logs: JsonArray? = null,
    val rotation: JsonObject? = null,
    val breaker: JsonObject? = null,
    val rpm: JsonObject? = null,
    val cache: JsonElement? = null,
    val cacheIndex: JsonObject? = null,
    val context: JsonObject? = null
) {
    fun toRequestConfigJson(): JsonObject? {
        if (rotation == null && breaker == null && rpm == null && cacheIndex == null) return null
        return buildJsonObject {
            rotation?.let { put("rotationIndexes", it) }
            breaker?.let { put("breakerState", it) }
            rpm?.let { put("rpmState", it) }
            cacheIndex?.let { put("cacheIndex", it) }
        }
    }

    companion object {
        fun fromResponseJson(root: JsonObject, previous: RockyGatewayState = RockyGatewayState()): RockyGatewayState {
            return RockyGatewayState(
                telemetry = (root["_rocky_telemetry"] as? JsonObject) ?: previous.telemetry,
                logs = (root["_rocky_logs"] as? JsonArray) ?: previous.logs,
                rotation = (root["_rocky_rotation"] as? JsonObject) ?: previous.rotation,
                breaker = (root["_rocky_breaker"] as? JsonObject) ?: previous.breaker,
                rpm = (root["_rocky_rpm"] as? JsonObject) ?: previous.rpm,
                cache = root["_rocky_cache"]?.takeIf { it !is JsonNull } ?: previous.cache,
                cacheIndex = (root["_rocky_cache_index"] as? JsonObject) ?: previous.cacheIndex,
                context = (root["_rocky_context"] as? JsonObject) ?: previous.context
            )
        }
    }
}

data class RosetteGatewayConfig(
    val flavor: RosetteEndpointFlavor = RosetteEndpointFlavor.VERCEL_GATEWAY,
    val baseUrl: String = SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL,
    val apiKey: String = "",
    val scopedKey: String = "",
    val keysHeader: String? = null,
    val waterfallHeader: String? = null,
    val rockyState: RockyGatewayState = RockyGatewayState()
)

data class RosetteChatMessage(
    val role: String,
    val content: JsonElement,
    val toolCallId: String? = null,
    val toolCalls: JsonArray? = null
) {
    constructor(role: String, text: String) : this(role, JsonPrimitive(text))

    fun toJson(): JsonObject = buildJsonObject {
        put("role", JsonPrimitive(role))
        put("content", content)
        toolCallId?.let { put("tool_call_id", JsonPrimitive(it)) }
        toolCalls?.let { put("tool_calls", it) }
    }
}

data class RosetteChatResponse(
    val content: String,
    val rawJson: JsonObject,
    val rockyState: RockyGatewayState,
    val toolCalls: JsonArray? = null
)

data class RosetteOrchestrateResponse(
    val task: String,
    val leader: String,
    val collaborators: List<String>,
    val finalCode: String,
    val conversation: JsonArray,
    val simulated: Boolean,
    val rockyState: RockyGatewayState,
    val rawJson: JsonObject
)

class RosetteGatewayException(
    message: String,
    val statusCode: Int? = null,
    val rockyState: RockyGatewayState = RockyGatewayState()
) : IOException(message)

/**
 * Client for Sednium Rosette Gateways:
 * - `vercel-gateway`: `/api/chat`, `/api/orchestrate`, `/api/models` with `Authorization: Bearer`,
 *   `x-rocky-scoped-key`, `x-rocky-keys`, `x-rocky-waterfall`, and `_rocky_*` stateless state round-tripping.
 * - `rosette-server`: `/v1/chat/completions`, `/v1/runs`, `/v1/models` with `Authorization: Bearer` / `x-api-key`.
 */
class RosetteGatewayClient(
    private val httpClient: OkHttpClient = DEFAULT_HTTP_CLIENT
) {
    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
        private val LENIENT_JSON = Json { ignoreUnknownKeys = true }

        val DEFAULT_HTTP_CLIENT: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(60, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .writeTimeout(60, TimeUnit.SECONDS)
                .build()
        }

        fun normalizeBaseUrl(rawUrl: String): String {
            val trimmed = rawUrl.trim().trimEnd('/')
            return trimmed.ifBlank { SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL }
        }

        fun resolveFlavor(baseUrl: String, explicitFlavor: RosetteEndpointFlavor? = null): RosetteEndpointFlavor {
            if (explicitFlavor != null) return explicitFlavor
            val lower = baseUrl.lowercase()
            return if (lower.contains("rosette.sednium.com") || lower.contains("vercel.app")) {
                RosetteEndpointFlavor.VERCEL_GATEWAY
            } else if (lower.contains("localhost") || lower.contains("127.0.0.1") || lower.contains("10.0.2.2") || lower.endsWith("/v1")) {
                RosetteEndpointFlavor.ROSETTE_SERVER
            } else {
                RosetteEndpointFlavor.VERCEL_GATEWAY
            }
        }
    }

    private fun buildHeaders(config: RosetteGatewayConfig, builder: Request.Builder) {
        builder.header("Accept", "application/json")
        builder.header("User-Agent", SedniumBrandConfig.USER_AGENT)

        val cleanKey = config.apiKey.trim()
        if (cleanKey.isNotEmpty()) {
            builder.header("Authorization", "Bearer $cleanKey")
            if (config.flavor == RosetteEndpointFlavor.ROSETTE_SERVER) {
                builder.header("x-api-key", cleanKey)
            }
        }

        val cleanScoped = config.scopedKey.trim()
        if (cleanScoped.isNotEmpty()) {
            builder.header("x-rocky-scoped-key", cleanScoped)
        }

        if (config.flavor == RosetteEndpointFlavor.VERCEL_GATEWAY) {
            config.keysHeader?.trim()?.takeIf { it.isNotEmpty() }?.let {
                builder.header("x-rocky-keys", it)
            }
            config.waterfallHeader?.trim()?.takeIf { it.isNotEmpty() }?.let {
                builder.header("x-rocky-waterfall", it)
            }
        }
    }

    private fun endpointUrl(baseUrl: String, path: String): String {
        val base = normalizeBaseUrl(baseUrl).removeSuffix("/v1").removeSuffix("/api")
        val cleanPath = if (path.startsWith("/")) path else "/$path"
        return "$base$cleanPath"
    }

    suspend fun chat(
        config: RosetteGatewayConfig,
        model: String,
        messages: List<RosetteChatMessage>,
        temperature: Float? = null,
        topP: Float? = null,
        maxTokens: Int? = null,
        tools: JsonArray? = null
    ): RosetteChatResponse = withContext(Dispatchers.IO) {
        val path = when (config.flavor) {
            RosetteEndpointFlavor.VERCEL_GATEWAY -> "/api/chat"
            RosetteEndpointFlavor.ROSETTE_SERVER -> "/v1/chat/completions"
        }

        val payload = buildJsonObject {
            if (model.isNotBlank() && model != "rosette-auto" && model != "rosette-orchestrate") {
                put("model", JsonPrimitive(model))
            }
            put("messages", buildJsonArray { messages.forEach { add(it.toJson()) } })
            if (config.flavor == RosetteEndpointFlavor.ROSETTE_SERVER) {
                put("stream", JsonPrimitive(false))
            }
            temperature?.let { put("temperature", JsonPrimitive(it)) }
            topP?.let { put("top_p", JsonPrimitive(it)) }
            maxTokens?.let { put("max_tokens", JsonPrimitive(it)) }
            tools?.let { put("tools", it) }

            if (config.flavor == RosetteEndpointFlavor.VERCEL_GATEWAY) {
                config.rockyState.toRequestConfigJson()?.let { cfg ->
                    put("config", cfg)
                }
            }
        }

        val reqBuilder = Request.Builder()
            .url(endpointUrl(config.baseUrl, path))
            .post(payload.toString().toRequestBody(JSON_MEDIA_TYPE))
        buildHeaders(config, reqBuilder)

        httpClient.newCall(reqBuilder.build()).execute().use { response ->
            val rawBody = response.body?.string().orEmpty()
            val parsed = runCatching { LENIENT_JSON.parseToJsonElement(rawBody).jsonObject }.getOrNull()
            val updatedState = if (parsed != null) {
                RockyGatewayState.fromResponseJson(parsed, config.rockyState)
            } else {
                config.rockyState
            }

            if (!response.isSuccessful) {
                val errMsg = parsed?.get("error")?.let { err ->
                    when (err) {
                        is JsonPrimitive -> err.contentOrNull
                        is JsonObject -> err["message"]?.jsonPrimitive?.contentOrNull
                        else -> null
                    }
                } ?: rawBody.ifBlank { "HTTP ${response.code}" }
                throw RosetteGatewayException(errMsg, response.code, updatedState)
            }

            val root = parsed ?: throw RosetteGatewayException(
                "Malformed JSON response from Rosette gateway",
                response.code,
                updatedState
            )
            val messageObj = root["choices"]?.jsonArray?.getOrNull(0)?.jsonObject?.get("message") as? JsonObject
            val textContent = (messageObj?.get("content") as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content
                ?: (root["text"] as? JsonPrimitive)?.contentOrNull
                ?: (root["final_text"] as? JsonPrimitive)?.contentOrNull
                ?: ""
            val toolCalls = messageObj?.get("tool_calls") as? JsonArray

            RosetteChatResponse(
                content = textContent,
                rawJson = root,
                rockyState = updatedState,
                toolCalls = toolCalls
            )
        }
    }

    suspend fun streamChat(
        config: RosetteGatewayConfig,
        model: String,
        messages: List<RosetteChatMessage>,
        temperature: Float? = null,
        topP: Float? = null,
        maxTokens: Int? = null,
        onDelta: (text: String, thought: String?) -> Unit
    ): RosetteChatResponse = withContext(Dispatchers.IO) {
        if (model == "rosette-orchestrate") {
            val lastUserPrompt = messages.lastOrNull { it.role == "user" }?.let {
                (it.content as? JsonPrimitive)?.contentOrNull ?: it.content.toString()
            }.orEmpty()
            val history = if (messages.size > 1) messages.dropLast(1) else emptyList()
            val orch = orchestrate(
                config = config,
                prompt = lastUserPrompt,
                history = history
            )
            val summary = buildString {
                if (orch.leader.isNotBlank()) {
                    append("**Leader:** ").append(orch.leader)
                    if (orch.collaborators.isNotEmpty()) {
                        append(" | **Collaborators:** ").append(orch.collaborators.joinToString(", "))
                    }
                    append("\n\n")
                }
                append(orch.finalCode)
            }
            onDelta(summary, null)
            return@withContext RosetteChatResponse(
                content = summary,
                rawJson = orch.rawJson,
                rockyState = orch.rockyState
            )
        }

        if (config.flavor == RosetteEndpointFlavor.VERCEL_GATEWAY) {
            val reply = chat(config, model, messages, temperature, topP, maxTokens)
            if (reply.content.isNotEmpty()) {
                onDelta(reply.content, null)
            }
            return@withContext reply
        }

        // rosette-server supports SSE streaming on /v1/chat/completions
        val payload = buildJsonObject {
            if (model.isNotBlank() && model != "rosette-auto") {
                put("model", JsonPrimitive(model))
            }
            put("messages", buildJsonArray { messages.forEach { add(it.toJson()) } })
            put("stream", JsonPrimitive(true))
            temperature?.let { put("temperature", JsonPrimitive(it)) }
            topP?.let { put("top_p", JsonPrimitive(it)) }
            maxTokens?.let { put("max_tokens", JsonPrimitive(it)) }
        }

        val reqBuilder = Request.Builder()
            .url(endpointUrl(config.baseUrl, "/v1/chat/completions"))
            .post(payload.toString().toRequestBody(JSON_MEDIA_TYPE))
        buildHeaders(config, reqBuilder)
        reqBuilder.header("Accept", "text/event-stream, application/json")

        httpClient.newCall(reqBuilder.build()).execute().use { response ->
            val contentType = response.header("Content-Type").orEmpty().lowercase()
            if (!response.isSuccessful) {
                val errBody = response.body?.string().orEmpty()
                throw RosetteGatewayException(errBody.ifBlank { "HTTP ${response.code}" }, response.code)
            }

            if (!contentType.contains("text/event-stream")) {
                val rawBody = response.body?.string().orEmpty()
                val root = LENIENT_JSON.parseToJsonElement(rawBody).jsonObject
                val content = root["choices"]?.jsonArray?.getOrNull(0)?.jsonObject
                    ?.get("message")?.jsonObject?.get("content")?.jsonPrimitive?.contentOrNull
                    ?: root["text"]?.jsonPrimitive?.contentOrNull
                    ?: ""
                if (content.isNotEmpty()) onDelta(content, null)
                return@withContext RosetteChatResponse(
                    content = content,
                    rawJson = root,
                    rockyState = RockyGatewayState.fromResponseJson(root, config.rockyState)
                )
            }

            val accumulated = StringBuilder()
            var lastRoot = JsonObject(emptyMap())
            response.body?.byteStream()?.bufferedReader()?.use { reader ->
                var line: String? = null
                while (reader.readLine().also { line = it } != null) {
                    val current = line!!
                    if (current.startsWith("data: ") && current != "data: [DONE]") {
                        val data = current.removePrefix("data: ").trim()
                        val chunk = runCatching { LENIENT_JSON.parseToJsonElement(data).jsonObject }.getOrNull() ?: continue
                        lastRoot = chunk
                        val delta = chunk["choices"]?.jsonArray?.getOrNull(0)?.jsonObject?.get("delta") as? JsonObject
                        val thought = delta?.get("reasoning_content")?.jsonPrimitive?.contentOrNull
                            ?: delta?.get("reasoning")?.jsonPrimitive?.contentOrNull
                            ?: delta?.get("thought")?.jsonPrimitive?.contentOrNull
                        val text = delta?.get("content")?.jsonPrimitive?.contentOrNull
                            ?: chunk["delta"]?.jsonPrimitive?.contentOrNull
                        if (!thought.isNullOrEmpty()) onDelta("", thought)
                        if (!text.isNullOrEmpty()) {
                            accumulated.append(text)
                            onDelta(text, null)
                        }
                    }
                }
            }

            RosetteChatResponse(
                content = accumulated.toString(),
                rawJson = lastRoot,
                rockyState = RockyGatewayState.fromResponseJson(lastRoot, config.rockyState)
            )
        }
    }

    suspend fun orchestrate(
        config: RosetteGatewayConfig,
        prompt: String,
        models: List<String> = emptyList(),
        history: List<RosetteChatMessage> = emptyList(),
        ghostMode: Boolean = false
    ): RosetteOrchestrateResponse = withContext(Dispatchers.IO) {
        val path = when (config.flavor) {
            RosetteEndpointFlavor.VERCEL_GATEWAY -> "/api/orchestrate"
            RosetteEndpointFlavor.ROSETTE_SERVER -> "/v1/runs"
        }

        val payload = buildJsonObject {
            put("prompt", JsonPrimitive(prompt))
            if (models.isNotEmpty()) {
                put("models", buildJsonArray { models.forEach { add(JsonPrimitive(it)) } })
            }
            if (history.isNotEmpty()) {
                val historyKey = if (config.flavor == RosetteEndpointFlavor.VERCEL_GATEWAY) "history" else "messages"
                put(historyKey, buildJsonArray { history.forEach { add(it.toJson()) } })
            }
            if (config.flavor == RosetteEndpointFlavor.VERCEL_GATEWAY) {
                if (ghostMode) put("ghostMode", JsonPrimitive(true))
                config.rockyState.breaker?.let { put("breakerState", it) }
                config.rockyState.rpm?.let { put("rpmState", it) }
            }
        }

        val reqBuilder = Request.Builder()
            .url(endpointUrl(config.baseUrl, path))
            .post(payload.toString().toRequestBody(JSON_MEDIA_TYPE))
        buildHeaders(config, reqBuilder)

        httpClient.newCall(reqBuilder.build()).execute().use { response ->
            val rawBody = response.body?.string().orEmpty()
            val parsed = runCatching { LENIENT_JSON.parseToJsonElement(rawBody).jsonObject }.getOrNull()
            val updatedState = if (parsed != null) {
                RockyGatewayState.fromResponseJson(parsed, config.rockyState)
            } else {
                config.rockyState
            }

            if (!response.isSuccessful) {
                val errMsg = parsed?.get("error")?.jsonPrimitive?.contentOrNull
                    ?: rawBody.ifBlank { "HTTP ${response.code}" }
                throw RosetteGatewayException(errMsg, response.code, updatedState)
            }

            val root = parsed ?: throw RosetteGatewayException(
                "Malformed JSON response from Rosette orchestrator",
                response.code,
                updatedState
            )

            val leader = root["leader"]?.jsonPrimitive?.contentOrNull
                ?: root["winning_squad"]?.jsonPrimitive?.contentOrNull
                ?: ""
            val collaborators = (root["collaborators"] as? JsonArray)?.mapNotNull {
                (it as? JsonPrimitive)?.contentOrNull
            } ?: emptyList()
            val finalCode = root["finalCode"]?.jsonPrimitive?.contentOrNull
                ?: root["text"]?.jsonPrimitive?.contentOrNull
                ?: root["final_text"]?.jsonPrimitive?.contentOrNull
                ?: root["choices"]?.jsonArray?.getOrNull(0)?.jsonObject?.get("message")?.jsonObject?.get("content")?.jsonPrimitive?.contentOrNull
                ?: ""
            val conversation = root["conversation"] as? JsonArray ?: JsonArray(emptyList())
            val simulated = root["simulated"]?.jsonPrimitive?.contentOrNull?.toBooleanStrictOrNull() ?: false

            RosetteOrchestrateResponse(
                task = root["task"]?.jsonPrimitive?.contentOrNull ?: prompt,
                leader = leader,
                collaborators = collaborators,
                finalCode = finalCode,
                conversation = conversation,
                simulated = simulated,
                rockyState = updatedState,
                rawJson = root
            )
        }
    }

    suspend fun listModels(
        config: RosetteGatewayConfig,
        provider: String? = null,
        providerKey: String? = null
    ): List<ModelOption> = withContext(Dispatchers.IO) {
        val path = when (config.flavor) {
            RosetteEndpointFlavor.VERCEL_GATEWAY -> "/api/models"
            RosetteEndpointFlavor.ROSETTE_SERVER -> "/v1/models"
        }

        val reqBuilder = Request.Builder()
        if (config.flavor == RosetteEndpointFlavor.VERCEL_GATEWAY && !provider.isNullOrBlank()) {
            val bodyJson = buildJsonObject {
                put("provider", JsonPrimitive(provider))
                if (!providerKey.isNullOrBlank()) put("key", JsonPrimitive(providerKey))
            }
            reqBuilder.url(endpointUrl(config.baseUrl, path))
                .post(bodyJson.toString().toRequestBody(JSON_MEDIA_TYPE))
        } else {
            reqBuilder.url(endpointUrl(config.baseUrl, path)).get()
        }
        buildHeaders(config, reqBuilder)

        httpClient.newCall(reqBuilder.build()).execute().use { response ->
            val rawBody = response.body?.string().orEmpty()
            val root = runCatching { LENIENT_JSON.parseToJsonElement(rawBody).jsonObject }.getOrNull()
                ?: throw RosetteGatewayException("Malformed /models response", response.code)

            if (!response.isSuccessful) {
                val errMsg = root["error"]?.jsonPrimitive?.contentOrNull ?: "HTTP ${response.code}"
                throw RosetteGatewayException(errMsg, response.code)
            }

            val options = linkedMapOf<String, ModelOption>()

            (root["configured"] as? JsonArray)?.forEach { elem ->
                val obj = elem as? JsonObject ?: return@forEach
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val name = obj["name"]?.jsonPrimitive?.contentOrNull ?: id
                val prov = obj["provider"]?.jsonPrimitive?.contentOrNull
                val label = if (!prov.isNullOrBlank()) "$name ($prov)" else name
                options[id] = ModelOption(id, label, iconForModel(id))
            }

            (root["data"] as? JsonArray)?.forEach { elem ->
                val obj = elem as? JsonObject ?: return@forEach
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val name = obj["display_name"]?.jsonPrimitive?.contentOrNull ?: id
                options.putIfAbsent(id, ModelOption(id, name, iconForModel(id)))
            }

            (root["models"] as? JsonArray)?.forEach { elem ->
                val id = (elem as? JsonPrimitive)?.contentOrNull ?: return@forEach
                options.putIfAbsent(id, ModelOption(id, id, iconForModel(id)))
            }

            (root["squads"] as? JsonArray)?.forEach { elem ->
                val obj = elem as? JsonObject ?: return@forEach
                val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val desc = obj["description"]?.jsonPrimitive?.contentOrNull ?: id
                options.putIfAbsent(id, ModelOption(id, desc, ModelIconType.AGENT))
            }

            options.values.toList()
        }
    }

    private fun iconForModel(id: String): ModelIconType {
        val lower = id.lowercase()
        return when {
            lower.contains("orchestrate") || lower.contains("squad") -> ModelIconType.AGENT
            lower.contains("code") || lower.contains("claude") -> ModelIconType.CODE
            lower.contains("flash") || lower.contains("mini") || lower.contains("fast") -> ModelIconType.LIGHTNING
            lower.contains("vision") || lower.contains("vl") -> ModelIconType.IMAGE
            else -> ModelIconType.AUTO
        }
    }
}
