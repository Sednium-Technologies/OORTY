package oorty.sednium.app.api

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.PROVIDER_CONFIG
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets

class RosetteGatewayClientTest {

    private lateinit var server: HttpServer
    private lateinit var baseUrl: String
    private val json = Json { ignoreUnknownKeys = true }

    private val recordedRequests = mutableListOf<RecordedRequest>()

    data class RecordedRequest(
        val method: String,
        val path: String,
        val headers: Map<String, String>,
        val body: String
    )

    @Before
    fun setUp() {
        recordedRequests.clear()
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            val path = exchange.requestURI.path
            val method = exchange.requestMethod
            val headers = exchange.requestHeaders.entries.associate { (k, v) ->
                k.lowercase() to v.joinToString(",")
            }
            val bodyBytes = exchange.requestBody.readBytes()
            val body = String(bodyBytes, StandardCharsets.UTF_8)
            recordedRequests.add(RecordedRequest(method, path, headers, body))

            val (status, contentType, respBody) = when (path) {
                "/api/chat" -> Triple(
                    200,
                    "application/json",
                    """
                    {
                      "choices": [{"message": {"role": "assistant", "content": "Hello from Vercel Rosette!"}, "finish_reason": "stop"}],
                      "_rocky_telemetry": {"provider": "openai", "tokens": 42, "model": "gpt-4o", "simulated": false},
                      "_rocky_logs": [{"timestamp": "12:00:00", "provider": "SYSTEM", "msg": "routed", "type": "success"}],
                      "_rocky_rotation": {"openai": 1},
                      "_rocky_breaker": {"openai": 0},
                      "_rocky_rpm": {"openai": [1700000000]},
                      "_rocky_cache": {"hit": false},
                      "_rocky_cache_index": {"hash1": {"tokens": 42}},
                      "_rocky_context": {"deltaPromptTokens": 12}
                    }
                    """.trimIndent()
                )
                "/api/orchestrate" -> Triple(
                    200,
                    "application/json",
                    """
                    {
                      "task": "build app",
                      "leader": "PrimaryClaude",
                      "collaborators": ["FastGroq"],
                      "conversation": [
                        {"sender": "Rosette Orchestrator", "role": "system", "content": "elected"},
                        {"sender": "Leader (PrimaryClaude)", "role": "leader", "content": "done"}
                      ],
                      "finalCode": "Final orchestrated output",
                      "simulated": false,
                      "_rocky_logs": [{"timestamp": "12:00:01", "provider": "ORCH", "msg": "ok", "type": "success"}],
                      "_rocky_breaker": {"anthropic": 0},
                      "_rocky_rpm": {"anthropic": [1700000001]}
                    }
                    """.trimIndent()
                )
                "/api/models" -> Triple(
                    200,
                    "application/json",
                    """
                    {
                      "object": "list",
                      "data": [{"id": "primary-gpt4o", "object": "model"}],
                      "models": ["primary-gpt4o"],
                      "configured": [{"id": "primary-gpt4o", "name": "Primary GPT-4o", "provider": "openai", "model": "gpt-4o"}]
                    }
                    """.trimIndent()
                )
                "/v1/chat/completions" -> {
                    val isStream = body.contains("\"stream\":true")
                    if (isStream) {
                        Triple(
                            200,
                            "text/event-stream",
                            "data: {\"choices\":[{\"delta\":{\"content\":\"Hello \"}}]}\n\n" +
                                "data: {\"choices\":[{\"delta\":{\"content\":\"Rosette Server!\"}}]}\n\n" +
                                "data: [DONE]\n\n"
                        )
                    } else {
                        Triple(
                            200,
                            "application/json",
                            """{"choices":[{"message":{"role":"assistant","content":"Sync Rosette Server reply"}}]}"""
                        )
                    }
                }
                "/v1/runs" -> Triple(
                    200,
                    "application/json",
                    """
                    {
                      "run_id": "run_123",
                      "winning_squad": "squad_alpha",
                      "text": "Squad run completed cleanly"
                    }
                    """.trimIndent()
                )
                "/v1/models" -> Triple(
                    200,
                    "application/json",
                    """
                    {
                      "object": "list",
                      "data": [{"id": "rosette-squad-default", "display_name": "Default Squad"}]
                    }
                    """.trimIndent()
                )
                else -> Triple(404, "application/json", """{"error":"Not found"}""")
            }

            val out = respBody.toByteArray(StandardCharsets.UTF_8)
            exchange.responseHeaders.add("Content-Type", contentType)
            exchange.sendResponseHeaders(status, out.size.toLong())
            exchange.responseBody.use { it.write(out) }
        }
        server.start()
        baseUrl = "http://127.0.0.1:${server.address.port}"
    }

    @After
    fun tearDown() {
        server.stop(0)
    }

    @Test
    fun providerConfigUsesSedniumRosetteInsteadOfBabelStreet() {
        val info = PROVIDER_CONFIG[ModelProvider.ROSETTE]!!
        assertEquals(SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL, info.defaultUrl)
        assertFalse(info.defaultUrl.contains("api.rosette.com"))
        assertFalse(info.apiLink.contains("developer.rosette.com"))
    }

    @Test
    fun vercelGatewayChatHeadersAndRockyStateRoundTrip() = runBlocking {
        val client = RosetteGatewayClient()
        val config = RosetteGatewayConfig(
            flavor = RosetteEndpointFlavor.VERCEL_GATEWAY,
            baseUrl = baseUrl,
            apiKey = "oauth_bearer_123",
            scopedKey = "rsk_scoped_456",
            keysHeader = """[{"provider":"openai","key":"sk-test","name":"Primary","model":"gpt-4o"}]""",
            waterfallHeader = """["openai","anthropic"]"""
        )

        val firstReply = client.chat(
            config = config,
            model = "gpt-4o",
            messages = listOf(RosetteChatMessage("user", "Hello gateway"))
        )

        assertEquals("Hello from Vercel Rosette!", firstReply.content)
        assertNotNull(firstReply.rockyState.telemetry)
        assertNotNull(firstReply.rockyState.logs)
        assertNotNull(firstReply.rockyState.rotation)
        assertNotNull(firstReply.rockyState.breaker)
        assertNotNull(firstReply.rockyState.rpm)
        assertNotNull(firstReply.rockyState.cache)
        assertNotNull(firstReply.rockyState.cacheIndex)
        assertNotNull(firstReply.rockyState.context)

        val req1 = recordedRequests[0]
        assertEquals("POST", req1.method)
        assertEquals("/api/chat", req1.path)
        assertEquals("Bearer oauth_bearer_123", req1.headers["authorization"])
        assertEquals("rsk_scoped_456", req1.headers["x-rocky-scoped-key"])
        assertTrue(req1.headers.containsKey("x-rocky-keys"))
        assertTrue(req1.headers.containsKey("x-rocky-waterfall"))

        // Second request preserves _rocky_* stateless state in body.config
        client.chat(
            config = config.copy(rockyState = firstReply.rockyState),
            model = "gpt-4o",
            messages = listOf(RosetteChatMessage("user", "Follow up"))
        )
        val req2Json = json.parseToJsonElement(recordedRequests[1].body).jsonObject
        val cfgObj = req2Json["config"]!!.jsonObject
        assertEquals("1", cfgObj["rotationIndexes"]!!.jsonObject["openai"]!!.jsonPrimitive.content)
        assertEquals("0", cfgObj["breakerState"]!!.jsonObject["openai"]!!.jsonPrimitive.content)
        assertTrue(cfgObj.containsKey("rpmState"))
        assertTrue(cfgObj.containsKey("cacheIndex"))
    }

    @Test
    fun vercelGatewayOrchestrateAndModels() = runBlocking {
        val client = RosetteGatewayClient()
        val config = RosetteGatewayConfig(
            flavor = RosetteEndpointFlavor.VERCEL_GATEWAY,
            baseUrl = baseUrl,
            apiKey = "bearer_tok",
            scopedKey = "rsk_orch"
        )

        val orch = client.orchestrate(config, prompt = "build a widget", models = listOf("anthropic"))
        assertEquals("/api/orchestrate", recordedRequests[0].path)
        assertEquals("PrimaryClaude", orch.leader)
        assertEquals(listOf("FastGroq"), orch.collaborators)
        assertEquals("Final orchestrated output", orch.finalCode)
        assertNotNull(orch.rockyState.breaker)
        assertNotNull(orch.rockyState.rpm)

        val models = client.listModels(config)
        assertEquals("/api/models", recordedRequests[1].path)
        assertEquals("GET", recordedRequests[1].method)
        assertEquals(1, models.size)
        assertEquals("primary-gpt4o", models[0].id)
        assertTrue(models[0].label.contains("Primary GPT-4o"))
    }

    @Test
    fun rosetteServerChatStreamRunsAndModels() = runBlocking {
        val client = RosetteGatewayClient()
        val config = RosetteGatewayConfig(
            flavor = RosetteEndpointFlavor.ROSETTE_SERVER,
            baseUrl = baseUrl,
            apiKey = "srv_secret_key"
        )

        val chunks = mutableListOf<String>()
        val streamReply = client.streamChat(
            config = config,
            model = "rosette-squad-default",
            messages = listOf(RosetteChatMessage("user", "stream please"))
        ) { delta, _ ->
            chunks.add(delta)
        }
        assertEquals("Hello Rosette Server!", streamReply.content)
        assertEquals(listOf("Hello ", "Rosette Server!"), chunks)
        val reqChat = recordedRequests[0]
        assertEquals("/v1/chat/completions", reqChat.path)
        assertEquals("Bearer srv_secret_key", reqChat.headers["authorization"])
        assertEquals("srv_secret_key", reqChat.headers["x-api-key"])

        val runRes = client.orchestrate(config, prompt = "execute squad")
        assertEquals("/v1/runs", recordedRequests[1].path)
        assertEquals("squad_alpha", runRes.leader)
        assertEquals("Squad run completed cleanly", runRes.finalCode)

        val models = client.listModels(config)
        assertEquals("/v1/models", recordedRequests[2].path)
        assertEquals("rosette-squad-default", models[0].id)
        assertEquals("Default Squad", models[0].label)
    }
}
