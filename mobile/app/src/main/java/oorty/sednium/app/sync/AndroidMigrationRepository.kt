package oorty.sednium.app.sync

import kotlinx.serialization.Serializable
import java.time.Instant
import java.util.UUID
import oorty.sednium.app.StorageHelper
import oorty.sednium.app.aif.DeviceAifKeyStore
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.AppTheme
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.ChatSession
import oorty.sednium.app.model.Citation
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.PROVIDER_CONFIG
import oorty.sednium.app.model.Role

interface MigrationLocalStore {
    suspend fun readSettings(): AppSettings
    suspend fun readChats(): List<ChatSession>
    suspend fun writeSettings(settings: AppSettings)
    suspend fun writeChats(chats: List<ChatSession>)
}

@Serializable
data class AndroidMigrationSections(
    val chats: List<OortyPortableChatProjection>,
    val settings: OortyPortableSettingsProjection,
    val providers: List<OortyPortableProviderProjection>,
    val secrets: OortyPortableSecretSection = OortyPortableSecretSection()
)

data class AndroidMigrationImportResult(
    val importedChats: Int,
    val importedSettings: Boolean,
    val importedProviders: Int,
    val importedSecrets: Int,
    val conflicts: Int,
    val importedAifDeviceKey: Boolean = false
)

private fun uuidFor(value: String): String = UUID.nameUUIDFromBytes("oorty:$value".toByteArray()).toString()
private fun instant(value: String): Long = Instant.parse(value).toEpochMilli()

