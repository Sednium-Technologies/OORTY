package oorty.sednium.app.sync

import java.net.URI
import java.time.Instant
import java.util.UUID
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

const val OORTY_DEVICE_MIGRATION_PROTOCOL = "oorty.device-migration"
const val OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION = 1

object OORTY_DEVICE_MIGRATION_LIMITS {
    const val maxTransferableSections = 4
    const val maxRecordsPerSection = 10_000
    const val maxPlaintextBytesPerSection = 64 * 1024 * 1024
    const val maxMessagesPerChat = 10_000
    const val maxMessageTextBytes = 1024 * 1024
    const val maxReasoningBytes = 256 * 1024
    const val maxPrompts = 100
    const val maxPromptBytes = 64 * 1024
    const val maxProviders = 200
    const val maxModelsPerProvider = 500
    const val maxCitationsPerMessage = 32
    const val maxApiKeyConsentProviders = 200

    // 传输层必须先于反序列化拒绝异常帧；这些上限是 v1 的 fail-closed 默认值。
    const val maxChunkCount = 4_096
    const val maxFramePlaintextBytes = 1024 * 1024
    const val nonceBytes = 12
    const val gcmTagBytes = 16
    const val maxFrameCiphertextBytes = maxFramePlaintextBytes + gcmTagBytes
}

val OORTY_DEVICE_MIGRATION_SECTION_KINDS: List<String> = listOf(
    "manifest",
    "settings.nonSecret",
    "providers.nonSecret",
    "chats",
    "secrets.apiKeys",
    "blobs"
)

@Serializable
enum class OortyDeviceMigrationDirection(val wireValue: String) {
    @SerialName("pc-to-android")
    PC_TO_ANDROID("pc-to-android"),

    @SerialName("android-to-pc")
    ANDROID_TO_PC("android-to-pc")
}

@Serializable
enum class OortyDeviceMigrationSectionId(val wireValue: String) {
    @SerialName("manifest")
    MANIFEST("manifest"),

    @SerialName("settings.nonSecret")
    SETTINGS_NON_SECRET("settings.nonSecret"),

    @SerialName("providers.nonSecret")
    PROVIDERS_NON_SECRET("providers.nonSecret"),

    @SerialName("chats")
    CHATS("chats"),

    @SerialName("secrets.apiKeys")
    SECRETS_API_KEYS("secrets.apiKeys"),

    @SerialName("blobs")
    BLOBS("blobs")
}

@Serializable
data class OortyDeviceMigrationDevice(
    val deviceId: String,
    val appVersion: String
)

@Serializable
data class OortyDeviceMigrationSectionDescriptor(
    val sectionId: OortyDeviceMigrationSectionId,
    val recordCount: Int,
    val plaintextBytes: Long,
    val sha256: String
) {
    constructor(
        sectionId: String,
        recordCount: Int,
        plaintextBytes: Long,
        sha256: String
    ) : this(parseSectionId(sectionId), recordCount, plaintextBytes, sha256)
}

@Serializable
data class OortyDeviceMigrationExclusions(
    val rawPersistence: Boolean = true,
    val workspacePaths: Boolean = true,
    val oauthSessions: Boolean = true,
    val mcpPluginSecrets: Boolean = true,
    val localFilesAndUris: Boolean = true,
    val runtimeState: Boolean = true
)

@Serializable
enum class OortyConflictPolicyValue(val wireValue: String) {
    @SerialName("stable-id-merge")
    STABLE_ID_MERGE("stable-id-merge"),

    @SerialName("field-level-merge")
    FIELD_LEVEL_MERGE("field-level-merge"),

    @SerialName("destination-wins")
    DESTINATION_WINS("destination-wins")
}

@Serializable
data class OortyDeviceMigrationConflictPolicy(
    val chats: OortyConflictPolicyValue = OortyConflictPolicyValue.STABLE_ID_MERGE,
    val settings: OortyConflictPolicyValue = OortyConflictPolicyValue.FIELD_LEVEL_MERGE,
    val secrets: OortyConflictPolicyValue = OortyConflictPolicyValue.DESTINATION_WINS
)

