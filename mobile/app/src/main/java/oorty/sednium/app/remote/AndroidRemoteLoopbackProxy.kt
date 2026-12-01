package oorty.sednium.app.remote

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import oorty.sednium.app.sync.OortyRelayPairingInfo

const val OORTY_TUNNEL_FRAME_PROTOCOL: String = "oorty.tunnel-frame"
const val OORTY_TUNNEL_FRAME_VERSION: Int = 1
const val MAX_TUNNEL_FRAME_BYTES: Int = 256 * 1024
const val DEFAULT_TUNNEL_CHUNK_RAW_BYTES: Int = 180 * 1024
const val DEFAULT_TUNNEL_WINDOW_FRAMES: Int = 32
const val DEFAULT_TUNNEL_WINDOW_BYTES: Int = 384 * 1024

private val SHA256_HEX_REGEX = Regex("^[0-9a-f]{64}$")

@Serializable
enum class TunnelFrameKind {
    @SerialName("http-request")
    HTTP_REQUEST,
    @SerialName("http-response")
    HTTP_RESPONSE,
    @SerialName("ws-open")
    WS_OPEN,
    @SerialName("ws-frame")
    WS_FRAME,
    @SerialName("ws-close")
    WS_CLOSE,
    @SerialName("raw")
    RAW
}

@Serializable
data class TunnelFrameMeta(
    val method: String? = null,
    val path: String? = null,
    val statusCode: Int? = null,
    val headers: Map<String, String> = emptyMap(),
    val isBinary: Boolean? = null,
    val wsOpcode: Int? = null
)

@Serializable
data class TunnelFrame(
    val protocol: String = OORTY_TUNNEL_FRAME_PROTOCOL,
    val version: Int = OORTY_TUNNEL_FRAME_VERSION,
    val type: String = "tunnel-chunk",
    val streamId: String,
    val kind: TunnelFrameKind = TunnelFrameKind.RAW,
    val chunkIndex: Int,
    val chunkCount: Int,
    val totalBytes: Int,
    val byteLength: Int,
    val sha256: String,
    val encoding: String = "base64url",
    val payload: String,
    val meta: TunnelFrameMeta? = null
)

@Serializable
data class TunnelAckFrame(
    val protocol: String = OORTY_TUNNEL_FRAME_PROTOCOL,
    val version: Int = OORTY_TUNNEL_FRAME_VERSION,
    val type: String = "tunnel-ack",
    val streamId: String,
    val ackedIndex: Int,
    val ackedBytes: Int,
    val windowFrames: Int = DEFAULT_TUNNEL_WINDOW_FRAMES,
    val windowBytes: Int = DEFAULT_TUNNEL_WINDOW_BYTES
)

data class ReassembledTunnelMessage(
    val streamId: String,
    val kind: TunnelFrameKind,
    val meta: TunnelFrameMeta?,
    val payload: ByteArray,
    val sha256: String = TunnelFrameCodec.sha256Hex(payload)
) {
    override fun equals(other: Any?): Boolean =
        other is ReassembledTunnelMessage &&
            streamId == other.streamId &&
            kind == other.kind &&
            meta == other.meta &&
            sha256 == other.sha256 &&
            payload.contentEquals(other.payload)

    override fun hashCode(): Int {
        var result = streamId.hashCode()
        result = 31 * result + kind.hashCode()
        result = 31 * result + (meta?.hashCode() ?: 0)
        result = 31 * result + sha256.hashCode()
        result = 31 * result + payload.contentHashCode()
        return result
    }
}

data class TunnelReassemblyStep(
    val complete: Boolean,
    val ack: TunnelAckFrame,
    val message: ReassembledTunnelMessage? = null
)

object TunnelFrameCodec {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }

    fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun chunk(
        streamId: String,
        kind: TunnelFrameKind,
        payload: ByteArray,
        meta: TunnelFrameMeta? = null,
        maxChunkRawBytes: Int = DEFAULT_TUNNEL_CHUNK_RAW_BYTES
    ): List<TunnelFrame> {
        require(streamId.isNotBlank()) { "streamId must not be blank" }
        require(maxChunkRawBytes in 1..MAX_TUNNEL_FRAME_BYTES) {
            "maxChunkRawBytes must be in 1..$MAX_TUNNEL_FRAME_BYTES"
        }
        val digest = sha256Hex(payload)
        val totalBytes = payload.size
        val encoder = Base64.getUrlEncoder().withoutPadding()
        if (payload.isEmpty()) {
            return listOf(
                TunnelFrame(
                    protocol = OORTY_TUNNEL_FRAME_PROTOCOL,
                    version = OORTY_TUNNEL_FRAME_VERSION,
                    type = "tunnel-chunk",
                    streamId = streamId,
                    kind = kind,
                    chunkIndex = 0,
                    chunkCount = 1,
                    totalBytes = 0,
                    byteLength = 0,
                    sha256 = digest,
                    encoding = "base64url",
                    payload = "",
                    meta = meta
                )
            )
        }
        val chunkCount = (payload.size + maxChunkRawBytes - 1) / maxChunkRawBytes
        return List(chunkCount) { index ->
            val start = index * maxChunkRawBytes
            val end = minOf(start + maxChunkRawBytes, payload.size)
            val slice = payload.copyOfRange(start, end)
            TunnelFrame(
                protocol = OORTY_TUNNEL_FRAME_PROTOCOL,
                version = OORTY_TUNNEL_FRAME_VERSION,
                type = "tunnel-chunk",
                streamId = streamId,
                kind = kind,
                chunkIndex = index,
                chunkCount = chunkCount,
                totalBytes = totalBytes,
                byteLength = slice.size,
                sha256 = digest,
                encoding = "base64url",
                payload = encoder.encodeToString(slice),
                meta = if (index == 0) meta else null
            )
        }
    }

    fun encode(frame: TunnelFrame): String = json.encodeToString(frame)

    fun decode(raw: String): TunnelFrame {
        val frame = json.decodeFromString<TunnelFrame>(raw)
        require(frame.protocol == OORTY_TUNNEL_FRAME_PROTOCOL) {
            "Unexpected tunnel protocol: ${frame.protocol}"
        }
        require(frame.version == OORTY_TUNNEL_FRAME_VERSION) {
            "Unsupported tunnel version: ${frame.version}"
        }
        require(frame.type == "tunnel-chunk") {
            "Unexpected tunnel frame type: ${frame.type}"
        }
        return frame
    }

    fun encodeAck(ack: TunnelAckFrame): String = json.encodeToString(ack)

    fun decodeAck(raw: String): TunnelAckFrame {
        val ack = json.decodeFromString<TunnelAckFrame>(raw)
        require(ack.protocol == OORTY_TUNNEL_FRAME_PROTOCOL) {
            "Unexpected tunnel protocol: ${ack.protocol}"
        }
        require(ack.version == OORTY_TUNNEL_FRAME_VERSION) {
            "Unsupported tunnel version: ${ack.version}"
        }
        require(ack.type == "tunnel-ack") {
            "Unexpected tunnel ack type: ${ack.type}"
        }
        return ack
    }

    fun peekType(raw: String): String? = runCatching {
        val obj = json.parseToJsonElement(raw).jsonObject
        val protocol = obj["protocol"]?.jsonPrimitive?.content
        val version = obj["version"]?.jsonPrimitive?.content?.toIntOrNull()
        if (protocol != OORTY_TUNNEL_FRAME_PROTOCOL || version != OORTY_TUNNEL_FRAME_VERSION) {
            return null
        }
        obj["type"]?.jsonPrimitive?.content
    }.getOrNull()
}