class AndroidMigrationRepository(
    private val store: MigrationLocalStore,
    private val aifKeyStore: DeviceAifKeyStore? = null
) {
    suspend fun export(includeAifDeviceKey: Boolean = false): AndroidMigrationSections {
        val settings = store.readSettings()
        val (portableSettings, secrets) = splitPortableSettings(settings)
        val aifKeyHex = if (includeAifDeviceKey) {
            aifKeyStore?.exportKeyHex()
        } else {
            null
        }
        return AndroidMigrationSections(
            chats = store.readChats().mapNotNull(::projectChat),
            settings = projectSettings(portableSettings),
            providers = projectProviders(settings),
            secrets = OortyPortableSecretSection(
                apiKeys = secrets.apiKeys,
                aifDeviceKeyHex = aifKeyHex
            )
        )
    }

    suspend fun import(
        sections: AndroidMigrationSections,
        includeSecrets: Boolean,
        includeAifDeviceKey: Boolean = false
    ): AndroidMigrationImportResult {
        sections.chats.forEach(OortyMigrationContract::validateChat)
        OortyMigrationContract.validateSettings(sections.settings)
        sections.providers.forEach(OortyMigrationContract::validateProvider)
        if (includeAifDeviceKey) {
            OortyMigrationContract.validateSecretSection(sections.secrets)
        }
        val existing = store.readChats()
        val merged = existing.toMutableList()
        var conflicts = 0
        var importedChats = 0
        for (portable in sections.chats) {
            val incoming = unprojectChat(portable)
            val index = merged.indexOfFirst { it.id == incoming.id }
            if (index < 0) {
                merged += incoming
                importedChats += 1
            } else if (merged[index] != incoming) {
                merged += incoming.copy(
                    id = uuidFor("${incoming.id}:conflict:${merged.size}"),
                    title = "${incoming.title} (conflict)"
                )
                conflicts += 1
                importedChats += 1
            }
        }
        if (importedChats > 0) store.writeChats(merged)

        val current = store.readSettings()
        val restoredSettings = restoreSettings(current, sections.settings, sections.secrets, includeSecrets)
        val importedSettings = restoredSettings != current
        if (importedSettings) store.writeSettings(restoredSettings)

        var importedAifKey = false
        if (includeAifDeviceKey) {
            val incomingHex = sections.secrets.aifDeviceKeyHex?.trim()
            if (!incomingHex.isNullOrBlank() && aifKeyStore != null) {
                aifKeyStore.importKeyHex(incomingHex)
                importedAifKey = true
            }
        }

        return AndroidMigrationImportResult(
            importedChats = importedChats,
            importedSettings = importedSettings,
            importedProviders = 0,
            importedSecrets = if (includeSecrets) sections.secrets.apiKeys.size else 0,
            conflicts = conflicts,
            importedAifDeviceKey = importedAifKey
        )
    }

    private fun projectChat(session: ChatSession): OortyPortableChatProjection? {
        val messages = session.messages.mapIndexedNotNull { index, message ->
            val role = when (message.role) {
                Role.USER -> OortyPortableRole.USER
                Role.MODEL -> OortyPortableRole.ASSISTANT
            }
            OortyPortableChatMessage(
                messageId = uuidFor("message:${session.id}:${message.id}"),
                conversationId = uuidFor("chat:${session.id}"),
                sequence = index,
                role = role,
                text = message.content,
                createdAt = Instant.ofEpochMilli(session.createdAt + index).toString(),
                modelLabel = message.modelName,
                reasoning = message.thought,
                citations = message.citations.map { OortyPortableCitation(it.title, it.url) }
            )
        }
        if (messages.isEmpty()) return null
        return OortyPortableChatProjection(
            conversationId = uuidFor("chat:${session.id}"),
            title = session.title,
            createdAt = Instant.ofEpochMilli(session.createdAt).toString(),
            updatedAt = Instant.ofEpochMilli(session.updatedAt).toString(),
            messages = messages
        )
    }

    private fun unprojectChat(portable: OortyPortableChatProjection): ChatSession {
        val messages = portable.messages.map { message ->
            ChatMessage(
                id = message.messageId,
                role = if (message.role == OortyPortableRole.USER) Role.USER else Role.MODEL,
                content = message.text,
                modelName = message.modelLabel,
                thought = message.reasoning,
                citations = message.citations.orEmpty().mapIndexed { index, citation ->
                    Citation(index + 1, citation.title, "", citation.url)
                }
            )
        }
        return ChatSession(
            id = portable.conversationId,
            title = portable.title,
            messages = messages,
            createdAt = instant(portable.createdAt),
            updatedAt = instant(portable.updatedAt),
            parentSessionId = null,
            forkedFromMessageId = null
        )
    }

    private fun projectSettings(settings: AppSettings): OortyPortableSettingsProjection = OortyPortableSettingsProjection(
        theme = when (settings.theme) {
            AppTheme.LIGHT -> OortyPortableTheme.LIGHT
            AppTheme.DARK -> OortyPortableTheme.DARK
        },
        prompts = listOf(
            OortyPortablePrompt(
                id = "00000000-0000-4000-8000-000000000000",
                name = "Quick prompt",
                content = settings.quickSystemInstruction
            )
        ),
        generationDefaults = OortyPortableGenerationDefaults(
            temperature = settings.temperature.toDouble(),
            topP = settings.topP.toDouble(),
            maxOutputTokens = settings.maxTokens
        )
    )

    private fun restoreSettings(
        current: AppSettings,
        portable: OortyPortableSettingsProjection,
        secrets: OortyPortableSecretSection,
        includeSecrets: Boolean
    ): AppSettings {
        val restored = current.copy(
            theme = when (portable.theme) {
                OortyPortableTheme.LIGHT -> AppTheme.LIGHT
                OortyPortableTheme.DARK -> AppTheme.DARK
                OortyPortableTheme.SYSTEM, null -> current.theme
            },
            quickSystemInstruction = portable.prompts?.firstOrNull()?.content ?: current.quickSystemInstruction,
            temperature = portable.generationDefaults?.temperature?.toFloat() ?: current.temperature,
            topP = portable.generationDefaults?.topP?.toFloat() ?: current.topP,
            maxTokens = portable.generationDefaults?.maxOutputTokens ?: current.maxTokens
        )
        val withSecrets = if (includeSecrets) {
            restored.copy(
                googleApiKey = restored.googleApiKey.ifBlank { secrets.apiKeys["google"].orEmpty() },
                openaiApiKey = restored.openaiApiKey.ifBlank { secrets.apiKeys["openai"].orEmpty() },
                anthropicApiKey = restored.anthropicApiKey.ifBlank { secrets.apiKeys["anthropic"].orEmpty() },
                xaiApiKey = restored.xaiApiKey.ifBlank { secrets.apiKeys["xai"].orEmpty() },
                groqApiKey = restored.groqApiKey.ifBlank { secrets.apiKeys["groq"].orEmpty() },
                openRouterApiKey = restored.openRouterApiKey.ifBlank { secrets.apiKeys["openRouter"].orEmpty() },
                nvidiaApiKey = restored.nvidiaApiKey.ifBlank { secrets.apiKeys["nvidia"].orEmpty() },
                rosetteApiKey = restored.rosetteApiKey.ifBlank { secrets.apiKeys["rosette"].orEmpty() },
                customApiKey = restored.customApiKey.ifBlank { secrets.apiKeys["custom"].orEmpty() }
            )
        } else restored
        return withSecrets
    }

    private fun projectProviders(settings: AppSettings): List<OortyPortableProviderProjection> {
        val provider = PROVIDER_CONFIG[settings.provider] ?: return emptyList()
        if (provider.defaultUrl.isBlank()) return emptyList()
        return listOf(
            OortyPortableProviderProjection(
                providerId = settings.provider.name,
                displayName = provider.displayName,
                endpointUrl = provider.defaultUrl,
                enabled = true,
                models = provider.popularModels.map { OortyPortableProviderModel(it.id, it.label) }
            )
        )
    }
}

class StorageHelperMigrationStore(
    private val storage: StorageHelper
) : MigrationLocalStore {
    override suspend fun readSettings(): AppSettings = storage.loadSettings()
    override suspend fun readChats(): List<ChatSession> = storage.loadChats()
    override suspend fun writeSettings(settings: AppSettings) = storage.saveSettings(settings)
    override suspend fun writeChats(chats: List<ChatSession>) = storage.saveChats(chats)
}