@Serializable
data class OortyDeviceMigrationManifest(
    val protocol: String = OORTY_DEVICE_MIGRATION_PROTOCOL,
    val protocolVersion: Int = OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION,
    val transferId: String,
    val direction: OortyDeviceMigrationDirection,
    val source: OortyDeviceMigrationDevice,
    val target: OortyDeviceMigrationDevice,
    val createdAt: String,
    val sections: List<OortyDeviceMigrationSectionDescriptor>,
    val exclusions: OortyDeviceMigrationExclusions,
    val conflictPolicy: OortyDeviceMigrationConflictPolicy
)

@Serializable
enum class ApiKeyConsentStatus {
    @SerialName("not-requested")
    NOT_REQUESTED,

    @SerialName("granted")
    GRANTED
}

@Serializable
data class OortyApiKeyConsent(
    val status: ApiKeyConsentStatus,
    val providerIds: List<String> = emptyList(),
    val grantedAt: String? = null,
    val includeAifDeviceKey: Boolean = false
)

@Serializable
data class OortyDeviceMigrationConsent(
    val protocol: String = OORTY_DEVICE_MIGRATION_PROTOCOL,
    val protocolVersion: Int = OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION,
    val transferId: String,
    val sourceDeviceId: String,
    val targetDeviceId: String,
    val manifestSha256: String,
    val selectedSectionIds: List<OortyDeviceMigrationSectionId>,
    val apiKeys: OortyApiKeyConsent,
    val grantedAt: String,
    val expiresAt: String
) {
    constructor(
        transferId: String,
        sourceDeviceId: String,
        targetDeviceId: String,
        manifestSha256: String,
        selectedSectionIds: List<String>,
        apiKeys: OortyApiKeyConsent,
        grantedAt: String,
        expiresAt: String
    ) : this(
        OORTY_DEVICE_MIGRATION_PROTOCOL,
        OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION,
        transferId,
        sourceDeviceId,
        targetDeviceId,
        manifestSha256,
        selectedSectionIds.map(::parseSectionId),
        apiKeys,
        grantedAt,
        expiresAt
    )
}

@Serializable
enum class OortyConflictResolutionStatus(val wireValue: String) {
    @SerialName("pending")
    PENDING("pending"),

    @SerialName("destination-kept")
    DESTINATION_KEPT("destination-kept"),

    @SerialName("source-replaced")
    SOURCE_REPLACED("source-replaced"),

    @SerialName("conflict-copy-created")
    CONFLICT_COPY_CREATED("conflict-copy-created")
}

@Serializable
data class OortyConflictResolution(
    val status: OortyConflictResolutionStatus,
    val resolvedAt: String? = null,
    val conflictRecordId: String? = null
)

@Serializable
data class OortyDeviceMigrationConflictRecord(
    val conflictId: String,
    val originDeviceId: String,
    val transferId: String,
    val sectionId: OortyDeviceMigrationSectionId,
    val recordId: String,
    val existingContentHash: String,
    val incomingContentHash: String,
    val detectedAt: String,
    val resolution: OortyConflictResolution
) {
    constructor(
        conflictId: String,
        originDeviceId: String,
        transferId: String,
        sectionId: String,
        recordId: String,
        existingContentHash: String,
        incomingContentHash: String,
        detectedAt: String,
        resolution: OortyConflictResolution
    ) : this(
        conflictId,
        originDeviceId,
        transferId,
        parseSectionId(sectionId),
        recordId,
        existingContentHash,
        incomingContentHash,
        detectedAt,
        resolution
    )
}

@Serializable
enum class OortyReceiptOutcome(val wireValue: String) {
    @SerialName("imported")
    IMPORTED("imported"),

    @SerialName("identical")
    IDENTICAL("identical"),

    @SerialName("conflict-copy")
    CONFLICT_COPY("conflict-copy")
}

@Serializable
data class OortyDeviceMigrationReceiptRecord(
    val originDeviceId: String,
    val transferId: String,
    val sectionId: OortyDeviceMigrationSectionId,
    val recordId: String,
    val contentHash: String,
    val outcome: OortyReceiptOutcome,
    val committedAt: String,
    val conflictId: String? = null
) {
    constructor(
        originDeviceId: String,
        transferId: String,
        sectionId: String,
        recordId: String,
        contentHash: String,
        outcome: OortyReceiptOutcome,
        committedAt: String,
        conflictId: String? = null
    ) : this(
        originDeviceId,
        transferId,
        parseSectionId(sectionId),
        recordId,
        contentHash,
        outcome,
        committedAt,
        conflictId
    )
}

@Serializable
data class OortyPortableCitation(
    val title: String,
    val url: String
)

