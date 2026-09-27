package oorty.sednium.app

import kotlinx.coroutines.test.runTest
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.ChatSession
import oorty.sednium.app.model.Role
import oorty.sednium.app.sync.AndroidMigrationRepository
import oorty.sednium.app.sync.MigrationLocalStore
import oorty.sednium.app.sync.OortyPortableSecretSection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidMigrationRepositoryTest {
    @Test
    fun exportProjectsChatsAndSettingsWithoutLocalModelPaths() = runTest {
        val store = FakeMigrationStore(
            settings = AppSettings(
                theme = oorty.sednium.app.model.AppTheme.DARK,
                ggufModelUri = "content://device/model.gguf",
                googleApiKey = "google-secret"
            ),
            chats = listOf(
                ChatSession(
                    id = "chat-1",
                    title = "Portable",
                    messages = listOf(ChatMessage("m1", Role.USER, "Hello"))
                )
            )
        )
        val repository = AndroidMigrationRepository(store)

        val exported = repository.export()

        assertEquals("Hello", exported.chats.single().messages.single().text)
        assertTrue(exported.settings.generationDefaults != null)
        assertTrue(exported.secrets.apiKeys["google"] == "google-secret")
        assertTrue(exported.chats.toString().contains("content://") .not())
    }

    @Test
    fun importPreservesLocalPathsAndStoresSecretsOnlyWhenRequested() = runTest {
        val store = FakeMigrationStore(
            settings = AppSettings(ggufModelUri = "content://device/original.gguf"),
            chats = emptyList()
        )
        val repository = AndroidMigrationRepository(store)
        val sections = repository.export().copy(
            chats = listOf(
                oorty.sednium.app.sync.OortyPortableChatProjection(
                    conversationId = "00000000-0000-4000-8000-000000000011",
                    title = "Imported",
                    createdAt = "2026-09-24T10:00:00.000Z",
                    updatedAt = "2026-09-24T10:00:00.000Z",
                    messages = listOf(
                        oorty.sednium.app.sync.OortyPortableChatMessage(
                            messageId = "00000000-0000-4000-8000-000000000012",
                            conversationId = "00000000-0000-4000-8000-000000000011",
                            sequence = 0,
                            role = oorty.sednium.app.sync.OortyPortableRole.USER,
                            text = "Imported message",
                            createdAt = "2026-09-24T10:00:00.000Z"
                        )
                    )
                )
            ),
            secrets = OortyPortableSecretSection(apiKeys = mapOf("openai" to "openai-secret"))
        )

        val withoutSecrets = repository.import(sections, includeSecrets = false)
        assertEquals("content://device/original.gguf", store.settings.ggufModelUri)
        assertEquals("", store.settings.openaiApiKey)
        assertEquals(1, withoutSecrets.importedChats)

        val withSecrets = repository.import(sections, includeSecrets = true)
        assertEquals("openai-secret", store.settings.openaiApiKey)
        assertEquals(0, withSecrets.importedChats)
    }

    private class FakeMigrationStore(
        var settings: AppSettings = AppSettings(),
        var chats: List<ChatSession> = emptyList()
    ) : MigrationLocalStore {
        override suspend fun readSettings(): AppSettings = settings
        override suspend fun readChats(): List<ChatSession> = chats
        override suspend fun writeSettings(settings: AppSettings) {
            this.settings = settings
        }

        override suspend fun writeChats(chats: List<ChatSession>) {
            this.chats = chats
        }
    }
}
