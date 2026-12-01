package oorty.sednium.app.sync

import java.util.Base64
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

enum class RemoteConnectionState {
    IDLE,
    CONNECTING,
    WAITING_FOR_CONFIRMATION,
    CONNECTED,
    RECONNECTING,
    ERROR
}

data class RemoteSyncEvent(
    val type: String,
    val payload: JsonObject? = null
)

data class RemoteChatTask(
    val taskId: String,
    val title: String,
    val updatedAt: Long,
    val status: String?
)

data class RemoteChatMessage(
    val id: String?,
    val role: String,
    val content: String,
    val timestamp: Long,
    val thought: String?
)

class RemoteSyncClient(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
) {
    @Volatile
    private var socket: WebSocket? = null
    @Volatile
    private var pairing: OortyPairingPayload? = null
    @Volatile
    private var stateListener: (RemoteConnectionState) -> Unit = {}
    @Volatile
    private var eventListener: (RemoteSyncEvent) -> Unit = {}
    @Volatile
    var identityStore: DeviceIdentityStore? = null

    @Volatile
    var onMigrationManifest: ((OortyDeviceMigrationManifest, String) -> Unit)? = null
    @Volatile
    var onMigrationSections: ((AndroidMigrationSections) -> Unit)? = null
    @Volatile
    var onRemoteChatTasks: ((List<RemoteChatTask>) -> Unit)? = null
    @Volatile
    var onRemoteChatSnapshot: ((String, List<RemoteChatMessage>) -> Unit)? = null
    @Volatile
    var onRemoteChatEvent: ((String, String?) -> Unit)? = null
    @Volatile
    var onPairingChallenge: ((String) -> Unit)? = null
    @Volatile
    var migrationProviderIds: List<String> = emptyList()

    // Orts Companion & Reminders callbacks
    @Volatile
    var onOrtConfig: ((JsonObject) -> Unit)? = null
    @Volatile
    var onOrtChatChunk: ((String, Boolean, String?) -> Unit)? = null
    @Volatile
    var onOrtReminder: ((JsonObject) -> Unit)? = null
    @Volatile
    var onOrtActionStatus: ((JsonObject) -> Unit)? = null

    private var migrationCrypto: OortyDeviceMigrationCrypto? = null
    private var migrationManifestHash: String = ""
    private var migrationTransferId: String = ""
    private val migrationChunkBytes = mutableMapOf<OortyDeviceMigrationSectionId, MutableMap<Int, ByteArray>>()
    private val migrationChunkCounts = mutableMapOf<OortyDeviceMigrationSectionId, Int>()
    private val migrationReceivedChunks = mutableMapOf<OortyDeviceMigrationSectionId, MutableSet<Int>>()
    private var expectedMigrationSections = emptySet<OortyDeviceMigrationSectionId>()
    private var migrationManifest: OortyDeviceMigrationManifest? = null
    private var expectedTargetDeviceId: String? = null
    @Volatile
    var consentIncludeAifDeviceKey: Boolean = false
        private set
    private var acceptedIncludeAifDeviceKey: Boolean = false
    private var autoReconnect = false
    private var reconnectAttempts = 0
    private var reconnectFuture: ScheduledFuture<*>? = null
    private val reconnectExecutor = Executors.newSingleThreadScheduledExecutor { runnable ->
        Thread(runnable, "oorty-sync-reconnect").apply { isDaemon = true }
    }

    fun connect(
        payload: OortyPairingPayload,
        onState: (RemoteConnectionState) -> Unit,
        onEvent: (RemoteSyncEvent) -> Unit,
        expectedDeviceId: String? = null,
        includeAifDeviceKey: Boolean = false
    ) {
        close()
        reconnectAttempts = 0
        OortyMigrationContract.validatePairingPayload(payload)
        pairing = payload
        expectedTargetDeviceId = expectedDeviceId
        consentIncludeAifDeviceKey = includeAifDeviceKey
        stateListener = onState
        eventListener = onEvent
        migrationCrypto = OortyDeviceMigrationCrypto(Base64.getUrlDecoder().decode(payload.secret))
        onState(RemoteConnectionState.CONNECTING)

        attemptPairing(pairingEndpoints(payload), 0, payload, expectedDeviceId, includeAifDeviceKey)
    }

    private fun attemptPairing(
        endpoints: List<String>,
        endpointIndex: Int,
        payload: OortyPairingPayload,
        expectedDeviceId: String?,
        includeAifDeviceKey: Boolean
    ) {
        if (endpointIndex >= endpoints.size) {
            fail("Unable to connect to any endpoint (${endpoints.joinToString()})")
            return
        }
        val endpoint = endpoints[endpointIndex]
        val request = Request.Builder()
            .url(endpoint)
            .build()
        socket = httpClient.newWebSocket(request, object : WebSocketListener() {
            private var connected = false

            override fun onOpen(webSocket: WebSocket, response: Response) {
                connected = true
                val clientNonce = UUID.randomUUID().toString()
                webSocket.send(
                    SyncJson.encodeToString(
                        buildJsonObject {
                            put("type", JsonPrimitive("pair"))
                            put("invitationId", JsonPrimitive(payload.invitationId))
                            put("secret", JsonPrimitive(payload.secret))
                            put("direction", JsonPrimitive("android-to-pc"))
                            put("clientNonce", JsonPrimitive(clientNonce))
                            put("includeAifDeviceKey", JsonPrimitive(includeAifDeviceKey))
                            if (expectedDeviceId != null) {
                                put("deviceId", JsonPrimitive(expectedDeviceId))
                            }
                        }
                    )
                )
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val message = runCatching { SyncJson.parseToJsonElement(text).jsonObject }.getOrNull()
                    ?: return fail("Invalid sync message")
                when (val type = message["type"]?.jsonPrimitive?.content) {
                    "pairing-challenge" -> {
                        val code = message["pairingCode"]?.jsonPrimitive?.content ?: return fail("Pairing challenge missing code")
                        stateListener(RemoteConnectionState.WAITING_FOR_CONFIRMATION)
                        onPairingChallenge?.invoke(code)
                        eventListener(
                            RemoteSyncEvent(
                                "pairing-challenge",
                                buildJsonObject { put("pairingCode", JsonPrimitive(code)) }
                            )
                        )
                    }
                    "paired" -> {
                        val deviceTicket = message["deviceTicket"]?.jsonPrimitive?.content
                        val deviceId = message["deviceId"]?.jsonPrimitive?.content ?: expectedDeviceId ?: "android-device"
                        if (!deviceTicket.isNullOrBlank()) {
                            identityStore?.savePairedLink(
                                SavedPairedDevice(
                                    deviceId = deviceId,
                                    deviceTicket = deviceTicket,
                                    host = payload.host,
                                    hosts = payload.hosts,
                                    port = payload.port,
                                    path = payload.path,
                                    serviceId = payload.serviceId,
                                    relay = payload.relay
                                )
                            )
                        }
                        markConnected()
                        stateListener(RemoteConnectionState.CONNECTED)
                        eventListener(RemoteSyncEvent("paired", message))
                    }
                    "reconnected" -> {
                        identityStore?.updateLastConnected()
                        markConnected()
                        stateListener(RemoteConnectionState.CONNECTED)
                        eventListener(RemoteSyncEvent("reconnected", message))
                    }
                    "error" -> fail(message["message"]?.jsonPrimitive?.content ?: "Pairing failed")
                    "remote-chat-tasks" -> handleRemoteChatTasks(message)
                    "remote-chat-snapshot" -> handleRemoteChatSnapshot(message)
                    "remote-chat-created" -> onRemoteChatEvent?.invoke("created", message["taskId"]?.jsonPrimitive?.content)
                    "remote-chat-prompt-accepted" -> onRemoteChatEvent?.invoke("prompt-accepted", message["taskId"]?.jsonPrimitive?.content)
                    "remote-chat-stopped" -> onRemoteChatEvent?.invoke("stopped", message["taskId"]?.jsonPrimitive?.content)
                    "migration-manifest" -> handleManifest(message, notify = true)
                    "migration-manifest-update" -> handleManifest(message, notify = false)
                    "migration-section-chunk" -> handleSectionChunk(message)
                    "migration-send-complete" -> Unit
                    "ort-config" -> {
                        message["config"]?.let { if (it is JsonObject) onOrtConfig?.invoke(it) }
                        eventListener(RemoteSyncEvent("ort-config", message))
                    }
                    "ort-chat-chunk" -> {
                        val chunk = message["text"]?.jsonPrimitive?.content ?: ""
                        val done = message["done"]?.let { (it as? JsonPrimitive)?.booleanOrNull } ?: false
                        val thought = message["thought"]?.jsonPrimitive?.content
                        onOrtChatChunk?.invoke(chunk, done, thought)
                        eventListener(RemoteSyncEvent("ort-chat-chunk", message))
                    }
                    "ort-reminder-push" -> {
                        onOrtReminder?.invoke(message)
                        eventListener(RemoteSyncEvent("ort-reminder-push", message))
                    }
                    "ort-action-status" -> {
                        onOrtActionStatus?.invoke(message)
                        eventListener(RemoteSyncEvent("ort-action-status", message))
                    }
                    else -> eventListener(RemoteSyncEvent(type ?: "unknown", message))
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (code == 1008) {
                    identityStore?.clearSavedLink()
                    fail("Pairing revoked or invalid ticket")
                } else if (code != 1000) {
                    stateListener(RemoteConnectionState.RECONNECTING)
                    scheduleReconnect()
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!connected && endpointIndex + 1 < endpoints.size) {
                    attemptPairing(endpoints, endpointIndex + 1, payload, expectedDeviceId, includeAifDeviceKey)
                } else {
                    stateListener(RemoteConnectionState.RECONNECTING)
                    if (!scheduleReconnect()) fail(t.message ?: "Remote connection failed")
                }
            }
        })
    }

    fun reconnect(
        savedLink: SavedPairedDevice,
        onState: (RemoteConnectionState) -> Unit,
        onEvent: (RemoteSyncEvent) -> Unit
    ) {
        close()
        autoReconnect = true
        stateListener = onState
        eventListener = onEvent
        onState(RemoteConnectionState.CONNECTING)

        attemptReconnect(reconnectEndpoints(savedLink), 0, savedLink)
    }

    private fun attemptReconnect(
        endpoints: List<String>,
        endpointIndex: Int,
        savedLink: SavedPairedDevice
    ) {
        if (endpointIndex >= endpoints.size) {
            stateListener(RemoteConnectionState.RECONNECTING)
            if (!scheduleReconnect()) fail("Unable to reconnect to any endpoint (${endpoints.joinToString()})")
            return
        }
        val request = Request.Builder()
            .url(endpoints[endpointIndex])
            .build()
        socket = httpClient.newWebSocket(request, object : WebSocketListener() {
            private var connected = false

            override fun onOpen(webSocket: WebSocket, response: Response) {
                connected = true
                webSocket.send(
                    SyncJson.encodeToString(
                        buildJsonObject {
                            put("type", JsonPrimitive("reconnect"))
                            put("deviceId", JsonPrimitive(savedLink.deviceId))
                            put("deviceTicket", JsonPrimitive(savedLink.deviceTicket))
                        }
                    )
                )
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val message = runCatching { SyncJson.parseToJsonElement(text).jsonObject }.getOrNull()
                    ?: return fail("Invalid sync message")
                when (val type = message["type"]?.jsonPrimitive?.content) {
                    "reconnected" -> {
                        identityStore?.updateLastConnected()
                        markConnected()
                        stateListener(RemoteConnectionState.CONNECTED)
                        eventListener(RemoteSyncEvent("reconnected", message))
                    }
                    "error" -> fail(message["message"]?.jsonPrimitive?.content ?: "Reconnect failed")
                    "remote-chat-tasks" -> handleRemoteChatTasks(message)
                    "remote-chat-snapshot" -> handleRemoteChatSnapshot(message)
                    "remote-chat-created" -> onRemoteChatEvent?.invoke("created", message["taskId"]?.jsonPrimitive?.content)
                    "remote-chat-prompt-accepted" -> onRemoteChatEvent?.invoke("prompt-accepted", message["taskId"]?.jsonPrimitive?.content)
                    "remote-chat-stopped" -> onRemoteChatEvent?.invoke("stopped", message["taskId"]?.jsonPrimitive?.content)
                    "migration-manifest" -> handleManifest(message, notify = true)
                    "migration-manifest-update" -> handleManifest(message, notify = false)
                    "migration-section-chunk" -> handleSectionChunk(message)
                    "migration-send-complete" -> Unit
                    "ort-config" -> {
                        message["config"]?.let { if (it is JsonObject) onOrtConfig?.invoke(it) }
                        eventListener(RemoteSyncEvent("ort-config", message))
                    }
                    "ort-chat-chunk" -> {
                        val chunk = message["text"]?.jsonPrimitive?.content ?: ""
                        val done = message["done"]?.let { (it as? JsonPrimitive)?.booleanOrNull } ?: false
                        val thought = message["thought"]?.jsonPrimitive?.content
                        onOrtChatChunk?.invoke(chunk, done, thought)
                        eventListener(RemoteSyncEvent("ort-chat-chunk", message))
                    }
                    "ort-reminder-push" -> {
                        onOrtReminder?.invoke(message)
                        eventListener(RemoteSyncEvent("ort-reminder-push", message))
                    }
                    "ort-action-status" -> {
                        onOrtActionStatus?.invoke(message)
                        eventListener(RemoteSyncEvent("ort-action-status", message))
                    }
                    else -> eventListener(RemoteSyncEvent(type ?: "unknown", message))
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (code == 1008) {
                    identityStore?.clearSavedLink()
                    fail("Device authorization revoked")
                } else if (code != 1000) {
                    stateListener(RemoteConnectionState.RECONNECTING)
                    scheduleReconnect()
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!connected && endpointIndex + 1 < endpoints.size) {
                    attemptReconnect(endpoints, endpointIndex + 1, savedLink)
                } else {
                    stateListener(RemoteConnectionState.RECONNECTING)
                    if (!scheduleReconnect()) fail(t.message ?: "Remote connection failed")
                }
            }
        })
    }

    private fun markConnected() {
        autoReconnect = true
        reconnectAttempts = 0
        reconnectFuture?.cancel(false)
        reconnectFuture = null
    }

    private fun scheduleReconnect(): Boolean {
        if (!autoReconnect) return false
        val savedLink = identityStore?.getSavedLink() ?: return false
        if (reconnectFuture?.isDone == false) return true
        val attempt = reconnectAttempts
        reconnectAttempts += 1
        val delayMs = minOf(30_000L, 1_000L shl minOf(attempt, 5))
        stateListener(RemoteConnectionState.RECONNECTING)
        reconnectFuture = reconnectExecutor.schedule({
            reconnectFuture = null
            if (autoReconnect) {
                val latest = identityStore?.getSavedLink()
                if (latest != null) reconnect(latest, stateListener, eventListener)
            }
        }, delayMs, TimeUnit.MILLISECONDS)
        return true
    }

    private fun pairingEndpoints(payload: OortyPairingPayload): List<String> = buildList {
        payload.relay?.let { relay -> relayEndpoint(relay)?.let(::add) }
        val hosts = if (payload.hosts.isNotEmpty()) payload.hosts else listOf(payload.host)
        hosts.forEach { host -> add("ws://$host:${payload.port}${payload.path}") }
    }.distinct()

    private fun reconnectEndpoints(savedLink: SavedPairedDevice): List<String> = buildList {
        savedLink.relay?.let { relay -> relayEndpoint(relay)?.let(::add) }
        val hosts = if (savedLink.hosts.isNotEmpty()) savedLink.hosts else listOf(savedLink.host)
        hosts.forEach { host -> add("ws://$host:${savedLink.port}${savedLink.path}") }
    }.distinct()

    private fun relayEndpoint(relay: OortyRelayPairingInfo): String? {
        val base = relay.url.toHttpUrlOrNull() ?: return null
        return base.newBuilder()
            .addQueryParameter("role", "client")
            .addQueryParameter("room", relay.roomId)
            .addQueryParameter("token", relay.token)
            .build()
            .toString()
    }

    fun requestRemoteChatTasks(): Boolean = send("remote-chat-list", buildJsonObject {})

    fun createRemoteChat(): Boolean = send("remote-chat-create", buildJsonObject {})

    fun requestRemoteChatSnapshot(taskId: String): Boolean =
        send("remote-chat-snapshot", buildJsonObject { put("taskId", JsonPrimitive(taskId)) })

    fun sendRemoteChatPrompt(taskId: String, content: String): Boolean =
        send(
            "remote-chat-prompt",
            buildJsonObject {
                put("taskId", JsonPrimitive(taskId))
                put("content", JsonPrimitive(content))
            }
        )

    fun stopRemoteChat(taskId: String): Boolean =
        send("remote-chat-stop", buildJsonObject { put("taskId", JsonPrimitive(taskId)) })

    fun confirmPairing(pairingCode: String): Boolean {
        if (!Regex("^[0-9]{6}$").matches(pairingCode)) return false
        val currentSocket = socket ?: return false
        return currentSocket.send(
            SyncJson.encodeToString(
                buildJsonObject {
                    put("type", JsonPrimitive("pair-confirm"))
                    put("pairingCode", JsonPrimitive(pairingCode))
                }
            )
        )
    }

    // Orts Companion helpers
    fun requestOrtConfig(): Boolean = send("ort-get-config", buildJsonObject {})

    fun saveOrtConfig(config: JsonObject): Boolean =
        send("ort-save-config", buildJsonObject { put("config", config) })

    fun sendOrtMessage(text: String, isVoice: Boolean = false, requireVision: Boolean = false): Boolean =
        send(
            "ort-chat-send",
            buildJsonObject {
                put("text", JsonPrimitive(text))
                put("voiceMode", JsonPrimitive(isVoice))
                put("requireVision", JsonPrimitive(requireVision))
            }
        )

    fun createOrtReminder(text: String, triggerAt: Long, channel: String = "both"): Boolean =
        send(
            "ort-reminder-create",
            buildJsonObject {
                put("text", JsonPrimitive(text))
                put("triggerAt", JsonPrimitive(triggerAt))
                put("channel", JsonPrimitive(channel))
            }
        )

    fun requestMigration(targetDeviceId: String, targetAppVersion: String): String {
        val transferId = UUID.randomUUID().toString()
        send(
            "migration-manifest-request",
            buildJsonObject {
                put("transferId", JsonPrimitive(transferId))
                put("deviceId", JsonPrimitive(targetDeviceId))
                put("appVersion", JsonPrimitive(targetAppVersion))
            }
        )
        return transferId
    }

    fun uploadMigration(
        sections: AndroidMigrationSections,
        sourceDeviceId: String,
        sourceAppVersion: String,
        targetDeviceId: String,
        targetAppVersion: String,
        includeSecrets: Boolean,
        includeAifDeviceKey: Boolean = false
    ): String {
        val pairingPayload = pairing ?: error("PC is not paired")
        val transferId = UUID.randomUUID().toString()
        val gatedSecrets = filterSecretSectionForConsent(
            secrets = sections.secrets,
            includeApiKeys = includeSecrets,
            includeAifDeviceKey = includeAifDeviceKey
        )
        OortyMigrationContract.validateSecretSection(gatedSecrets)
        val values = buildList<Pair<OortyDeviceMigrationSectionId, JsonElement>> {
            add(OortyDeviceMigrationSectionId.SETTINGS_NON_SECRET to SyncJson.parseToJsonElement(SyncJson.encodeToString(sections.settings)))
            add(OortyDeviceMigrationSectionId.PROVIDERS_NON_SECRET to SyncJson.parseToJsonElement(SyncJson.encodeToString(sections.providers)))
            add(OortyDeviceMigrationSectionId.CHATS to SyncJson.parseToJsonElement(SyncJson.encodeToString(sections.chats)))
            if (gatedSecrets.apiKeys.isNotEmpty() || !gatedSecrets.aifDeviceKeyHex.isNullOrBlank()) {
                add(OortyDeviceMigrationSectionId.SECRETS_API_KEYS to SyncJson.parseToJsonElement(SyncJson.encodeToString(gatedSecrets)))
            }
        }
        val descriptors = values.map { (sectionId, value) ->
            val json = value.toString()
            OortyDeviceMigrationSectionDescriptor(
                sectionId = sectionId,
                recordCount = when (sectionId) {
                    OortyDeviceMigrationSectionId.SETTINGS_NON_SECRET -> 1
                    OortyDeviceMigrationSectionId.CHATS -> sections.chats.size
                    OortyDeviceMigrationSectionId.PROVIDERS_NON_SECRET -> sections.providers.size
                    else -> gatedSecrets.apiKeys.size + if (!gatedSecrets.aifDeviceKeyHex.isNullOrBlank()) 1 else 0
                },
                plaintextBytes = json.toByteArray(Charsets.UTF_8).size.toLong(),
                sha256 = CanonicalJson.sha256(value)
            )
        }
        val manifest = OortyDeviceMigrationManifest(
            transferId = transferId,
            direction = OortyDeviceMigrationDirection.ANDROID_TO_PC,
            source = OortyDeviceMigrationDevice(sourceDeviceId, sourceAppVersion),
            target = OortyDeviceMigrationDevice(targetDeviceId, targetAppVersion),
            createdAt = java.time.Instant.now().toString(),
            sections = descriptors,
            exclusions = OortyDeviceMigrationExclusions(),
            conflictPolicy = OortyDeviceMigrationConflictPolicy()
        )
        OortyMigrationContract.validateManifest(manifest)
        val manifestJson = SyncJson.encodeToString(manifest)
        val manifestHash = CanonicalJson.sha256(SyncJson.parseToJsonElement(manifestJson))
        send(
            "migration-upload-manifest",
            buildJsonObject {
                put("manifest", SyncJson.parseToJsonElement(manifestJson))
                put("manifestHash", JsonPrimitive(manifestHash))
            }
        )
        val crypto = OortyDeviceMigrationCrypto(Base64.getUrlDecoder().decode(pairingPayload.secret))
        values.forEach { (sectionId, value) ->
            val plaintext = value.toString().toByteArray(Charsets.UTF_8)
            val chunkCount = maxOf(1, (plaintext.size + 1024 * 1024 - 1) / (1024 * 1024))
            for (index in 0 until chunkCount) {
                val start = index * 1024 * 1024
                val frame = crypto.encrypt(
                    plaintext.copyOfRange(start, minOf(start + 1024 * 1024, plaintext.size)),
                    OortyChunkContext(transferId, OortyDeviceMigrationDirection.ANDROID_TO_PC, sectionId, index, chunkCount, manifestHash)
                )
                val frameJson = SyncJson.encodeToString(OortyDeviceMigrationCrypto.frameToDto(frame))
                send(
                    "migration-upload-chunk",
                    buildJsonObject { put("chunk", SyncJson.parseToJsonElement(frameJson)) }
                )
            }
        }
        send("migration-upload-complete", buildJsonObject { put("transferId", JsonPrimitive(transferId)) })
        return transferId
    }

    fun acceptMigration(
        consent: OortyDeviceMigrationConsent,
        includeAifDeviceKey: Boolean = consent.apiKeys.includeAifDeviceKey
    ) {
        OortyMigrationContract.validateConsent(consent)
        acceptedIncludeAifDeviceKey = includeAifDeviceKey
        expectedMigrationSections = consent.selectedSectionIds.toSet() +
            if (consent.apiKeys.status == ApiKeyConsentStatus.GRANTED || includeAifDeviceKey) {
                setOf(OortyDeviceMigrationSectionId.SECRETS_API_KEYS)
            } else {
                emptySet()
            }
        send(
            "migration-consent",
            buildJsonObject {
                put("transferId", JsonPrimitive(consent.transferId))
                put("consent", SyncJson.parseToJsonElement(SyncJson.encodeToString(consent)))
            }
        )
    }

    fun send(type: String, payload: JsonObject): Boolean {
        val currentSocket = socket ?: return false
        val fields = payload.toMutableMap()
        fields["type"] = JsonPrimitive(type)
        return currentSocket.send(SyncJson.encodeToString(JsonObject(fields))) == true
    }

    fun close() {
        autoReconnect = false
        reconnectFuture?.cancel(false)
        reconnectFuture = null
        socket?.close(1000, "Client closed")
        socket = null
        pairing = null
        migrationCrypto = null
        migrationManifest = null
        migrationManifestHash = ""
        migrationTransferId = ""
        expectedTargetDeviceId = null
        consentIncludeAifDeviceKey = false
        acceptedIncludeAifDeviceKey = false
        migrationProviderIds = emptyList()
        migrationChunkBytes.clear()
        migrationChunkCounts.clear()
        migrationReceivedChunks.clear()
        expectedMigrationSections = emptySet()
        stateListener(RemoteConnectionState.IDLE)
    }

    private fun handleRemoteChatTasks(message: JsonObject) {
        val tasks = message["tasks"].let { it as? kotlinx.serialization.json.JsonArray } ?: return fail("Remote task list missing")
        onRemoteChatTasks?.invoke(tasks.mapNotNull { element ->
            val task = element as? JsonObject ?: return@mapNotNull null
            val taskId = task["taskId"]?.jsonPrimitive?.content ?: return@mapNotNull null
            RemoteChatTask(
                taskId = taskId,
                title = task["title"]?.jsonPrimitive?.content ?: "Remote conversation",
                updatedAt = task["updatedAt"]?.jsonPrimitive?.content?.toLongOrNull() ?: 0L,
                status = task["status"]?.jsonPrimitive?.content
            )
        })
    }

    private fun handleRemoteChatSnapshot(message: JsonObject) {
        val taskId = message["taskId"]?.jsonPrimitive?.content ?: return fail("Remote snapshot task missing")
        val snapshot = message["snapshot"] as? JsonObject ?: return fail("Remote snapshot missing")
        val messages = snapshot["messages"].let { it as? kotlinx.serialization.json.JsonArray } ?: return fail("Remote snapshot messages missing")
        onRemoteChatSnapshot?.invoke(taskId, messages.mapNotNull { element ->
            val item = element as? JsonObject ?: return@mapNotNull null
            val role = item["role"]?.jsonPrimitive?.content ?: return@mapNotNull null
            val content = item["content"]?.jsonPrimitive?.content ?: return@mapNotNull null
            RemoteChatMessage(
                id = item["id"]?.jsonPrimitive?.content,
                role = role,
                content = content,
                timestamp = item["timestamp"]?.jsonPrimitive?.content?.toLongOrNull() ?: 0L,
                thought = item["thought"]?.jsonPrimitive?.content
            )
        })
    }

    private fun handleManifest(message: JsonObject, notify: Boolean) {
        val manifest = message["manifest"]?.jsonObject ?: return fail("Migration manifest missing")
        val parsed = runCatching {
            SyncJson.decodeFromString<OortyDeviceMigrationManifest>(manifest.toString())
        }.getOrElse { return fail("Migration manifest invalid") }
        runCatching { OortyMigrationContract.validateManifest(parsed) }
            .onFailure { return fail(it.message ?: "Migration manifest invalid") }
        if (parsed.direction != OortyDeviceMigrationDirection.PC_TO_ANDROID) {
            return fail("Migration direction is not PC to Android")
        }
        if (expectedTargetDeviceId != null && parsed.target.deviceId != expectedTargetDeviceId) {
            return fail("Migration target does not match this Android device")
        }
        migrationManifestHash = message["manifestHash"]?.jsonPrimitive?.content.orEmpty()
        val computedManifestHash = CanonicalJson.sha256(
            SyncJson.parseToJsonElement(SyncJson.encodeToString(parsed))
        )
        if (computedManifestHash != migrationManifestHash) {
            return fail("Migration manifest hash does not match the received manifest")
        }
        migrationManifest = parsed
        migrationTransferId = parsed.transferId
        migrationChunkBytes.clear()
        migrationChunkCounts.clear()
        migrationReceivedChunks.clear()
        migrationProviderIds = message["providerIds"]
            ?.let { it as? kotlinx.serialization.json.JsonArray }
            ?.mapNotNull { element -> (element as? kotlinx.serialization.json.JsonPrimitive)?.content }
            ?: emptyList()
        expectedMigrationSections = parsed.sections.map { it.sectionId }.toSet()
        if (notify) onMigrationManifest?.invoke(parsed, migrationManifestHash)
    }

    private fun handleSectionChunk(message: JsonObject) {
        val chunkObject = message["chunk"]?.jsonObject ?: return fail("Migration chunk missing")
        val chunk = runCatching {
            SyncJson.decodeFromString<OortyEncryptedSectionChunk>(chunkObject.toString())
        }.getOrElse { return fail("Migration chunk invalid") }
        runCatching { OortyMigrationContract.validateFrame(chunk) }
            .onFailure { return fail(it.message ?: "Migration chunk invalid") }
        if (migrationTransferId.isBlank() || chunk.transferId != migrationTransferId) {
            return fail("Migration chunk transfer mismatch")
        }
        if (!expectedMigrationSections.contains(chunk.sectionId)) {
            return fail("Migration chunk section was not offered")
        }
        val crypto = migrationCrypto ?: return fail("Migration key unavailable")
        val context = OortyDeviceMigrationCrypto.contextFromDto(chunk, migrationManifestHash)
        val plaintext = runCatching {
            crypto.decrypt(
                OortyEncryptedFrame(
                    context,
                    Base64.getUrlDecoder().decode(chunk.nonce),
                    Base64.getUrlDecoder().decode(chunk.ciphertext),
                ),
                context,
            )
        }.getOrElse { return fail("Migration chunk authentication failed") }
        val section = chunk.sectionId
        val descriptor = migrationManifest?.sections?.firstOrNull { it.sectionId == section }
            ?: return fail("Migration section was not declared in the manifest")
        val chunks = migrationChunkBytes.getOrPut(section) { mutableMapOf() }
        val previous = chunks[chunk.chunkIndex]
        if (previous != null) {
            if (!previous.contentEquals(plaintext)) {
                return fail("Migration chunk duplicate is inconsistent")
            }
            return
        }
        val expectedCount = migrationChunkCounts[section]
        if (expectedCount != null && expectedCount != chunk.chunkCount) {
            return fail("Migration chunk count changed mid-transfer")
        }
        val aggregateBytes = chunks.values.sumOf { it.size } + plaintext.size
        if (aggregateBytes > descriptor.plaintextBytes ||
            aggregateBytes > OORTY_DEVICE_MIGRATION_LIMITS.maxPlaintextBytesPerSection
        ) {
            return fail("Migration section exceeds its declared size")
        }
        chunks[chunk.chunkIndex] = plaintext
        migrationChunkCounts[section] = chunk.chunkCount
        migrationReceivedChunks.getOrPut(section) { mutableSetOf() }.add(chunk.chunkIndex)
        emitMigrationSectionsIfComplete()
    }

    private fun emitMigrationSectionsIfComplete() {
        val complete = expectedMigrationSections.isNotEmpty() && expectedMigrationSections.all { section ->
            val count = migrationChunkCounts[section] ?: return@all false
            migrationReceivedChunks[section]?.size == count
        }
        if (!complete) return
        runCatching {
            fun sectionText(section: OortyDeviceMigrationSectionId): String {
                val descriptor = migrationManifest?.sections?.firstOrNull { it.sectionId == section }
                    ?: error("Migration section descriptor is missing")
                val chunks = migrationChunkBytes[section]
                    ?: error("Migration section chunks are missing")
                val ordered = (0 until (migrationChunkCounts[section] ?: 0)).joinToString("") { index ->
                    String(chunks[index] ?: ByteArray(0), Charsets.UTF_8)
                }
                if (ordered.toByteArray(Charsets.UTF_8).size.toLong() != descriptor.plaintextBytes) {
                    error("Migration section size mismatch: $section")
                }
                return ordered
            }
            fun verifySection(section: OortyDeviceMigrationSectionId, value: JsonElement, recordCount: Int) {
                val descriptor = migrationManifest?.sections?.firstOrNull { it.sectionId == section }
                    ?: error("Migration section descriptor is missing")
                if (CanonicalJson.sha256(value) != descriptor.sha256 || recordCount != descriptor.recordCount) {
                    error("Migration section integrity mismatch: $section")
                }
            }
            val chatsValue = SyncJson.parseToJsonElement(sectionText(OortyDeviceMigrationSectionId.CHATS))
            val chats = SyncJson.instance.decodeFromJsonElement<List<OortyPortableChatProjection>>(chatsValue)
            verifySection(OortyDeviceMigrationSectionId.CHATS, chatsValue, chats.size)
            val settingsValue = SyncJson.parseToJsonElement(sectionText(OortyDeviceMigrationSectionId.SETTINGS_NON_SECRET))
            val settings = SyncJson.instance.decodeFromJsonElement<OortyPortableSettingsProjection>(settingsValue)
            verifySection(OortyDeviceMigrationSectionId.SETTINGS_NON_SECRET, settingsValue, 1)
            val providersValue = SyncJson.parseToJsonElement(sectionText(OortyDeviceMigrationSectionId.PROVIDERS_NON_SECRET))
            val providers = SyncJson.instance.decodeFromJsonElement<List<OortyPortableProviderProjection>>(providersValue)
            verifySection(OortyDeviceMigrationSectionId.PROVIDERS_NON_SECRET, providersValue, providers.size)
            val secrets = if (expectedMigrationSections.contains(OortyDeviceMigrationSectionId.SECRETS_API_KEYS)) {
                val secretValue = SyncJson.parseToJsonElement(sectionText(OortyDeviceMigrationSectionId.SECRETS_API_KEYS))
                val secretSection = SyncJson.instance.decodeFromJsonElement<OortyPortableSecretSection>(secretValue)
                val descriptor = migrationManifest?.sections?.firstOrNull { it.sectionId == OortyDeviceMigrationSectionId.SECRETS_API_KEYS }
                if (CanonicalJson.sha256(secretValue) != descriptor?.sha256) error("Migration secret integrity mismatch")
                OortyMigrationContract.validateSecretSection(secretSection)
                if (acceptedIncludeAifDeviceKey) secretSection else secretSection.copy(aifDeviceKeyHex = null)
            } else {
                OortyPortableSecretSection()
            }
            onMigrationSections?.invoke(AndroidMigrationSections(chats, settings, providers, secrets))
            migrationChunkBytes.clear()
            migrationChunkCounts.clear()
            migrationReceivedChunks.clear()
        }.onFailure { fail(it.message ?: "Migration sections invalid") }
    }

    private fun fail(message: String) {
        stateListener(RemoteConnectionState.ERROR)
        eventListener(RemoteSyncEvent("error", buildJsonObject { put("message", JsonPrimitive(message)) }))
    }

    companion object {
        fun filterSecretSectionForConsent(
            secrets: OortyPortableSecretSection,
            includeApiKeys: Boolean,
            includeAifDeviceKey: Boolean
        ): OortyPortableSecretSection = OortyPortableSecretSection(
            apiKeys = if (includeApiKeys) secrets.apiKeys else emptyMap(),
            aifDeviceKeyHex = if (includeAifDeviceKey) secrets.aifDeviceKeyHex else null
        )
    }
}