class TunnelFrameReassembler(
    private val maxTotalBytesPerStream: Int = 64 * 1024 * 1024,
    private val windowFrames: Int = DEFAULT_TUNNEL_WINDOW_FRAMES,
    private val windowBytes: Int = DEFAULT_TUNNEL_WINDOW_BYTES
) {
    private class PendingStream(
        val kind: TunnelFrameKind,
        val chunkCount: Int,
        val expectedTotalBytes: Int,
        val sha256: String,
        var meta: TunnelFrameMeta?,
        val chunks: MutableMap<Int, ByteArray> = mutableMapOf(),
        var receivedBytes: Int = 0
    )

    private val streams = ConcurrentHashMap<String, PendingStream>()

    @Synchronized
    fun accept(frame: TunnelFrame): ReassembledTunnelMessage? = push(frame).message

    @Synchronized
    fun push(frame: TunnelFrame): TunnelReassemblyStep {
        require(frame.protocol == OORTY_TUNNEL_FRAME_PROTOCOL) {
            "Unexpected tunnel protocol: ${frame.protocol}"
        }
        require(frame.version == OORTY_TUNNEL_FRAME_VERSION) {
            "Unsupported tunnel version: ${frame.version}"
        }
        require(frame.type == "tunnel-chunk") { "Unexpected frame type: ${frame.type}" }
        require(frame.streamId.isNotBlank()) { "streamId must not be blank" }
        require(frame.chunkCount >= 1) { "chunkCount must be >= 1" }
        require(frame.chunkIndex in 0 until frame.chunkCount) {
            "chunkIndex ${frame.chunkIndex} out of bounds for ${frame.chunkCount}"
        }
        require(frame.byteLength in 0..MAX_TUNNEL_FRAME_BYTES) {
            "Tunnel chunk byteLength ${frame.byteLength} exceeds $MAX_TUNNEL_FRAME_BYTES"
        }
        require(frame.totalBytes in 0..maxTotalBytesPerStream) {
            "Tunnel stream totalBytes ${frame.totalBytes} exceeds $maxTotalBytesPerStream"
        }
        require(SHA256_HEX_REGEX.matches(frame.sha256)) {
            "Tunnel stream sha256 must be lowercase 64-char hex"
        }
        require(frame.encoding == "base64url") {
            "Unsupported tunnel chunk encoding: ${frame.encoding}"
        }
        require(!frame.payload.contains('=')) {
            "Tunnel chunk payload must be base64url without padding"
        }
        val decoded = Base64.getUrlDecoder().decode(frame.payload)
        require(decoded.size == frame.byteLength) {
            "Tunnel chunk byteLength mismatch: declared ${frame.byteLength}, decoded ${decoded.size}"
        }
        require(decoded.size <= MAX_TUNNEL_FRAME_BYTES) {
            "Tunnel chunk payload exceeds $MAX_TUNNEL_FRAME_BYTES bytes"
        }

        val pending = streams.getOrPut(frame.streamId) {
            PendingStream(
                kind = frame.kind,
                chunkCount = frame.chunkCount,
                expectedTotalBytes = frame.totalBytes,
                sha256 = frame.sha256,
                meta = frame.meta
            )
        }
        if (pending.kind != frame.kind ||
            pending.chunkCount != frame.chunkCount ||
            pending.expectedTotalBytes != frame.totalBytes ||
            pending.sha256 != frame.sha256
        ) {
            streams.remove(frame.streamId)
            throw IllegalArgumentException("Tunnel stream metadata changed mid-stream")
        }
        if (frame.meta != null && pending.meta == null) {
            pending.meta = frame.meta
        }

        val existing = pending.chunks[frame.chunkIndex]
        if (existing != null) {
            require(existing.contentEquals(decoded)) { "Conflicting duplicate tunnel chunk" }
        } else {
            val nextTotal = pending.receivedBytes + decoded.size
            if (nextTotal > pending.expectedTotalBytes) {
                streams.remove(frame.streamId)
                throw IllegalArgumentException("Tunnel stream received bytes exceeded declared totalBytes")
            }
            pending.chunks[frame.chunkIndex] = decoded
            pending.receivedBytes = nextTotal
        }

        val ack = TunnelAckFrame(
            streamId = frame.streamId,
            ackedIndex = frame.chunkIndex,
            ackedBytes = decoded.size,
            windowFrames = windowFrames,
            windowBytes = windowBytes
        )

        if (pending.chunks.size < pending.chunkCount) {
            return TunnelReassemblyStep(complete = false, ack = ack, message = null)
        }

        streams.remove(frame.streamId)
        val out = ByteArray(pending.expectedTotalBytes)
        var offset = 0
        for (i in 0 until pending.chunkCount) {
            val part = pending.chunks[i]
                ?: throw IllegalStateException("Missing tunnel chunk $i")
            if (offset + part.size > out.size) {
                throw IllegalArgumentException("Reassembled tunnel payload exceeded declared totalBytes")
            }
            part.copyInto(out, offset)
            offset += part.size
        }
        require(offset == pending.expectedTotalBytes) {
            "Reassembled tunnel payload length mismatch: expected ${pending.expectedTotalBytes}, got $offset"
        }
        val actualSha256 = TunnelFrameCodec.sha256Hex(out)
        require(actualSha256 == pending.sha256) {
            "Reassembled tunnel payload sha256 mismatch"
        }
        val message = ReassembledTunnelMessage(
            streamId = frame.streamId,
            kind = pending.kind,
            meta = pending.meta,
            payload = out,
            sha256 = actualSha256
        )
        return TunnelReassemblyStep(complete = true, ack = ack, message = message)
    }
}

