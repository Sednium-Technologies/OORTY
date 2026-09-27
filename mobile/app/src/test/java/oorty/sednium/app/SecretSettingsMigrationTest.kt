package oorty.sednium.app

import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.MCPConfig
import oorty.sednium.app.sync.SecretStore
import oorty.sednium.app.sync.splitPortableSettings
import oorty.sednium.app.sync.restorePortableSecrets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SecretSettingsMigrationTest {
    @Test
    fun splitsApiKeysAndMcpTokensOutOfPortableSettings() {
        val settings = AppSettings(
            googleApiKey = "google-secret",
            openaiApiKey = "openai-secret",
            mcpServers = listOf(MCPConfig("mcp-1", "Local", "http://localhost:3000", "mcp-secret"))
        )

        val (portable, secrets) = splitPortableSettings(settings)

        assertEquals("", portable.googleApiKey)
        assertEquals("", portable.openaiApiKey)
        assertEquals(null, portable.mcpServers.single().authToken)
        assertEquals("google-secret", secrets.apiKeys["google"])
        assertEquals("openai-secret", secrets.apiKeys["openai"])
        assertEquals("mcp-secret", secrets.mcpTokens["mcp-1"])
        assertFalse(portable.toString().contains("secret"))
    }

    @Test
    fun restoresSecretsWithoutRestoringDeviceLocalPaths() {
        val store = object : SecretStore {
            override fun read(): Map<String, String> = emptyMap()
            override fun write(values: Map<String, String>) = Unit
        }
        val portable = AppSettings(
            googleApiKey = "",
            ggufModelUri = "content://device/model.gguf",
            litertModelUri = "file:///private/model.tflite"
        )
        val restored = restorePortableSecrets(
            portable,
            oorty.sednium.app.sync.PortableSecretSnapshot(
                apiKeys = mapOf("google" to "secret"),
                mcpTokens = emptyMap()
            )
        )

        assertEquals("secret", restored.googleApiKey)
        assertEquals("content://device/model.gguf", restored.ggufModelUri)
        assertEquals("file:///private/model.tflite", restored.litertModelUri)
        assertTrue(store.read().isEmpty())
    }
}