@Serializable
data class OortyPortableForkReference(
    val conversationId: String,
    val messageId: String
)

@Serializable
enum class OortyPortableRole(val wireValue: String) {
    @SerialName("user")
    USER("user"),

    @SerialName("assistant")
    ASSISTANT("assistant"),

    @SerialName("system")
    SYSTEM("system")
}

@Serializable
data class OortyPortableChatMessage(
    val messageId: String,
    val conversationId: String,
    val sequence: Int,
    val role: OortyPortableRole,
    val text: String,
    val createdAt: String,
    val providerLabel: String? = null,
    val modelLabel: String? = null,
    val citations: List<OortyPortableCitation>? = null,
    val reasoning: String? = null,
    val forkedFrom: OortyPortableForkReference? = null
)

@Serializable
data class OortyPortableChatProjection(
    val conversationId: String,
    val title: String,
    val createdAt: String,
    val updatedAt: String,
    val messages: List<OortyPortableChatMessage>
)

@Serializable
enum class OortyPortableTheme(val wireValue: String) {
    @SerialName("system")
    SYSTEM("system"),

    @SerialName("light")
    LIGHT("light"),

    @SerialName("dark")
    DARK("dark")
}

@Serializable
data class OortyPortablePrompt(
    val id: String,
    val name: String,
    val content: String
)

@Serializable
data class OortyPortableGenerationDefaults(
    val temperature: Double? = null,
    val topP: Double? = null,
    val maxOutputTokens: Int? = null
)

@Serializable
enum class OortyPortableDensity(val wireValue: String) {
    @SerialName("comfortable")
    COMFORTABLE("comfortable"),

    @SerialName("compact")
    COMPACT("compact")
}

@Serializable
data class OortyPortableDisplayPreferences(
    val density: OortyPortableDensity? = null,
    val showTimestamps: Boolean? = null,
    val showReasoning: Boolean? = null
)

@Serializable
data class OortyPortableHistoryPreferences(
    // JsonElement keeps the contract's string-or-integer union without creating a secret/raw-settings escape hatch.
    val retentionDays: JsonElement? = null,
    val maxConversations: Int? = null
)

@Serializable
data class OortyPortableFeatureFlags(
    val streamingResponses: Boolean? = null,
    val showReasoning: Boolean? = null,
    val showTokenUsage: Boolean? = null,
    val reducedMotion: Boolean? = null
)

@Serializable
data class OortyPortableSettingsProjection(
    val theme: OortyPortableTheme? = null,
    val locale: String? = null,
    val prompts: List<OortyPortablePrompt>? = null,
    val generationDefaults: OortyPortableGenerationDefaults? = null,
    val displayPreferences: OortyPortableDisplayPreferences? = null,
    val historyPreferences: OortyPortableHistoryPreferences? = null,
    val featureFlags: OortyPortableFeatureFlags? = null
)

@Serializable
data class OortyPortableProviderModel(
    val modelId: String,
    val displayName: String? = null,
    val contextWindow: Int? = null
)

@Serializable
data class OortyPortableProviderProjection(
    val providerId: String,
    val displayName: String,
    val endpointUrl: String,
    val enabled: Boolean,
    val models: List<OortyPortableProviderModel> = emptyList(),
    val nonSecretOptions: Map<String, JsonElement>? = null
)

@Serializable
data class OortyPortableSecretSection(
    val apiKeys: Map<String, String> = emptyMap(),
    val aifDeviceKeyHex: String? = null
)

@Serializable
data class OortyRelayPairingInfo(
    val url: String,
    val roomId: String,
    val token: String
)

@Serializable
data class OortyPairingPayload(
    val protocol: String,
    val version: Int,
    val path: String,
    val invitationId: String,
    val serviceId: String,
    val host: String,
    val hosts: List<String> = emptyList(),
    val port: Int,
    val secret: String,
    val fingerprint: String? = null,
    val relay: OortyRelayPairingInfo? = null,
    val expiresAt: Long
)

/** Strict wire envelope for one encrypted section chunk. */
@Serializable
data class OortyEncryptedSectionChunk(
    val protocol: String = OORTY_DEVICE_MIGRATION_PROTOCOL,
    val protocolVersion: Int = OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION,
    val transferId: String,
    val direction: OortyDeviceMigrationDirection,
    val type: String = "encrypted-section-chunk",
    val sectionId: OortyDeviceMigrationSectionId,
    val chunkIndex: Int,
    val chunkCount: Int,
    val nonce: String,
    val ciphertext: String
)