data class UpstreamHttpRequest(
    val method: String,
    val pathAndQuery: String,
    val headers: Map<String, String>,
    val body: ByteArray
)

data class UpstreamHttpResponse(
    val statusCode: Int,
    val headers: Map<String, String> = mapOf("Content-Type" to "text/plain; charset=utf-8"),
    val body: ByteArray = ByteArray(0)
)

sealed class RemoteUpstreamTarget {
    /** Direct LAN, Tailscale, or quick-tunnel HTTPS/HTTP endpoint. */
    data class DirectHttp(
        val baseUrl: String,
        val authToken: String? = null
    ) : RemoteUpstreamTarget()

    /** Self-hosted sync-relay wss:// (or private ws://) room using <=256KB TunnelFrame chunking. */
    data class RelayTunnel(
        val relay: OortyRelayPairingInfo,
        val bearerToken: String? = null
    ) : RemoteUpstreamTarget()

    /** Deterministic in-process upstream handler for JVM tests. */
    data class InProcessHandler(
        val handler: (UpstreamHttpRequest) -> UpstreamHttpResponse
    ) : RemoteUpstreamTarget()
}

enum class LoopbackAuthOutcome {
    AUTHORIZED_INITIAL_NONCE,
    AUTHORIZED_SESSION,
    REJECT_HOST_OR_ORIGIN,
    REJECT_UNAUTHORIZED
}

data class LoopbackAuthDecision(
    val outcome: LoopbackAuthOutcome,
    val statusCode: Int,
    val reason: String,
    val issuedSessionToken: String? = null
)

object LoopbackSecurity {
    const val SESSION_COOKIE_NAME: String = "oorty_remote_session"
    private const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

