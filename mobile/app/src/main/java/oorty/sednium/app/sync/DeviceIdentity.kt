package oorty.sednium.app.sync

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
data class SavedPairedDevice(
    val deviceId: String,
    val deviceTicket: String,
    val host: String,
    val hosts: List<String> = emptyList(),
    val port: Int,
    val path: String = "/oorty-sync/v1",
    val serviceId: String = "",
    val relay: OortyRelayPairingInfo? = null,
    val pairedAt: Long = System.currentTimeMillis(),
    val lastConnectedAt: Long = System.currentTimeMillis()
)

class DeviceIdentityStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    companion object {
        private const val PREFS_NAME = "oorty_device_identity"
        private const val KEY_SAVED_LINK = "saved_paired_link_v2"
    }

    fun getSavedLink(): SavedPairedDevice? {
        val raw = prefs.getString(KEY_SAVED_LINK, null) ?: return null
        return runCatching { json.decodeFromString<SavedPairedDevice>(raw) }.getOrNull()
    }

    fun savePairedLink(link: SavedPairedDevice) {
        prefs.edit().putString(KEY_SAVED_LINK, json.encodeToString(link)).apply()
    }

    fun updateLastConnected(timestamp: Long = System.currentTimeMillis()) {
        val current = getSavedLink() ?: return
        savePairedLink(current.copy(lastConnectedAt = timestamp))
    }

    fun clearSavedLink() {
        prefs.edit().remove(KEY_SAVED_LINK).apply()
    }

    fun hasSavedLink(): Boolean = prefs.contains(KEY_SAVED_LINK)
}