class OortyMigrationContractException(message: String) : IllegalArgumentException(message)

private val uuidPattern = Regex(
    "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
)
private val sha256Pattern = Regex("^[0-9a-f]{64}$")
private val providerIdPattern = Regex("^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
private val localePattern = Regex("^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")

private fun parseSectionId(value: String): OortyDeviceMigrationSectionId =
    OortyDeviceMigrationSectionId.entries.firstOrNull { it.wireValue == value }
        ?: throw OortyMigrationContractException("unknown section kind: $value")

private fun requireUuid(value: String, field: String) {
    if (!uuidPattern.matches(value)) throw OortyMigrationContractException("$field must be a UUID")
    try {
        UUID.fromString(value)
    } catch (_: IllegalArgumentException) {
        throw OortyMigrationContractException("$field must be a UUID")
    }
}

private fun requireTimestamp(value: String, field: String): Instant {
    return try {
        Instant.parse(value)
    } catch (_: Exception) {
        throw OortyMigrationContractException("$field must be an ISO-8601 timestamp")
    }
}

private fun requireSha256(value: String, field: String) {
    if (!sha256Pattern.matches(value)) {
        throw OortyMigrationContractException("$field must be lowercase SHA-256 hex")
    }
}

private fun requireNonBlank(value: String, maxChars: Int, field: String) {
    if (value.isBlank() || value.length > maxChars) {
        throw OortyMigrationContractException("$field is blank or too long")
    }
}

private fun requireUtf8Bytes(value: String, maxBytes: Int, field: String) {
    if (value.toByteArray(Charsets.UTF_8).size > maxBytes) {
        throw OortyMigrationContractException("$field exceeds $maxBytes UTF-8 bytes")
    }
}

private fun isCredentialName(value: String): Boolean {
    val normalized = value.lowercase().filter { it.isLetterOrDigit() }
    return normalized == "headers" ||
        normalized.contains("apikey") ||
        normalized.contains("accesstoken") ||
        normalized.contains("refreshtoken") ||
        normalized.contains("authorization") ||
        normalized.contains("credential") ||
        normalized.contains("password") ||
        normalized.contains("privatekey") ||
        normalized.contains("secret") ||
        normalized.contains("cookie") ||
        normalized == "token"
}

private fun validateEndpoint(value: String, field: String) {
    val uri = try {
        URI(value)
    } catch (_: Exception) {
        throw OortyMigrationContractException("$field is not a valid URL")
    }
    if (uri.scheme?.lowercase() !in setOf("http", "https")) {
        throw OortyMigrationContractException("$field must use HTTP(S)")
    }
    if (uri.userInfo != null) throw OortyMigrationContractException("$field must not contain userinfo")
    val queryKeys = uri.rawQuery.orEmpty().split('&').mapNotNull { part ->
        part.substringBefore('=').takeIf { it.isNotEmpty() }
    }
    if (queryKeys.any(::isCredentialName)) {
        throw OortyMigrationContractException("$field contains a credential-like query parameter")
    }
}

private fun requireSectionId(sectionId: OortyDeviceMigrationSectionId, allowSecret: Boolean = false) {
    if (sectionId == OortyDeviceMigrationSectionId.MANIFEST || sectionId == OortyDeviceMigrationSectionId.BLOBS) {
        throw OortyMigrationContractException("section is metadata/reserved in v1")
    }
    if (!allowSecret && sectionId == OortyDeviceMigrationSectionId.SECRETS_API_KEYS) {
        throw OortyMigrationContractException("secret section requires explicit consent")
    }
}

private fun validateHash(value: String, field: String) = requireSha256(value, field)

private fun validateProviderId(value: String) {
    if (!providerIdPattern.matches(value)) {
        throw OortyMigrationContractException("invalid provider id")
    }
}

private fun validateScalarOptions(options: Map<String, JsonElement>?) {
    options?.forEach { (key, value) ->
        if (key.isBlank() || key.length > 64 || isCredentialName(key)) {
            throw OortyMigrationContractException("credential-like provider option is not portable")
        }
        if (value !is JsonPrimitive || value is JsonNull && value !is JsonPrimitive) {
            throw OortyMigrationContractException("provider option must be a scalar JSON value")
        }
    }
}

object OortyMigrationContract {
    fun validateManifest(manifest: OortyDeviceMigrationManifest) {
        if (manifest.protocol != OORTY_DEVICE_MIGRATION_PROTOCOL) {
            throw OortyMigrationContractException("unknown migration protocol")
        }
        if (manifest.protocolVersion != OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION) {
            throw OortyMigrationContractException("unknown migration protocol version")
        }
        requireUuid(manifest.transferId, "transferId")
        requireNonBlank(manifest.source.deviceId, 128, "source.deviceId")
        requireNonBlank(manifest.target.deviceId, 128, "target.deviceId")
        requireNonBlank(manifest.source.appVersion, 64, "source.appVersion")
        requireNonBlank(manifest.target.appVersion, 64, "target.appVersion")
        requireTimestamp(manifest.createdAt, "createdAt")
        if (manifest.sections.isEmpty() || manifest.sections.size > OORTY_DEVICE_MIGRATION_LIMITS.maxTransferableSections) {
            throw OortyMigrationContractException("invalid transferable section count")
        }
        val ids = manifest.sections.map { it.sectionId }
        if (ids.toSet().size != ids.size) throw OortyMigrationContractException("duplicate section descriptor")
        manifest.sections.forEach { descriptor ->
            requireSectionId(descriptor.sectionId, allowSecret = true)
            if (descriptor.recordCount < 0 || descriptor.recordCount > OORTY_DEVICE_MIGRATION_LIMITS.maxRecordsPerSection) {
                throw OortyMigrationContractException("section record count out of bounds")
            }
            if (descriptor.plaintextBytes < 0 || descriptor.plaintextBytes > OORTY_DEVICE_MIGRATION_LIMITS.maxPlaintextBytesPerSection) {
                throw OortyMigrationContractException("section plaintext size out of bounds")
            }
            validateHash(descriptor.sha256, "section.sha256")
        }
        val exclusions = manifest.exclusions
        if (!listOf(
                exclusions.rawPersistence,
                exclusions.workspacePaths,
                exclusions.oauthSessions,
                exclusions.mcpPluginSecrets,
                exclusions.localFilesAndUris,
                exclusions.runtimeState
            ).all { it }
        ) throw OortyMigrationContractException("v1 exclusions must remain enabled")
        if (manifest.conflictPolicy.chats != OortyConflictPolicyValue.STABLE_ID_MERGE ||
            manifest.conflictPolicy.settings != OortyConflictPolicyValue.FIELD_LEVEL_MERGE ||
            manifest.conflictPolicy.secrets != OortyConflictPolicyValue.DESTINATION_WINS
        ) throw OortyMigrationContractException("invalid v1 conflict policy")
    }

    fun validateConsent(consent: OortyDeviceMigrationConsent) {
        if (consent.protocol != OORTY_DEVICE_MIGRATION_PROTOCOL || consent.protocolVersion != OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION) {
            throw OortyMigrationContractException("unknown migration consent version")
        }
        requireUuid(consent.transferId, "consent.transferId")
        requireNonBlank(consent.sourceDeviceId, 128, "sourceDeviceId")
        requireNonBlank(consent.targetDeviceId, 128, "targetDeviceId")
        validateHash(consent.manifestSha256, "manifestSha256")
        if (consent.selectedSectionIds.isEmpty() || consent.selectedSectionIds.size > OORTY_DEVICE_MIGRATION_LIMITS.maxTransferableSections - 1) {
            throw OortyMigrationContractException("invalid consent section selection")
        }
        if (consent.selectedSectionIds.toSet().size != consent.selectedSectionIds.size) {
            throw OortyMigrationContractException("duplicate consent section")
        }
        consent.selectedSectionIds.forEach { requireSectionId(it) }
        val granted = requireTimestamp(consent.grantedAt, "grantedAt")
        val expires = requireTimestamp(consent.expiresAt, "expiresAt")
        if (expires <= granted) throw OortyMigrationContractException("consent expiry must follow grant")
        if (consent.apiKeys.providerIds.size > OORTY_DEVICE_MIGRATION_LIMITS.maxApiKeyConsentProviders ||
            consent.apiKeys.providerIds.toSet().size != consent.apiKeys.providerIds.size
        ) throw OortyMigrationContractException("invalid API-key provider scope")
        consent.apiKeys.providerIds.forEach(::validateProviderId)
        when (consent.apiKeys.status) {
            ApiKeyConsentStatus.NOT_REQUESTED ->
                if (consent.apiKeys.providerIds.isNotEmpty() ||
                    consent.apiKeys.grantedAt != null ||
                    consent.apiKeys.includeAifDeviceKey
                ) {
                    throw OortyMigrationContractException("not-requested API keys must not carry grant metadata")
                }
            ApiKeyConsentStatus.GRANTED ->
                if ((consent.apiKeys.providerIds.isEmpty() && !consent.apiKeys.includeAifDeviceKey) ||
                    consent.apiKeys.grantedAt == null
                ) {
                    throw OortyMigrationContractException("granted API keys require provider scope or AIF key consent and timestamp")
                }
        }
    }

    fun validateAifDeviceKeyHex(hex: String) {
        val clean = hex.trim()
        if (clean.length != 64 || !clean.all { it in "0123456789abcdefABCDEF" }) {
            throw OortyMigrationContractException("aif_device.key must be 64 hex chars (32 bytes)")
        }
    }

    fun validateSecretSection(secrets: OortyPortableSecretSection) {
        secrets.aifDeviceKeyHex?.let { validateAifDeviceKeyHex(it) }
    }

    fun validateConflict(conflict: OortyDeviceMigrationConflictRecord) {
        requireUuid(conflict.conflictId, "conflictId")
        requireNonBlank(conflict.originDeviceId, 128, "originDeviceId")
        requireUuid(conflict.transferId, "transferId")
        requireSectionId(conflict.sectionId, allowSecret = true)
        requireNonBlank(conflict.recordId, 256, "recordId")
        validateHash(conflict.existingContentHash, "existingContentHash")
        validateHash(conflict.incomingContentHash, "incomingContentHash")
        if (conflict.existingContentHash == conflict.incomingContentHash) {
            throw OortyMigrationContractException("conflict hashes must differ")
        }
        requireTimestamp(conflict.detectedAt, "detectedAt")
        if (conflict.resolution.status == OortyConflictResolutionStatus.PENDING && conflict.resolution.resolvedAt != null) {
            throw OortyMigrationContractException("pending conflict cannot be resolved")
        }
        if (conflict.resolution.status != OortyConflictResolutionStatus.PENDING && conflict.resolution.resolvedAt == null) {
            throw OortyMigrationContractException("resolved conflict requires timestamp")
        }
        if (conflict.resolution.status == OortyConflictResolutionStatus.CONFLICT_COPY_CREATED &&
            conflict.resolution.conflictRecordId.isNullOrBlank()
        ) throw OortyMigrationContractException("conflict copy requires record id")
        if (conflict.resolution.conflictRecordId != null) requireUuid(conflict.resolution.conflictRecordId, "conflictRecordId")
    }

    fun validateReceipt(receipt: OortyDeviceMigrationReceiptRecord) {
        requireNonBlank(receipt.originDeviceId, 128, "originDeviceId")
        requireUuid(receipt.transferId, "transferId")
        requireSectionId(receipt.sectionId, allowSecret = true)
        requireNonBlank(receipt.recordId, 256, "recordId")
        validateHash(receipt.contentHash, "contentHash")
        requireTimestamp(receipt.committedAt, "committedAt")
        if (receipt.outcome == OortyReceiptOutcome.CONFLICT_COPY && receipt.conflictId.isNullOrBlank()) {
            throw OortyMigrationContractException("conflict-copy receipt requires conflict id")
        }
        if (receipt.outcome != OortyReceiptOutcome.CONFLICT_COPY && receipt.conflictId != null) {
            throw OortyMigrationContractException("only conflict-copy receipts may include conflict id")
        }
        receipt.conflictId?.let { requireUuid(it, "conflictId") }
    }

    fun validateChat(chat: OortyPortableChatProjection) {
        requireUuid(chat.conversationId, "conversationId")
        requireNonBlank(chat.title, 512, "title")
        requireTimestamp(chat.createdAt, "createdAt")
        requireTimestamp(chat.updatedAt, "updatedAt")
        if (chat.messages.isEmpty() || chat.messages.size > OORTY_DEVICE_MIGRATION_LIMITS.maxMessagesPerChat) {
            throw OortyMigrationContractException("invalid chat message count")
        }
        val ids = chat.messages.map { it.messageId }
        if (ids.toSet().size != ids.size) throw OortyMigrationContractException("duplicate message id")
        chat.messages.forEachIndexed { index, message ->
            requireUuid(message.messageId, "messageId")
            if (message.conversationId != chat.conversationId) {
                throw OortyMigrationContractException("message conversation id does not match chat")
            }
            if (message.sequence < 0 || (index > 0 && message.sequence <= chat.messages[index - 1].sequence)) {
                throw OortyMigrationContractException("message sequence is not increasing")
            }
            requireUtf8Bytes(message.text, OORTY_DEVICE_MIGRATION_LIMITS.maxMessageTextBytes, "message.text")
            requireTimestamp(message.createdAt, "message.createdAt")
            message.providerLabel?.let { requireNonBlank(it, 128, "providerLabel") }
            message.modelLabel?.let { requireNonBlank(it, 256, "modelLabel") }
            if ((message.citations?.size ?: 0) > OORTY_DEVICE_MIGRATION_LIMITS.maxCitationsPerMessage) {
                throw OortyMigrationContractException("too many citations")
            }
            message.citations.orEmpty().forEach { citation ->
                requireNonBlank(citation.title, 512, "citation.title")
                if (citation.url.length > 2048) throw OortyMigrationContractException("citation URL is too long")
                validateEndpoint(citation.url, "citation.url")
            }
            message.reasoning?.let { requireUtf8Bytes(it, OORTY_DEVICE_MIGRATION_LIMITS.maxReasoningBytes, "message.reasoning") }
            message.forkedFrom?.let {
                requireUuid(it.conversationId, "forkedFrom.conversationId")
                requireUuid(it.messageId, "forkedFrom.messageId")
                if (it.conversationId == chat.conversationId && it.messageId == message.messageId) {
                    throw OortyMigrationContractException("message cannot fork from itself")
                }
            }
        }
    }

    fun validateSettings(settings: OortyPortableSettingsProjection) {
        settings.locale?.let {
            if (it.length !in 2..35 || !localePattern.matches(it)) throw OortyMigrationContractException("invalid locale")
        }
        settings.prompts.orEmpty().let { prompts ->
            if (prompts.size > OORTY_DEVICE_MIGRATION_LIMITS.maxPrompts) throw OortyMigrationContractException("too many prompts")
            if (prompts.map { it.id }.toSet().size != prompts.size) throw OortyMigrationContractException("duplicate prompt id")
            prompts.forEach {
                requireUuid(it.id, "prompt.id")
                requireNonBlank(it.name, 256, "prompt.name")
                requireUtf8Bytes(it.content, OORTY_DEVICE_MIGRATION_LIMITS.maxPromptBytes, "prompt.content")
            }
        }
        settings.generationDefaults?.let {
            it.temperature?.let { value -> if (!value.isFinite() || value !in 0.0..2.0) throw OortyMigrationContractException("temperature out of bounds") }
            it.topP?.let { value -> if (!value.isFinite() || value !in 0.0..1.0) throw OortyMigrationContractException("topP out of bounds") }
            it.maxOutputTokens?.let { value -> if (value <= 0 || value > 1_000_000) throw OortyMigrationContractException("maxOutputTokens out of bounds") }
        }
        settings.historyPreferences?.retentionDays?.let { value ->
            val valid = (value is JsonPrimitive && value.isString && value.content == "all") ||
                (value is JsonPrimitive && !value.isString && value.intOrNull in 1..3650)
            if (!valid) throw OortyMigrationContractException("retentionDays out of bounds")
        }
        settings.historyPreferences?.maxConversations?.let { if (it <= 0 || it > 100_000) throw OortyMigrationContractException("maxConversations out of bounds") }
    }

    fun validateProvider(provider: OortyPortableProviderProjection) {
        validateProviderId(provider.providerId)
        requireNonBlank(provider.displayName, 256, "provider.displayName")
        if (provider.endpointUrl.length > 2048) throw OortyMigrationContractException("provider endpoint is too long")
        validateEndpoint(provider.endpointUrl, "provider.endpointUrl")
        if (provider.models.size > OORTY_DEVICE_MIGRATION_LIMITS.maxModelsPerProvider) {
            throw OortyMigrationContractException("too many provider models")
        }
        provider.models.forEach { model ->
            requireNonBlank(model.modelId, 256, "model.modelId")
            model.displayName?.let { requireNonBlank(it, 256, "model.displayName") }
            model.contextWindow?.let { if (it <= 0 || it > 100_000_000) throw OortyMigrationContractException("model context window out of bounds") }
        }
        validateScalarOptions(provider.nonSecretOptions)
    }

    fun validatePairingPayload(payload: OortyPairingPayload, nowMillis: Long = System.currentTimeMillis()) {
        if (payload.protocol != "oorty-sync" || (payload.version != 1 && payload.version != 2)) {
            throw OortyMigrationContractException("unknown pairing protocol")
        }
        if (payload.path != "/oorty-sync/v1") throw OortyMigrationContractException("invalid pairing path")
        requireNonBlank(payload.invitationId, 128, "invitationId")
        requireNonBlank(payload.serviceId, 128, "serviceId")
        requireNonBlank(payload.host, 255, "host")
        if (payload.port !in 1..65535) throw OortyMigrationContractException("invalid pairing port")
        if (payload.expiresAt <= nowMillis) throw OortyMigrationContractException("pairing invitation expired")
        if (decodeBase64Url(payload.secret).size != 32) throw OortyMigrationContractException("invalid pairing secret")
        payload.relay?.let { relay ->
            val uri = runCatching { java.net.URI(relay.url) }.getOrNull()
                ?: throw OortyMigrationContractException("invalid relay URL")
            if (uri.scheme != "ws" && uri.scheme != "wss") {
                throw OortyMigrationContractException("invalid relay URL scheme")
            }
            if (uri.host.isNullOrBlank() || uri.rawQuery != null || uri.rawFragment != null) {
                throw OortyMigrationContractException("invalid relay URL")
            }
            if (uri.scheme == "ws" && !isPrivateRelayHost(uri.host)) {
                throw OortyMigrationContractException("public relay must use wss")
            }
            if (!Regex("^[A-Za-z0-9_-]{16,128}$").matches(relay.roomId)) {
                throw OortyMigrationContractException("invalid relay room")
            }
            if (!Regex("^[A-Za-z0-9_-]{32,256}$").matches(relay.token)) {
                throw OortyMigrationContractException("invalid relay token")
            }
        }
    }

    private fun isPrivateRelayHost(host: String): Boolean {
        if (host == "localhost" || host == "127.0.0.1" || host == "::1") return true
        if (host.startsWith("10.") || host.startsWith("192.168.")) return true
        val parts = host.split('.')
        if (parts.size == 4 && parts[0] == "172") {
            val second = parts[1].toIntOrNull() ?: return false
            return second in 16..31
        }
        return false
    }

    fun validateFrame(frame: OortyEncryptedSectionChunk) {
        if (frame.protocol != OORTY_DEVICE_MIGRATION_PROTOCOL || frame.protocolVersion != OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION) {
            throw OortyMigrationContractException("unknown encrypted frame version")
        }
        if (frame.type != "encrypted-section-chunk") throw OortyMigrationContractException("unknown frame type")
        requireUuid(frame.transferId, "frame.transferId")
        requireSectionId(frame.sectionId, allowSecret = true)
        if (frame.chunkCount !in 1..OORTY_DEVICE_MIGRATION_LIMITS.maxChunkCount) {
            throw OortyMigrationContractException("chunk count out of bounds")
        }
        if (frame.chunkIndex !in 0 until frame.chunkCount) {
            throw OortyMigrationContractException("chunk index out of bounds")
        }
        val nonce = decodeBase64Url(frame.nonce)
        if (nonce.size != OORTY_DEVICE_MIGRATION_LIMITS.nonceBytes) throw OortyMigrationContractException("invalid GCM nonce size")
        val ciphertext = decodeBase64Url(frame.ciphertext)
        if (ciphertext.size < OORTY_DEVICE_MIGRATION_LIMITS.gcmTagBytes || ciphertext.size > OORTY_DEVICE_MIGRATION_LIMITS.maxFrameCiphertextBytes) {
            throw OortyMigrationContractException("ciphertext frame out of bounds")
        }
    }
}

private fun decodeBase64Url(value: String): ByteArray {
    if (value.isEmpty() || value.any { !(it.isLetterOrDigit() || it == '-' || it == '_' || it == '=') }) {
        throw OortyMigrationContractException("invalid base64url value")
    }
    return try {
        java.util.Base64.getUrlDecoder().decode(value)
    } catch (_: IllegalArgumentException) {
        throw OortyMigrationContractException("invalid base64url value")
    }
}