    fun generateCryptoToken(byteCount: Int = 32, secureRandom: SecureRandom = SecureRandom()): String {
        val bytes = ByteArray(byteCount)
        secureRandom.nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    fun constantTimeEquals(left: String?, right: String?): Boolean {
        if (left == null || right == null) return false
        return MessageDigest.isEqual(
            left.toByteArray(StandardCharsets.UTF_8),
            right.toByteArray(StandardCharsets.UTF_8)
        )
    }

    fun parseCookies(cookieHeader: String?): Map<String, String> {
        if (cookieHeader.isNullOrBlank()) return emptyMap()
        val result = linkedMapOf<String, String>()
        cookieHeader.split(';').forEach { pair ->
            val idx = pair.indexOf('=')
            if (idx > 0) {
                val name = pair.substring(0, idx).trim()
                val value = pair.substring(idx + 1).trim()
                if (name.isNotEmpty()) {
                    result[name] = value
                }
            }
        }
        return result
    }

    fun parseQueryParams(rawTarget: String): Map<String, String> {
        val qIdx = rawTarget.indexOf('?')
        if (qIdx < 0 || qIdx == rawTarget.lastIndex) return emptyMap()
        val rawQuery = rawTarget.substring(qIdx + 1).substringBefore('#')
        if (rawQuery.isBlank()) return emptyMap()
        val params = linkedMapOf<String, String>()
        rawQuery.split('&').forEach { part ->
            if (part.isBlank()) return@forEach
            val eqIdx = part.indexOf('=')
            val key = decodeQueryComponent(if (eqIdx >= 0) part.substring(0, eqIdx) else part)
            val value = if (eqIdx >= 0) decodeQueryComponent(part.substring(eqIdx + 1)) else ""
            if (key.isNotEmpty()) {
                params[key] = value
            }
        }
        return params
    }

    fun targetPath(rawTarget: String): String {
        val path = rawTarget.substringBefore('?').substringBefore('#')
        return if (path.isEmpty()) "/" else path
    }

    fun stripNonceQueryParam(rawTarget: String): String {
        val qIdx = rawTarget.indexOf('?')
        if (qIdx < 0) return rawTarget
        val path = rawTarget.substring(0, qIdx).ifEmpty { "/" }
        val query = rawTarget.substring(qIdx + 1).substringBefore('#')
        val kept = query.split('&').filter { part ->
            part.isNotBlank() && decodeQueryComponent(part.substringBefore('=')) != "nonce"
        }
        return if (kept.isEmpty()) path else "$path?${kept.joinToString("&")}"
    }

    fun isAllowedHost(hostHeader: String?, boundPort: Int): Boolean {
        if (boundPort !in 1..65535 || hostHeader.isNullOrBlank()) return false
        val normalized = hostHeader.trim().lowercase()
        return normalized == "127.0.0.1:$boundPort" || normalized == "localhost:$boundPort"
    }

    fun isAllowedOrigin(originHeader: String?, boundPort: Int, hostHeader: String? = null): Boolean {
        if (originHeader == null) return true
        if (boundPort !in 1..65535 || originHeader.isBlank()) return false
        val normalizedOrigin = originHeader.trim().lowercase()
        if (normalizedOrigin == "http://127.0.0.1:$boundPort") return true
        val normalizedHost = hostHeader?.trim()?.lowercase()
        return normalizedHost == "localhost:$boundPort" && normalizedOrigin == "http://localhost:$boundPort"
    }

    fun formatSessionSetCookieHeader(token: String): String =
        "$SESSION_COOKIE_NAME=$token; HttpOnly; SameSite=Strict; Path=/"

    fun buildRelayWebSocketUrl(relay: OortyRelayPairingInfo): String {
        val base = relay.url.toHttpUrlOrNull()
            ?: run {
                val uri = URI(relay.url)
                val httpScheme = when (uri.scheme?.lowercase()) {
                    "wss" -> "https"
                    "ws" -> "http"
                    else -> throw IllegalArgumentException("Unsupported relay scheme: ${uri.scheme}")
                }
                URI(httpScheme, uri.userInfo, uri.host, uri.port, uri.path, uri.query, null)
                    .toString()
                    .toHttpUrlOrNull()
                    ?: throw IllegalArgumentException("Invalid relay URL: ${relay.url}")
            }
        val built = base.newBuilder()
            .addQueryParameter("role", "client")
            .addQueryParameter("room", relay.roomId)
            .addQueryParameter("token", relay.token)
            .build()
            .toString()
        return when {
            relay.url.startsWith("wss://", ignoreCase = true) && built.startsWith("https://") ->
                "wss://" + built.removePrefix("https://")
            relay.url.startsWith("ws://", ignoreCase = true) && built.startsWith("http://") ->
                "ws://" + built.removePrefix("http://")
            else -> built
        }
    }

    fun computeWebSocketAccept(secWebSocketKey: String): String {
        val sha1 = MessageDigest.getInstance("SHA-1")
            .digest((secWebSocketKey.trim() + WS_GUID).toByteArray(StandardCharsets.US_ASCII))
        return Base64.getEncoder().encodeToString(sha1)
    }

    fun appendTokenQueryParam(pathAndQuery: String, token: String?): String {
        val trimmed = token?.trim()?.takeIf { it.isNotEmpty() } ?: return pathAndQuery
        if (parseQueryParams(pathAndQuery).containsKey("token")) {
            return pathAndQuery
        }
        val hashIdx = pathAndQuery.indexOf('#')
        val basePart = if (hashIdx >= 0) pathAndQuery.substring(0, hashIdx) else pathAndQuery
        val fragmentPart = if (hashIdx >= 0) pathAndQuery.substring(hashIdx) else ""
        val separator = if (basePart.contains('?')) {
            if (basePart.endsWith("?") || basePart.endsWith("&")) "" else "&"
        } else {
            "?"
        }
        val encoded = URLEncoder.encode(trimmed, "UTF-8").replace("+", "%20")
        return "$basePart${separator}token=$encoded$fragmentPart"
    }

    private fun decodeQueryComponent(value: String): String =
        runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
}

/**
 * Local loopback HTTP + WebSocket security gateway bound strictly to `127.0.0.1:0`.
 *
 * Security invariants:
 * - Binds only to `127.0.0.1:0`.
 * - Single-use cryptographic `initialNonce` is atomically consumed on initial `GET /?nonce=...`
 *   and issues an `HttpOnly; SameSite=Strict` session cookie (`oorty_remote_session`).
 * - Any replay of `initialNonce` is rejected.
 * - All subsequent HTTP and `/ws` upgrade requests must carry a valid `oorty_remote_session` cookie,
 *   loopback `Host` (`127.0.0.1:<port>` or `localhost:<port>`), and matching `Origin` when present.
 */
class AndroidRemoteLoopbackProxy(
    private val upstream: RemoteUpstreamTarget,
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build(),
    private val secureRandom: SecureRandom = SecureRandom(),
    private val surface: String = "mobile-remote",
    private val bearerToken: String? = null
) : AutoCloseable {

    private val authLock = Any()
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptExecutor: ExecutorService? = null
    private var workerExecutor: ExecutorService? = null

    @Volatile
    var boundPort: Int = -1
        private set

    @Volatile
    var initialNonce: String = LoopbackSecurity.generateCryptoToken(32, secureRandom)
        private set

    @Volatile
    private var nonceConsumed: Boolean = false

    @Volatile
    private var activeSessionToken: String? = null

    // Relay tunnel runtime state (used only when upstream is RemoteUpstreamTarget.RelayTunnel)
    private val relayReassembler = TunnelFrameReassembler()
    private val pendingRelayHttp = ConcurrentHashMap<String, CompletableFuture<ReassembledTunnelMessage>>()
    private val activeRelayWs = ConcurrentHashMap<String, (ReassembledTunnelMessage) -> Unit>()
    @Volatile
    private var relaySocket: WebSocket? = null

    private fun resolvedBearerToken(): String? {
        val explicit = bearerToken?.trim()?.takeIf { it.isNotEmpty() }
        val direct = (upstream as? RemoteUpstreamTarget.DirectHttp)?.authToken?.trim()?.takeIf { it.isNotEmpty() }
        val relay = (upstream as? RemoteUpstreamTarget.RelayTunnel)?.bearerToken?.trim()?.takeIf { it.isNotEmpty() }
        return explicit ?: direct ?: relay
    }

    fun start(): Int {
        if (running.compareAndSet(false, true)) {
            initialNonce = LoopbackSecurity.generateCryptoToken(32, secureRandom)
            nonceConsumed = false
            activeSessionToken = null

            val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
            serverSocket = socket
            boundPort = socket.localPort

            if (upstream is RemoteUpstreamTarget.RelayTunnel) {
                connectRelayTunnel(upstream.relay)
            }

            val acceptPool = Executors.newSingleThreadExecutor { runnable ->
                Thread(runnable, "oorty-loopback-accept").apply { isDaemon = true }
            }
            val workerPool = Executors.newCachedThreadPool { runnable ->
                Thread(runnable, "oorty-loopback-worker").apply { isDaemon = true }
            }
            acceptExecutor = acceptPool
            workerExecutor = workerPool

            acceptPool.submit {
                while (running.get() && !socket.isClosed) {
                    try {
                        val client = socket.accept()
                        workerPool.submit { handleClientSocket(client) }
                    } catch (_: IOException) {
                        if (!running.get()) break
                    }
                }
            }
        }
        return boundPort
    }

    fun initialEntryUrl(): String {
        check(boundPort > 0) { "Loopback proxy has not been started" }
        return "http://127.0.0.1:$boundPort/?nonce=$initialNonce&surface=$surface"
    }

    fun currentSessionCookieHeader(): String? {
        val token = activeSessionToken ?: return null
        return "${LoopbackSecurity.SESSION_COOKIE_NAME}=$token"
    }

    fun evaluateHttpAuth(
        method: String,
        target: String,
        headers: Map<String, String>
    ): LoopbackAuthDecision {
        val lowerHeaders = headers.entries.associate { (k, v) -> k.lowercase() to v }
        val host = lowerHeaders["host"]
        val origin = lowerHeaders["origin"]

        if (!LoopbackSecurity.isAllowedHost(host, boundPort)) {
            return LoopbackAuthDecision(
                outcome = LoopbackAuthOutcome.REJECT_HOST_OR_ORIGIN,
                statusCode = 403,
                reason = "Invalid Host header"
            )
        }
        if (!LoopbackSecurity.isAllowedOrigin(origin, boundPort, host)) {
            return LoopbackAuthDecision(
                outcome = LoopbackAuthOutcome.REJECT_HOST_OR_ORIGIN,
                statusCode = 403,
                reason = "Invalid Origin header"
            )
        }

        val queryParams = LoopbackSecurity.parseQueryParams(target)
        val path = LoopbackSecurity.targetPath(target)
        val presentedNonce = queryParams["nonce"]

        if (presentedNonce != null) {
            synchronized(authLock) {
                if (!nonceConsumed &&
                    method.equals("GET", ignoreCase = true) &&
                    path == "/" &&
                    LoopbackSecurity.constantTimeEquals(presentedNonce, initialNonce)
                ) {
                    nonceConsumed = true
                    val token = LoopbackSecurity.generateCryptoToken(32, secureRandom)
                    activeSessionToken = token
                    return LoopbackAuthDecision(
                        outcome = LoopbackAuthOutcome.AUTHORIZED_INITIAL_NONCE,
                        statusCode = 200,
                        reason = "Initial nonce consumed",
                        issuedSessionToken = token
                    )
                }
            }
            return LoopbackAuthDecision(
                outcome = LoopbackAuthOutcome.REJECT_UNAUTHORIZED,
                statusCode = 401,
                reason = "Invalid or replayed initial nonce"
            )
        }

        val cookies = LoopbackSecurity.parseCookies(lowerHeaders["cookie"])
        val presentedToken = cookies[LoopbackSecurity.SESSION_COOKIE_NAME]
        val expectedToken = activeSessionToken
        if (expectedToken != null && LoopbackSecurity.constantTimeEquals(presentedToken, expectedToken)) {
            return LoopbackAuthDecision(
                outcome = LoopbackAuthOutcome.AUTHORIZED_SESSION,
                statusCode = 200,
                reason = "Valid session cookie"
            )
        }

        return LoopbackAuthDecision(
            outcome = LoopbackAuthOutcome.REJECT_UNAUTHORIZED,
            statusCode = 401,
            reason = "Missing or invalid session cookie"
        )
    }

    private fun handleClientSocket(socket: Socket) {
        socket.use { client ->
            client.soTimeout = 30_000
            val input = BufferedInputStream(client.getInputStream())
            val output = client.getOutputStream()

            val parsed = readHttpRequest(input) ?: return
            val decision = evaluateHttpAuth(parsed.method, parsed.target, parsed.headers)
            if (decision.outcome == LoopbackAuthOutcome.REJECT_HOST_OR_ORIGIN ||
                decision.outcome == LoopbackAuthOutcome.REJECT_UNAUTHORIZED
            ) {
                writeHttpResponse(
                    output = output,
                    statusCode = decision.statusCode,
                    headers = mapOf(
                        "Content-Type" to "application/json; charset=utf-8",
                        "Cache-Control" to "no-store",
                        "Connection" to "close"
                    ),
                    body = """{"error":"${decision.reason}"}""".toByteArray(StandardCharsets.UTF_8)
                )
                return
            }

            val lowerHeaders = parsed.headers.entries.associate { (k, v) -> k.lowercase() to v }
            val isWebSocketUpgrade =
                parsed.method.equals("GET", ignoreCase = true) &&
                    lowerHeaders["upgrade"]?.equals("websocket", ignoreCase = true) == true &&
                    !lowerHeaders["sec-websocket-key"].isNullOrBlank()

            if (isWebSocketUpgrade) {
                if (decision.outcome == LoopbackAuthOutcome.AUTHORIZED_INITIAL_NONCE) {
                    writeHttpResponse(
                        output = output,
                        statusCode = 401,
                        headers = mapOf("Content-Type" to "application/json", "Connection" to "close"),
                        body = """{"error":"WebSocket requires established session cookie"}""".toByteArray(StandardCharsets.UTF_8)
                    )
                    return
                }
                handleWebSocketUpgrade(
                    clientSocket = client,
                    input = input,
                    output = output,
                    target = parsed.target,
                    secWebSocketKey = lowerHeaders["sec-websocket-key"]!!
                )
                return
            }

            val upstreamTarget = if (decision.outcome == LoopbackAuthOutcome.AUTHORIZED_INITIAL_NONCE) {
                LoopbackSecurity.stripNonceQueryParam(parsed.target)
            } else {
                parsed.target
            }

            val forwardedHeaders = buildUpstreamHeaders(parsed.headers)
            val upstreamResponse = runCatching {
                forwardHttpUpstream(
                    UpstreamHttpRequest(
                        method = parsed.method,
                        pathAndQuery = upstreamTarget,
                        headers = forwardedHeaders,
                        body = parsed.body
                    )
                )
            }.getOrElse { error ->
                UpstreamHttpResponse(
                    statusCode = 502,
                    headers = mapOf("Content-Type" to "application/json; charset=utf-8"),
                    body = """{"error":"Upstream unavailable: ${error.message ?: "proxy error"}"}""".toByteArray(StandardCharsets.UTF_8)
                )
            }

            val responseHeaders = linkedMapOf<String, String>()
            upstreamResponse.headers.forEach { (k, v) ->
                if (!k.equals("Transfer-Encoding", ignoreCase = true) &&
                    !k.equals("Content-Length", ignoreCase = true) &&
                    !k.equals("Connection", ignoreCase = true) &&
                    !k.equals("Set-Cookie", ignoreCase = true)
                ) {
                    responseHeaders[k] = v
                }
            }
            responseHeaders["Connection"] = "close"
            if (decision.issuedSessionToken != null) {
                responseHeaders["Set-Cookie"] = LoopbackSecurity.formatSessionSetCookieHeader(decision.issuedSessionToken)
                responseHeaders["Cache-Control"] = "no-store"
            }

            writeHttpResponse(
                output = output,
                statusCode = upstreamResponse.statusCode,
                headers = responseHeaders,
                body = upstreamResponse.body
            )
        }
    }

    private fun buildUpstreamHeaders(headers: Map<String, String>): Map<String, String> {
        val filtered = linkedMapOf<String, String>()
        val token = resolvedBearerToken()
        headers.forEach { (k, v) ->
            val lower = k.lowercase()
            if (lower != "host" &&
                lower != "origin" &&
                lower != "cookie" &&
                lower != "connection" &&
                lower != "content-length" &&
                lower != "transfer-encoding" &&
                (token == null || lower != "authorization")
            ) {
                filtered[k] = v
            }
        }
        if (token != null) {
            filtered["Authorization"] = "Bearer $token"
        }
        return filtered
    }

    private fun forwardHttpUpstream(request: UpstreamHttpRequest): UpstreamHttpResponse {
        return when (upstream) {
            is RemoteUpstreamTarget.InProcessHandler -> upstream.handler(request)
            is RemoteUpstreamTarget.DirectHttp -> forwardDirectHttp(upstream, request)
            is RemoteUpstreamTarget.RelayTunnel -> forwardRelayHttp(request)
        }
    }

    private fun forwardDirectHttp(
        target: RemoteUpstreamTarget.DirectHttp,
        request: UpstreamHttpRequest
    ): UpstreamHttpResponse {
        val base = target.baseUrl.trimEnd('/')
        val token = resolvedBearerToken()
        val pathWithToken = LoopbackSecurity.appendTokenQueryParam(request.pathAndQuery, token)
        val fullUrl = "$base$pathWithToken"
        val builder = Request.Builder().url(fullUrl)
        request.headers.forEach { (k, v) -> builder.header(k, v) }
        if (token != null) {
            builder.header("Authorization", "Bearer $token")
        }
        val methodUpper = request.method.uppercase()
        val mediaType = request.headers.entries
            .firstOrNull { it.key.equals("Content-Type", ignoreCase = true) }
            ?.value
            ?.toMediaTypeOrNull()
        val body = when (methodUpper) {
            "GET", "HEAD" -> null
            else -> request.body.toRequestBody(mediaType)
        }
        builder.method(methodUpper, body)
        httpClient.newCall(builder.build()).execute().use { resp ->
            val respHeaders = linkedMapOf<String, String>()
            for (i in 0 until resp.headers.size) {
                val name = resp.headers.name(i)
                respHeaders[name] = resp.headers.value(i)
            }
            return UpstreamHttpResponse(
                statusCode = resp.code,
                headers = respHeaders,
                body = resp.body?.bytes() ?: ByteArray(0)
            )
        }
    }

    private fun forwardRelayHttp(request: UpstreamHttpRequest): UpstreamHttpResponse {
        val ws = relaySocket ?: error("Relay tunnel is not connected")
        val streamId = UUID.randomUUID().toString()
        val future = CompletableFuture<ReassembledTunnelMessage>()
        pendingRelayHttp[streamId] = future
        val token = resolvedBearerToken()
        val pathWithToken = LoopbackSecurity.appendTokenQueryParam(request.pathAndQuery, token)
        try {
            val frames = TunnelFrameCodec.chunk(
                streamId = streamId,
                kind = TunnelFrameKind.HTTP_REQUEST,
                payload = request.body,
                meta = TunnelFrameMeta(
                    method = request.method,
                    path = pathWithToken,
                    headers = request.headers
                )
            )
            for (frame in frames) {
                if (!ws.send(TunnelFrameCodec.encode(frame))) {
                    error("Failed to transmit TunnelFrame to relay")
                }
            }
            val response = future.get(30, TimeUnit.SECONDS)
            return UpstreamHttpResponse(
                statusCode = response.meta?.statusCode ?: 200,
                headers = response.meta?.headers ?: emptyMap(),
                body = response.payload
            )
        } finally {
            pendingRelayHttp.remove(streamId)
        }
    }

    private fun handleWebSocketUpgrade(
        clientSocket: Socket,
        input: BufferedInputStream,
        output: OutputStream,
        target: String,
        secWebSocketKey: String
    ) {
        clientSocket.soTimeout = 0
        val accept = LoopbackSecurity.computeWebSocketAccept(secWebSocketKey)
        val handshake = buildString {
            append("HTTP/1.1 101 Switching Protocols\r\n")
            append("Upgrade: websocket\r\n")
            append("Connection: Upgrade\r\n")
            append("Sec-WebSocket-Accept: ").append(accept).append("\r\n\r\n")
        }
        output.write(handshake.toByteArray(StandardCharsets.US_ASCII))
        output.flush()

        val streamId = UUID.randomUUID().toString()
        val writeLock = Any()
        val token = resolvedBearerToken()
        val wsTarget = LoopbackSecurity.appendTokenQueryParam(target, token)

        when (upstream) {
            is RemoteUpstreamTarget.DirectHttp -> {
                val wsUrl = toWebSocketUrl(upstream.baseUrl, wsTarget)
                val reqBuilder = Request.Builder().url(wsUrl)
                if (token != null) {
                    reqBuilder.header("Authorization", "Bearer $token")
                }
                val closed = AtomicBoolean(false)
                val upstreamWs = httpClient.newWebSocket(reqBuilder.build(), object : WebSocketListener() {
                    override fun onMessage(webSocket: WebSocket, text: String) {
                        synchronized(writeLock) {
                            runCatching {
                                writeWebSocketFrame(output, 0x1, text.toByteArray(StandardCharsets.UTF_8))
                            }
                        }
                    }

                    override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                        synchronized(writeLock) {
                            runCatching {
                                writeWebSocketFrame(output, 0x2, bytes.toByteArray())
                            }
                        }
                    }

                    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                        if (closed.compareAndSet(false, true)) {
                            synchronized(writeLock) {
                                runCatching { writeWebSocketFrame(output, 0x8, ByteArray(0)) }
                            }
                            runCatching { clientSocket.close() }
                        }
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        if (closed.compareAndSet(false, true)) {
                            runCatching { clientSocket.close() }
                        }
                    }
                })
                pumpClientWebSocketFrames(
                    input = input,
                    output = output,
                    writeLock = writeLock,
                    onFrame = { opcode, payload ->
                        when (opcode) {
                            0x1 -> upstreamWs.send(String(payload, StandardCharsets.UTF_8))
                            0x2 -> upstreamWs.send(payload.toByteString())
                            0x8 -> upstreamWs.close(1000, "Client closed")
                        }
                    }
                )
                upstreamWs.close(1000, "Loopback closed")
            }

            is RemoteUpstreamTarget.RelayTunnel -> {
                val relayWs = relaySocket ?: return
                activeRelayWs[streamId] = { msg ->
                    synchronized(writeLock) {
                        runCatching {
                            when (msg.kind) {
                                TunnelFrameKind.WS_FRAME -> {
                                    val isBinary = msg.meta?.isBinary == true || msg.meta?.wsOpcode == 0x2
                                    writeWebSocketFrame(output, if (isBinary) 0x2 else 0x1, msg.payload)
                                }
                                TunnelFrameKind.WS_CLOSE -> {
                                    writeWebSocketFrame(output, 0x8, msg.payload)
                                    clientSocket.close()
                                }
                                else -> Unit
                            }
                        }
                    }
                }
                sendTunnelChunks(
                    ws = relayWs,
                    streamId = streamId,
                    kind = TunnelFrameKind.WS_OPEN,
                    payload = ByteArray(0),
                    meta = TunnelFrameMeta(
                        path = wsTarget,
                        headers = if (token != null) mapOf("Authorization" to "Bearer $token") else emptyMap()
                    )
                )
                try {
                    pumpClientWebSocketFrames(
                        input = input,
                        output = output,
                        writeLock = writeLock,
                        onFrame = { opcode, payload ->
                            when (opcode) {
                                0x1 -> sendTunnelChunks(
                                    relayWs,
                                    streamId,
                                    TunnelFrameKind.WS_FRAME,
                                    payload,
                                    TunnelFrameMeta(isBinary = false, wsOpcode = 0x1)
                                )
                                0x2 -> sendTunnelChunks(
                                    relayWs,
                                    streamId,
                                    TunnelFrameKind.WS_FRAME,
                                    payload,
                                    TunnelFrameMeta(isBinary = true, wsOpcode = 0x2)
                                )
                                0x8 -> sendTunnelChunks(relayWs, streamId, TunnelFrameKind.WS_CLOSE, payload)
                            }
                        }
                    )
                } finally {
                    activeRelayWs.remove(streamId)
                }
            }

            is RemoteUpstreamTarget.InProcessHandler -> {
                pumpClientWebSocketFrames(
                    input = input,
                    output = output,
                    writeLock = writeLock,
                    onFrame = { opcode, payload ->
                        if (opcode == 0x1 || opcode == 0x2) {
                            synchronized(writeLock) {
                                writeWebSocketFrame(output, opcode, payload)
                            }
                        }
                    }
                )
            }
        }
    }

    private fun pumpClientWebSocketFrames(
        input: BufferedInputStream,
        output: OutputStream,
        writeLock: Any,
        onFrame: (opcode: Int, payload: ByteArray) -> Unit
    ) {
        while (running.get()) {
            val frame = try {
                readWebSocketFrame(input) ?: break
            } catch (_: IOException) {
                break
            }
            when (frame.opcode) {
                0x8 -> {
                    onFrame(0x8, frame.payload)
                    synchronized(writeLock) {
                        runCatching { writeWebSocketFrame(output, 0x8, ByteArray(0)) }
                    }
                    break
                }
                0x9 -> {
                    synchronized(writeLock) {
                        runCatching { writeWebSocketFrame(output, 0xA, frame.payload) }
                    }
                }
                0xA -> Unit
                0x1, 0x2 -> onFrame(frame.opcode, frame.payload)
            }
        }
    }

    private fun sendTunnelChunks(
        ws: WebSocket,
        streamId: String,
        kind: TunnelFrameKind,
        payload: ByteArray,
        meta: TunnelFrameMeta? = null
    ) {
        val frames = TunnelFrameCodec.chunk(streamId, kind, payload, meta)
        for (frame in frames) {
            ws.send(TunnelFrameCodec.encode(frame))
        }
    }

    private fun connectRelayTunnel(relay: OortyRelayPairingInfo) {
        val url = LoopbackSecurity.buildRelayWebSocketUrl(relay)
        val request = Request.Builder().url(url).build()
        relaySocket = httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                if (TunnelFrameCodec.peekType(text) == "tunnel-ack") {
                    runCatching { TunnelFrameCodec.decodeAck(text) }
                    return
                }
                val frame = runCatching { TunnelFrameCodec.decode(text) }.getOrNull() ?: return
                val step = runCatching { relayReassembler.push(frame) }.getOrNull() ?: return
                webSocket.send(TunnelFrameCodec.encodeAck(step.ack))
                val reassembled = step.message ?: return
                when (reassembled.kind) {
                    TunnelFrameKind.HTTP_RESPONSE -> {
                        pendingRelayHttp.remove(reassembled.streamId)?.complete(reassembled)
                    }
                    TunnelFrameKind.WS_FRAME, TunnelFrameKind.WS_CLOSE -> {
                        activeRelayWs[reassembled.streamId]?.invoke(reassembled)
                    }
                    else -> Unit
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                onMessage(webSocket, bytes.utf8())
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                pendingRelayHttp.values.forEach { it.completeExceptionally(t) }
                pendingRelayHttp.clear()
            }
        })
    }

    private fun toWebSocketUrl(baseHttpUrl: String, pathAndQuery: String): String {
        val trimmed = baseHttpUrl.trimEnd('/')
        val wsBase = when {
            trimmed.startsWith("https://", ignoreCase = true) -> "wss://" + trimmed.substring(8)
            trimmed.startsWith("http://", ignoreCase = true) -> "ws://" + trimmed.substring(7)
            trimmed.startsWith("wss://", ignoreCase = true) || trimmed.startsWith("ws://", ignoreCase = true) -> trimmed
            else -> "ws://$trimmed"
        }
        return "$wsBase$pathAndQuery"
    }

    override fun close() {
        if (running.compareAndSet(true, false)) {
            runCatching { relaySocket?.close(1000, "Loopback proxy closed") }
            relaySocket = null
            runCatching { serverSocket?.close() }
            serverSocket = null
            acceptExecutor?.shutdownNow()
            workerExecutor?.shutdownNow()
            acceptExecutor = null
            workerExecutor = null
            pendingRelayHttp.clear()
            activeRelayWs.clear()
        }
    }

    private data class ParsedHttpRequest(
        val method: String,
        val target: String,
        val headers: Map<String, String>,
        val body: ByteArray
    )

    private fun readHttpRequest(input: BufferedInputStream): ParsedHttpRequest? {
        val headerBytes = ByteArrayOutputStream()
        var state = 0
        while (true) {
            val b = input.read()
            if (b == -1) return null
            headerBytes.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> 4
                b == '\r'.code -> 1
                else -> 0
            }
            if (state == 4) break
            if (headerBytes.size() > 64 * 1024) return null
        }

        val headerText = headerBytes.toString(StandardCharsets.ISO_8859_1.name())
        val lines = headerText.split("\r\n").filter { it.isNotEmpty() }
        if (lines.isEmpty()) return null
        val requestParts = lines.first().split(' ')
        if (requestParts.size < 2) return null
        val method = requestParts[0]
        val target = requestParts[1]

        val headers = linkedMapOf<String, String>()
        for (i in 1 until lines.size) {
            val colon = lines[i].indexOf(':')
            if (colon > 0) {
                val name = lines[i].substring(0, colon).trim()
                val value = lines[i].substring(colon + 1).trim()
                headers[name] = value
            }
        }

        val contentLength = headers.entries
            .firstOrNull { it.key.equals("Content-Length", ignoreCase = true) }
            ?.value
            ?.toIntOrNull()
            ?.coerceAtLeast(0)
            ?: 0

        val body = if (contentLength > 0) {
            val buf = ByteArray(contentLength)
            readFully(input, buf)
            buf
        } else {
            ByteArray(0)
        }

        return ParsedHttpRequest(method, target, headers, body)
    }

    private fun writeHttpResponse(
        output: OutputStream,
        statusCode: Int,
        headers: Map<String, String>,
        body: ByteArray
    ) {
        val reason = when (statusCode) {
            200 -> "OK"
            201 -> "Created"
            204 -> "No Content"
            400 -> "Bad Request"
            401 -> "Unauthorized"
            403 -> "Forbidden"
            404 -> "Not Found"
            502 -> "Bad Gateway"
            else -> "OK"
        }
        val head = buildString {
            append("HTTP/1.1 ").append(statusCode).append(' ').append(reason).append("\r\n")
            headers.forEach { (k, v) ->
                append(k).append(": ").append(v).append("\r\n")
            }
            append("Content-Length: ").append(body.size).append("\r\n")
            append("\r\n")
        }
        output.write(head.toByteArray(StandardCharsets.ISO_8859_1))
        if (body.isNotEmpty()) {
            output.write(body)
        }
        output.flush()
    }

    private data class WsFrame(val opcode: Int, val payload: ByteArray)

    private fun readWebSocketFrame(input: InputStream): WsFrame? {
        val b0 = input.read()
        if (b0 == -1) return null
        val b1 = input.read()
        if (b1 == -1) return null

        val opcode = b0 and 0x0F
        val masked = (b1 and 0x80) != 0
        var length = (b1 and 0x7F).toLong()
        if (length == 126L) {
            val ext = ByteArray(2)
            readFully(input, ext)
            length = (((ext[0].toInt() and 0xFF) shl 8) or (ext[1].toInt() and 0xFF)).toLong()
        } else if (length == 127L) {
            val ext = ByteArray(8)
            readFully(input, ext)
            length = 0L
            for (byte in ext) {
                length = (length shl 8) or (byte.toLong() and 0xFFL)
            }
        }
        if (length < 0 || length > 16 * 1024 * 1024) {
            throw IOException("WebSocket frame length out of bounds: $length")
        }

        val mask = if (masked) ByteArray(4).also { readFully(input, it) } else null
        val payload = ByteArray(length.toInt())
        if (payload.isNotEmpty()) {
            readFully(input, payload)
            if (mask != null) {
                for (i in payload.indices) {
                    payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
                }
            }
        }
        return WsFrame(opcode, payload)
    }

    private fun writeWebSocketFrame(output: OutputStream, opcode: Int, payload: ByteArray) {
        val header = ByteArrayOutputStream()
        header.write(0x80 or (opcode and 0x0F))
        when {
            payload.size <= 125 -> header.write(payload.size)
            payload.size <= 65535 -> {
                header.write(126)
                header.write((payload.size ushr 8) and 0xFF)
                header.write(payload.size and 0xFF)
            }
            else -> {
                header.write(127)
                val len = payload.size.toLong()
                for (shift in 56 downTo 0 step 8) {
                    header.write(((len ushr shift) and 0xFFL).toInt())
                }
            }
        }
        output.write(header.toByteArray())
        if (payload.isNotEmpty()) {
            output.write(payload)
        }
        output.flush()
    }

    private fun readFully(input: InputStream, target: ByteArray) {
        var offset = 0
        while (offset < target.size) {
            val read = input.read(target, offset, target.size - offset)
            if (read == -1) throw EOFException("Unexpected end of stream")
            offset += read
        }
    }
}
