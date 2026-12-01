package oorty.sednium.app.remote

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import kotlin.concurrent.thread
import kotlin.random.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidRemoteLoopbackProxyTest {

    private data class RawHttpReply(
        val statusCode: Int,
        val headers: Map<String, String>,
        val body: String
    )

    private fun sendRawHttp(
        port: Int,
        requestLine: String,
        headers: Map<String, String>,
        body: ByteArray = ByteArray(0)
    ): RawHttpReply {
        Socket("127.0.0.1", port).use { socket ->
            socket.soTimeout = 5_000
            val out = socket.getOutputStream()
            val req = buildString {
                append(requestLine).append("\r\n")
                headers.forEach { (k, v) -> append(k).append(": ").append(v).append("\r\n") }
                if (body.isNotEmpty()) {
                    append("Content-Length: ").append(body.size).append("\r\n")
                }
                append("Connection: close\r\n\r\n")
            }
            out.write(req.toByteArray(StandardCharsets.ISO_8859_1))
            if (body.isNotEmpty()) out.write(body)
            out.flush()

            val raw = socket.getInputStream().readBytes().toString(StandardCharsets.ISO_8859_1)
            val splitIdx = raw.indexOf("\r\n\r\n")
            val head = if (splitIdx >= 0) raw.substring(0, splitIdx) else raw
            val respBody = if (splitIdx >= 0) raw.substring(splitIdx + 4) else ""
            val lines = head.split("\r\n")
            val statusCode = lines.first().split(' ').getOrNull(1)?.toInt() ?: -1
            val respHeaders = linkedMapOf<String, String>()
            for (i in 1 until lines.size) {
                val colon = lines[i].indexOf(':')
                if (colon > 0) {
                    respHeaders[lines[i].substring(0, colon).trim().lowercase()] =
                        lines[i].substring(colon + 1).trim()
                }
            }
            return RawHttpReply(statusCode, respHeaders, respBody)
        }
    }

    private fun createEchoProxy(): AndroidRemoteLoopbackProxy {
        return AndroidRemoteLoopbackProxy(
            upstream = RemoteUpstreamTarget.InProcessHandler { req ->
                UpstreamHttpResponse(
                    statusCode = 200,
                    headers = mapOf("Content-Type" to "text/plain; charset=utf-8"),
                    body = "${req.method} ${req.pathAndQuery}".toByteArray(StandardCharsets.UTF_8)
                )
            }
        )
    }

    @Test
    fun initialNonceIssuesHttpOnlySameSiteStrictCookieAndRejectsReplay() {
        createEchoProxy().use { proxy ->
            val port = proxy.start()
            assertTrue(port in 1..65535)

            // 1. Initial GET with single-use nonce succeeds and strips nonce before forwarding
            val initial = sendRawHttp(
                port = port,
                requestLine = "GET /?nonce=${proxy.initialNonce}&surface=mobile-remote HTTP/1.1",
                headers = mapOf("Host" to "127.0.0.1:$port")
            )
            assertEquals(200, initial.statusCode)
            assertEquals("GET /?surface=mobile-remote", initial.body)

            val setCookie = initial.headers["set-cookie"]
            assertNotNull(setCookie)
            assertTrue(setCookie!!.startsWith("oorty_remote_session="))
            assertTrue(setCookie.contains("HttpOnly"))
            assertTrue(setCookie.contains("SameSite=Strict"))

            val cookiePair = setCookie.substringBefore(';')

            // 2. Replay of initialNonce is rejected even without or with cookie
            val replayNoCookie = sendRawHttp(
                port = port,
                requestLine = "GET /?nonce=${proxy.initialNonce}&surface=mobile-remote HTTP/1.1",
                headers = mapOf("Host" to "127.0.0.1:$port")
            )
            assertEquals(401, replayNoCookie.statusCode)

            val replayWithCookie = sendRawHttp(
                port = port,
                requestLine = "GET /?nonce=${proxy.initialNonce}&surface=mobile-remote HTTP/1.1",
                headers = mapOf(
                    "Host" to "127.0.0.1:$port",
                    "Origin" to "http://127.0.0.1:$port",
                    "Cookie" to cookiePair
                )
            )
            assertEquals(401, replayWithCookie.statusCode)

            // 3. Subsequent request with valid cookie, Host, and Origin succeeds
            val authed = sendRawHttp(
                port = port,
                requestLine = "GET /api/health HTTP/1.1",
                headers = mapOf(
                    "Host" to "127.0.0.1:$port",
                    "Origin" to "http://127.0.0.1:$port",
                    "Cookie" to cookiePair
                )
            )
            assertEquals(200, authed.statusCode)
            assertEquals("GET /api/health", authed.body)
        }
    }

    @Test
    fun rejectsMissingForgedCookiesAndInvalidHostOrOrigin() {
        createEchoProxy().use { proxy ->
            val port = proxy.start()

            // Consume initial nonce
            val initial = sendRawHttp(
                port = port,
                requestLine = "GET /?nonce=${proxy.initialNonce} HTTP/1.1",
                headers = mapOf("Host" to "127.0.0.1:$port")
            )
            assertEquals(200, initial.statusCode)
            val validCookie = initial.headers["set-cookie"]!!.substringBefore(';')

            // Missing cookie -> 401
            val missingCookie = sendRawHttp(
                port = port,
                requestLine = "GET /api/tasks HTTP/1.1",
                headers = mapOf("Host" to "127.0.0.1:$port")
            )
            assertEquals(401, missingCookie.statusCode)

            // Forged cookie -> 401
            val forgedCookie = sendRawHttp(
                port = port,
                requestLine = "GET /api/tasks HTTP/1.1",
                headers = mapOf(
                    "Host" to "127.0.0.1:$port",
                    "Origin" to "http://127.0.0.1:$port",
                    "Cookie" to "oorty_remote_session=forged-token-123"
                )
            )
            assertEquals(401, forgedCookie.statusCode)

            // Bad Host -> 403
            val badHost = sendRawHttp(
                port = port,
                requestLine = "GET /api/tasks HTTP/1.1",
                headers = mapOf(
                    "Host" to "evil.attacker.com:$port",
                    "Origin" to "http://127.0.0.1:$port",
                    "Cookie" to validCookie
                )
            )
            assertEquals(403, badHost.statusCode)

            // Bad Origin -> 403
            val badOrigin = sendRawHttp(
                port = port,
                requestLine = "GET /api/tasks HTTP/1.1",
                headers = mapOf(
                    "Host" to "127.0.0.1:$port",
                    "Origin" to "https://evil.attacker.com",
                    "Cookie" to validCookie
                )
            )
            assertEquals(403, badOrigin.statusCode)

            // Valid localhost Host + http://localhost:<port> Origin -> 200
            val localhostOk = sendRawHttp(
                port = port,
                requestLine = "GET /api/tasks HTTP/1.1",
                headers = mapOf(
                    "Host" to "localhost:$port",
                    "Origin" to "http://localhost:$port",
                    "Cookie" to validCookie
                )
            )
            assertEquals(200, localhostOk.statusCode)
        }
    }

    @Test
    fun webSocketUpgradeEnforcesCookieHostAndOrigin() {
        createEchoProxy().use { proxy ->
            val port = proxy.start()
            val initial = sendRawHttp(
                port = port,
                requestLine = "GET /?nonce=${proxy.initialNonce} HTTP/1.1",
                headers = mapOf("Host" to "127.0.0.1:$port")
            )
            val validCookie = initial.headers["set-cookie"]!!.substringBefore(';')

            // Missing cookie on WS upgrade -> 401
            val wsNoCookie = sendRawHttp(
                port = port,
                requestLine = "GET /ws HTTP/1.1",
                headers = mapOf(
                    "Host" to "127.0.0.1:$port",
                    "Origin" to "http://127.0.0.1:$port",
                    "Upgrade" to "websocket",
                    "Connection" to "Upgrade",
                    "Sec-WebSocket-Key" to "dGhlIHNhbXBsZSBub25jZQ==",
                    "Sec-WebSocket-Version" to "13"
                )
            )
            assertEquals(401, wsNoCookie.statusCode)

            // Bad Origin on WS upgrade -> 403
            val wsBadOrigin = sendRawHttp(
                port = port,
                requestLine = "GET /ws HTTP/1.1",
                headers = mapOf(
                    "Host" to "127.0.0.1:$port",
                    "Origin" to "http://evil.example",
                    "Cookie" to validCookie,
                    "Upgrade" to "websocket",
                    "Connection" to "Upgrade",
                    "Sec-WebSocket-Key" to "dGhlIHNhbXBsZSBub25jZQ==",
                    "Sec-WebSocket-Version" to "13"
                )
            )
            assertEquals(403, wsBadOrigin.statusCode)

            // Valid WS upgrade -> 101 Switching Protocols + Sec-WebSocket-Accept + echo frame
            Socket("127.0.0.1", port).use { socket ->
                socket.soTimeout = 5_000
                val out = socket.getOutputStream()
                val req = buildString {
                    append("GET /ws HTTP/1.1\r\n")
                    append("Host: 127.0.0.1:$port\r\n")
                    append("Origin: http://127.0.0.1:$port\r\n")
                    append("Cookie: $validCookie\r\n")
                    append("Upgrade: websocket\r\n")
                    append("Connection: Upgrade\r\n")
                    append("Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n")
                    append("Sec-WebSocket-Version: 13\r\n\r\n")
                }
                out.write(req.toByteArray(StandardCharsets.ISO_8859_1))
                out.flush()

                val input = BufferedInputStream(socket.getInputStream())
                val headerBuf = ByteArrayOutputStream()
                var state = 0
                while (state != 4) {
                    val b = input.read()
                    assertTrue(b != -1)
                    headerBuf.write(b)
                    state = when {
                        state == 0 && b == '\r'.code -> 1
                        state == 1 && b == '\n'.code -> 2
                        state == 2 && b == '\r'.code -> 3
                        state == 3 && b == '\n'.code -> 4
                        b == '\r'.code -> 1
                        else -> 0
                    }
                }
                val handshakeResp = headerBuf.toString(StandardCharsets.ISO_8859_1)
                assertTrue(handshakeResp.startsWith("HTTP/1.1 101"))
                assertTrue(handshakeResp.contains("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="))

                // Send masked text frame "ping"
                val payload = "ping".toByteArray(StandardCharsets.UTF_8)
                val mask = byteArrayOf(0x11, 0x22, 0x33, 0x44)
                out.write(0x81)
                out.write(0x80 or payload.size)
                out.write(mask)
                for (i in payload.indices) {
                    out.write(payload[i].toInt() xor mask[i % 4].toInt())
                }
                out.flush()

                val b0 = input.read()
                val b1 = input.read()
                assertEquals(0x81, b0)
                assertEquals(payload.size, b1 and 0x7F)
                val echoed = ByteArray(payload.size)
                for (i in echoed.indices) echoed[i] = input.read().toByte()
                assertEquals("ping", String(echoed, StandardCharsets.UTF_8))
            }
        }
    }

    @Test
    fun isAllowedLoopbackUriStrictlyPinsToLoopbackAndBoundPort() {
        val port = 43210
        assertTrue(isAllowedLoopbackUri("http://127.0.0.1:$port/?nonce=abc&surface=mobile-remote", port))
        assertTrue(isAllowedLoopbackUri("http://127.0.0.1:$port/api/remote/files/upload", port))

        assertFalse(isAllowedLoopbackUri("https://127.0.0.1:$port/", port))
        assertFalse(isAllowedLoopbackUri("http://127.0.0.1:${port + 1}/", port))
        assertFalse(isAllowedLoopbackUri("http://localhost:$port/", port))
        assertFalse(isAllowedLoopbackUri("http://evil.com/", port))
        assertFalse(isAllowedLoopbackUri("https://evil.com:443/phish", port))
        assertFalse(isAllowedLoopbackUri("file:///etc/passwd", port))
        assertFalse(isAllowedLoopbackUri("content://com.android.externalstorage/file", port))
        assertFalse(isAllowedLoopbackUri("javascript:alert(1)", port))
        assertFalse(isAllowedLoopbackUri("data:text/html,<script>alert(1)</script>", port))
        assertFalse(isAllowedLoopbackUri("http://user@127.0.0.1:$port/", port))
        assertFalse(isAllowedLoopbackUri("", port))
        assertFalse(isAllowedLoopbackUri("http://127.0.0.1:$port/", 0))
    }

    @Test
    fun tunnelFrameChunksStayUnder256KbAndReassembleOutOfOrder() {
        val payload = ByteArray(600 * 1024 + 123).also { Random(42).nextBytes(it) }
        val expectedSha256 = TunnelFrameCodec.sha256Hex(payload)
        val meta = TunnelFrameMeta(
            method = "POST",
            path = "/api/remote/files/upload",
            headers = mapOf("Content-Type" to "application/octet-stream")
        )
        val frames = TunnelFrameCodec.chunk(
            streamId = "stream-large-1",
            kind = TunnelFrameKind.HTTP_REQUEST,
            payload = payload,
            meta = meta
        )
        assertTrue(frames.size >= 4)
        frames.forEach { frame ->
            val encoded = TunnelFrameCodec.encode(frame)
            val encodedBytes = encoded.toByteArray(StandardCharsets.UTF_8).size
            assertTrue("Encoded TunnelFrame $encodedBytes exceeded 256 KB", encodedBytes <= MAX_TUNNEL_FRAME_BYTES)

            // Verify unified oorty.tunnel-frame v1 wire JSON fields
            val obj = Json.parseToJsonElement(encoded).jsonObject
            assertEquals("oorty.tunnel-frame", obj["protocol"]?.jsonPrimitive?.content)
            assertEquals(1, obj["version"]?.jsonPrimitive?.int)
            assertEquals("tunnel-chunk", obj["type"]?.jsonPrimitive?.content)
            assertEquals("http-request", obj["kind"]?.jsonPrimitive?.content)
            assertEquals(payload.size, obj["totalBytes"]?.jsonPrimitive?.int)
            assertEquals(frame.byteLength, obj["byteLength"]?.jsonPrimitive?.int)
            assertEquals(expectedSha256, obj["sha256"]?.jsonPrimitive?.content)
            assertEquals("base64url", obj["encoding"]?.jsonPrimitive?.content)
            val wirePayload = obj["payload"]?.jsonPrimitive?.content.orEmpty()
            assertFalse("base64url payload must not contain padding", wirePayload.contains('='))
        }

        val reassembler = TunnelFrameReassembler()
        val shuffled = frames.shuffled(SecureRandom())
        var result: ReassembledTunnelMessage? = null
        shuffled.forEachIndexed { idx, frame ->
            val decoded = TunnelFrameCodec.decode(TunnelFrameCodec.encode(frame))
            val step = reassembler.push(decoded)
            assertEquals("oorty.tunnel-frame", step.ack.protocol)
            assertEquals(1, step.ack.version)
            assertEquals("tunnel-ack", step.ack.type)
            assertEquals(frame.chunkIndex, step.ack.ackedIndex)
            assertEquals(frame.byteLength, step.ack.ackedBytes)
            assertEquals(DEFAULT_TUNNEL_WINDOW_FRAMES, step.ack.windowFrames)
            assertEquals(DEFAULT_TUNNEL_WINDOW_BYTES, step.ack.windowBytes)

            val ackWire = TunnelFrameCodec.encodeAck(step.ack)
            val decodedAck = TunnelFrameCodec.decodeAck(ackWire)
            assertEquals(step.ack, decodedAck)

            if (idx < shuffled.lastIndex) {
                assertFalse(step.complete)
                assertEquals(null, step.message)
            } else {
                assertTrue(step.complete)
                result = step.message
            }
        }
        assertNotNull(result)
        assertEquals("stream-large-1", result!!.streamId)
        assertEquals(TunnelFrameKind.HTTP_REQUEST, result!!.kind)
        assertEquals("POST", result!!.meta?.method)
        assertEquals(expectedSha256, result!!.sha256)
        assertArrayEquals(payload, result!!.payload)
    }

    @Test
    fun tunnelFrameReassemblerRejectsSha256MismatchAndTamperedChunks() {
        val payload = ByteArray(300 * 1024).also { Random(7).nextBytes(it) }
        val frames = TunnelFrameCodec.chunk(
            streamId = "stream-corrupt-1",
            kind = TunnelFrameKind.HTTP_RESPONSE,
            payload = payload
        )
        assertTrue(frames.size >= 2)

        // Corrupt the first chunk's payload while keeping byteLength identical -> sha256 mismatch on final chunk
        val corruptedBytes = java.util.Base64.getUrlDecoder().decode(frames[0].payload)
        corruptedBytes[0] = (corruptedBytes[0].toInt() xor 0xFF).toByte()
        val corruptedFirst = frames[0].copy(
            payload = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(corruptedBytes)
        )
        val reassembler = TunnelFrameReassembler()
        reassembler.push(corruptedFirst)
        assertThrows(IllegalArgumentException::class.java) {
            for (i in 1 until frames.size) {
                reassembler.push(frames[i])
            }
        }

        // ByteLength mismatch -> rejected immediately
        val badLength = frames[0].copy(byteLength = frames[0].byteLength + 1)
        assertThrows(IllegalArgumentException::class.java) {
            TunnelFrameReassembler().push(badLength)
        }
    }

    @Test
    fun directHttpForwardsConfiguredBearerTokenOnHttpAndWebSocketUpgrade() {
        val expectedToken = "desktop-gateway-secret-token"
        var capturedHttpRequestLine = ""
        val capturedHttpHeaders = linkedMapOf<String, String>()
        var capturedWsRequestLine = ""
        val capturedWsHeaders = linkedMapOf<String, String>()

        ServerSocket(0, 10, java.net.InetAddress.getByName("127.0.0.1")).use { upstreamServer ->
            val upstreamPort = upstreamServer.localPort
            val serverThread = thread(isDaemon = true) {
                repeat(2) {
                    val client = runCatching { upstreamServer.accept() }.getOrNull() ?: return@thread
                    client.soTimeout = 5_000
                    val input = BufferedInputStream(client.getInputStream())
                    val output = client.getOutputStream()
                    val headBuf = ByteArrayOutputStream()
                    var state = 0
                    while (state != 4) {
                        val b = input.read()
                        if (b == -1) break
                        headBuf.write(b)
                        state = when {
                            state == 0 && b == '\r'.code -> 1
                            state == 1 && b == '\n'.code -> 2
                            state == 2 && b == '\r'.code -> 3
                            state == 3 && b == '\n'.code -> 4
                            b == '\r'.code -> 1
                            else -> 0
                        }
                    }
                    val lines = headBuf.toString(StandardCharsets.ISO_8859_1.name()).split("\r\n").filter { it.isNotEmpty() }
                    val requestLine = lines.firstOrNull().orEmpty()
                    val reqHeaders = linkedMapOf<String, String>()
                    for (i in 1 until lines.size) {
                        val idx = lines[i].indexOf(':')
                        if (idx > 0) {
                            reqHeaders[lines[i].substring(0, idx).trim().lowercase()] = lines[i].substring(idx + 1).trim()
                        }
                    }
                    if (reqHeaders["upgrade"]?.equals("websocket", ignoreCase = true) == true) {
                        capturedWsRequestLine = requestLine
                        capturedWsHeaders.putAll(reqHeaders)
                        val accept = LoopbackSecurity.computeWebSocketAccept(reqHeaders["sec-websocket-key"].orEmpty())
                        val hs = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n"
                        output.write(hs.toByteArray(StandardCharsets.US_ASCII))
                        output.flush()
                        // Read one masked WS frame and echo text back
                        val b0 = input.read()
                        val b1 = input.read()
                        if (b0 != -1 && b1 != -1) {
                            val len = b1 and 0x7F
                            val mask = ByteArray(4).also { m -> for (i in 0 until 4) m[i] = input.read().toByte() }
                            val payload = ByteArray(len) { idx -> (input.read() xor mask[idx % 4].toInt()).toByte() }
                            output.write(0x81)
                            output.write(payload.size)
                            output.write(payload)
                            output.flush()
                        }
                        runCatching { client.close() }
                    } else {
                        capturedHttpRequestLine = requestLine
                        capturedHttpHeaders.putAll(reqHeaders)
                        val body = "authed-ok".toByteArray(StandardCharsets.UTF_8)
                        val resp = "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
                        output.write(resp.toByteArray(StandardCharsets.ISO_8859_1))
                        output.write(body)
                        output.flush()
                        runCatching { client.close() }
                    }
                }
            }

            AndroidRemoteLoopbackProxy(
                upstream = RemoteUpstreamTarget.DirectHttp(baseUrl = "http://127.0.0.1:$upstreamPort"),
                bearerToken = expectedToken
            ).use { proxy ->
                val port = proxy.start()
                val initial = sendRawHttp(
                    port = port,
                    requestLine = "GET /?nonce=${proxy.initialNonce} HTTP/1.1",
                    headers = mapOf("Host" to "127.0.0.1:$port")
                )
                assertEquals(200, initial.statusCode)
                assertEquals("authed-ok", initial.body)
                assertTrue(capturedHttpRequestLine.contains("token=$expectedToken"))
                assertEquals("Bearer $expectedToken", capturedHttpHeaders["authorization"])

                val validCookie = initial.headers["set-cookie"]!!.substringBefore(';')

                // Upgrade /ws through loopback proxy and verify bearerToken forwarded via ?token= and Authorization
                Socket("127.0.0.1", port).use { wsClient ->
                    wsClient.soTimeout = 5_000
                    val out = wsClient.getOutputStream()
                    val req = buildString {
                        append("GET /ws HTTP/1.1\r\n")
                        append("Host: 127.0.0.1:$port\r\n")
                        append("Origin: http://127.0.0.1:$port\r\n")
                        append("Cookie: $validCookie\r\n")
                        append("Upgrade: websocket\r\n")
                        append("Connection: Upgrade\r\n")
                        append("Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n")
                        append("Sec-WebSocket-Version: 13\r\n\r\n")
                    }
                    out.write(req.toByteArray(StandardCharsets.ISO_8859_1))
                    out.flush()

                    val input = BufferedInputStream(wsClient.getInputStream())
                    val head = ByteArrayOutputStream()
                    var state = 0
                    while (state != 4) {
                        val b = input.read()
                        assertTrue(b != -1)
                        head.write(b)
                        state = when {
                            state == 0 && b == '\r'.code -> 1
                            state == 1 && b == '\n'.code -> 2
                            state == 2 && b == '\r'.code -> 3
                            state == 3 && b == '\n'.code -> 4
                            b == '\r'.code -> 1
                            else -> 0
                        }
                    }
                    assertTrue(head.toString(StandardCharsets.ISO_8859_1.name()).startsWith("HTTP/1.1 101"))

                    val msg = "hi".toByteArray(StandardCharsets.UTF_8)
                    val mask = byteArrayOf(0x01, 0x02, 0x03, 0x04)
                    out.write(0x81)
                    out.write(0x80 or msg.size)
                    out.write(mask)
                    for (i in msg.indices) out.write(msg[i].toInt() xor mask[i % 4].toInt())
                    out.flush()

                    assertEquals(0x81, input.read())
                    val len = input.read() and 0x7F
                    val echoed = ByteArray(len) { input.read().toByte() }
                    assertEquals("hi", String(echoed, StandardCharsets.UTF_8))
                }

                assertTrue(capturedWsRequestLine.startsWith("GET /ws?token=$expectedToken "))
                assertEquals("Bearer $expectedToken", capturedWsHeaders["authorization"])
            }
            serverThread.join(2_000)
        }
    }
}
