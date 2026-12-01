package oorty.sednium.app.sync

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import oorty.sednium.app.model.AppSettings

class SecretStoreReadException(message: String, cause: Throwable? = null) : IllegalStateException(message, cause)

private const val SECRET_PREFS_NAME = "oorty_secrets"
private const val SECRET_PAYLOAD_KEY = "encrypted_payload_v1"
private const val KEY_ALIAS = "oorty_migration_secret_key_v1"
private const val GCM_TAG_BITS = 128
private const val IV_BYTES = 12
private val secretJson = Json { encodeDefaults = true; explicitNulls = false }

@Serializable
data class PortableSecretSnapshot(
    val apiKeys: Map<String, String> = emptyMap(),
    val mcpTokens: Map<String, String> = emptyMap()
)

interface SecretStore {
    fun read(): Map<String, String>
    fun write(values: Map<String, String>)
}

class AndroidKeystoreSecretStore(
    context: Context,
    prefsName: String = SECRET_PREFS_NAME
) : SecretStore {
    private val prefs = context.applicationContext.getSharedPreferences(prefsName, Context.MODE_PRIVATE)

    override fun read(): Map<String, String> {
        val encoded = prefs.getString(SECRET_PAYLOAD_KEY, null) ?: return emptyMap()
        return runCatching {
            val parts = encoded.split('.')
            require(parts.size == 3)
            val iv = Base64.getUrlDecoder().decode(parts[1])
            val ciphertext = Base64.getUrlDecoder().decode(parts[2])
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            secretJson.decodeFromString<Map<String, String>>(
                cipher.doFinal(ciphertext).toString(Charsets.UTF_8)
            )
        }.getOrElse { error ->
            throw SecretStoreReadException("Keystore secret payload could not be read", error)
        }
    }

    override fun write(values: Map<String, String>) {
        if (values.isEmpty()) {
            prefs.edit().remove(SECRET_PAYLOAD_KEY).commit()
            return
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val ciphertext = cipher.doFinal(secretJson.encodeToString(values).toByteArray(Charsets.UTF_8))
        val encoded = listOf(
            "v1",
            Base64.getUrlEncoder().withoutPadding().encodeToString(cipher.iv),
            Base64.getUrlEncoder().withoutPadding().encodeToString(ciphertext)
        ).joinToString(".")
        prefs.edit().putString(SECRET_PAYLOAD_KEY, encoded).commit()
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(
                    KEY_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setRandomizedEncryptionRequired(true)
                    .build()
            )
            generateKey()
        }
    }
}

private fun AppSettings.readApiKeys(): Map<String, String> = buildMap {
    if (googleApiKey.isNotBlank()) put("google", googleApiKey)
    if (openaiApiKey.isNotBlank()) put("openai", openaiApiKey)
    if (anthropicApiKey.isNotBlank()) put("anthropic", anthropicApiKey)
    if (xaiApiKey.isNotBlank()) put("xai", xaiApiKey)
    if (groqApiKey.isNotBlank()) put("groq", groqApiKey)
    if (openRouterApiKey.isNotBlank()) put("openRouter", openRouterApiKey)
    if (nvidiaApiKey.isNotBlank()) put("nvidia", nvidiaApiKey)
    if (rosetteApiKey.isNotBlank()) put("rosette", rosetteApiKey)
    if (customApiKey.isNotBlank()) put("custom", customApiKey)
}

private fun AppSettings.withoutApiKeys(): AppSettings = copy(
    googleApiKey = "",
    openaiApiKey = "",
    anthropicApiKey = "",
    xaiApiKey = "",
    groqApiKey = "",
    openRouterApiKey = "",
    nvidiaApiKey = "",
    rosetteApiKey = "",
    customApiKey = ""
)

fun splitPortableSettings(settings: AppSettings): Pair<AppSettings, PortableSecretSnapshot> {
    val mcpTokens = settings.mcpServers.mapNotNull { server ->
        server.authToken?.takeIf { it.isNotBlank() }?.let { server.id to it }
    }.toMap()
    val portable = settings.withoutApiKeys().copy(
        mcpServers = settings.mcpServers.map { it.copy(authToken = null) }
    )
    return portable to PortableSecretSnapshot(settings.readApiKeys(), mcpTokens)
}

fun restorePortableSecrets(
    settings: AppSettings,
    snapshot: PortableSecretSnapshot
): AppSettings = settings.copy(
    googleApiKey = snapshot.apiKeys["google"] ?: settings.googleApiKey,
    openaiApiKey = snapshot.apiKeys["openai"] ?: settings.openaiApiKey,
    anthropicApiKey = snapshot.apiKeys["anthropic"] ?: settings.anthropicApiKey,
    xaiApiKey = snapshot.apiKeys["xai"] ?: settings.xaiApiKey,
    groqApiKey = snapshot.apiKeys["groq"] ?: settings.groqApiKey,
    openRouterApiKey = snapshot.apiKeys["openRouter"] ?: settings.openRouterApiKey,
    nvidiaApiKey = snapshot.apiKeys["nvidia"] ?: settings.nvidiaApiKey,
    rosetteApiKey = snapshot.apiKeys["rosette"] ?: settings.rosetteApiKey,
    customApiKey = snapshot.apiKeys["custom"] ?: settings.customApiKey,
    mcpServers = settings.mcpServers.map { server ->
        server.copy(authToken = snapshot.mcpTokens[server.id] ?: server.authToken)
    }
)

fun SecretStore.readPortableSecrets(): PortableSecretSnapshot {
    val values = read()
    return PortableSecretSnapshot(
        apiKeys = values.filterKeys { it.startsWith("apiKey.") }.mapKeys { it.key.removePrefix("apiKey.") },
        mcpTokens = values.filterKeys { it.startsWith("mcp.") }.mapKeys { it.key.removePrefix("mcp.") }
    )
}

fun SecretStore.writePortableSecrets(snapshot: PortableSecretSnapshot) {
    write(
        buildMap {
            snapshot.apiKeys.forEach { (key, value) -> put("apiKey.$key", value) }
            snapshot.mcpTokens.forEach { (key, value) -> put("mcp.$key", value) }
        }
    )
}
