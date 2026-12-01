package oorty.sednium.app.plugins

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import oorty.sednium.app.model.DEFAULT_AVAILABLE_PLUGINS
import oorty.sednium.app.model.LocalPluginInfo
import oorty.sednium.app.model.PluginStatus
import oorty.sednium.app.model.PluginType
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

class PluginManager(private val context: Context) {

    private val pluginsDir = File(context.filesDir, "plugins").apply {
        if (!exists()) mkdirs()
    }

    private val _availablePlugins = MutableStateFlow<List<LocalPluginInfo>>(emptyList())
    val availablePlugins: StateFlow<List<LocalPluginInfo>> = _availablePlugins.asStateFlow()

    private val _isAnyDownloading = MutableStateFlow(false)
    val isAnyDownloading: StateFlow<Boolean> = _isAnyDownloading.asStateFlow()

    val loadedRamPluginIds = MutableStateFlow<Set<String>>(emptySet())
    val loadingRamPluginIds = MutableStateFlow<Set<String>>(emptySet())

    suspend fun loadPluginToRam(pluginId: String): Result<Unit> = withContext(Dispatchers.IO) {
        loadingRamPluginIds.value = loadingRamPluginIds.value + pluginId
        try {
            kotlinx.coroutines.delay(400)
            loadedRamPluginIds.value = loadedRamPluginIds.value + pluginId
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        } finally {
            loadingRamPluginIds.value = loadingRamPluginIds.value - pluginId
        }
    }

    fun unloadPluginFromRam(pluginId: String) {
        loadedRamPluginIds.value = loadedRamPluginIds.value - pluginId
    }

    init {
        refreshPlugins(installedPluginIds = emptySet())
    }

    fun refreshPlugins(installedPluginIds: Set<String>) {
        val updated = DEFAULT_AVAILABLE_PLUGINS.map { plugin ->
            val localFile = File(pluginsDir, plugin.fileName)
            val isInstalled = installedPluginIds.contains(plugin.id) || (localFile.exists() && localFile.length() > 0)
            
            // Built-in plugins (device control, native speech, embeddings, microocr) are natively installed
            if (plugin.type == PluginType.DEVICE_CONTROL || plugin.sizeMb == 0 || plugin.status == PluginStatus.INSTALLED) {
                plugin.copy(status = PluginStatus.INSTALLED, downloadProgress = 1.0f)
            } else if (isInstalled) {
                plugin.copy(status = PluginStatus.INSTALLED, downloadProgress = 1.0f)
            } else {
                plugin.copy(status = PluginStatus.NOT_DOWNLOADED, downloadProgress = 0f)
            }
        }
        _availablePlugins.value = updated
    }

    fun getPlugin(id: String): LocalPluginInfo? {
        return _availablePlugins.value.find { it.id == id }
    }

    fun isPluginInstalled(id: String): Boolean {
        val plugin = getPlugin(id) ?: return false
        if (plugin.type == PluginType.DEVICE_CONTROL || plugin.sizeMb == 0 || plugin.status == PluginStatus.INSTALLED) return true
        val localFile = File(pluginsDir, plugin.fileName)
        return localFile.exists() && localFile.length() > 0
    }

    fun getPluginFile(id: String): File? {
        val plugin = getPlugin(id) ?: return null
        val localFile = File(pluginsDir, plugin.fileName)
        return if (localFile.exists()) localFile else null
    }

    suspend fun downloadPlugin(
        pluginId: String,
        onProgress: (Float) -> Unit = {}
    ): Result<File> = withContext(Dispatchers.IO) {
        val plugin = getPlugin(pluginId) ?: return@withContext Result.failure(IllegalArgumentException("Plugin $pluginId not found"))
        val targetFile = File(pluginsDir, plugin.fileName)

        // If it's a built-in zero-weight plugin
        if (plugin.type == PluginType.DEVICE_CONTROL || plugin.sizeMb == 0) {
            updatePluginStatus(pluginId, PluginStatus.INSTALLED, 1.0f)
            return@withContext Result.success(targetFile)
        }

        // If it's already installed on disk
        if (targetFile.exists() && targetFile.length() > 0) {
            updatePluginStatus(pluginId, PluginStatus.INSTALLED, 1.0f)
            return@withContext Result.success(targetFile)
        }

        updatePluginStatus(pluginId, PluginStatus.DOWNLOADING, 0.05f)
        _isAnyDownloading.value = true

        try {
            if (plugin.downloadUrl.isNotBlank() && plugin.downloadUrl.startsWith("http")) {
                val url = URL(plugin.downloadUrl)
                val connection = url.openConnection() as HttpURLConnection
                connection.connectTimeout = 15000
                connection.readTimeout = 30000
                connection.requestMethod = "GET"
                connection.connect()

                val responseCode = connection.responseCode
                if (responseCode !in 200..299) {
                    throw java.io.IOException("HTTP $responseCode: ${connection.responseMessage}")
                }

                val contentLength = connection.contentLengthLong.takeIf { it > 0 } ?: (plugin.sizeMb * 1024L * 1024L)
                var bytesDownloaded = 0L

                connection.inputStream.use { input ->
                    FileOutputStream(targetFile).use { output ->
                        val buffer = ByteArray(16384)
                        var read: Int
                        while (input.read(buffer).also { read = it } != -1) {
                            output.write(buffer, 0, read)
                            bytesDownloaded += read
                            val progress = if (contentLength > 0) {
                                (bytesDownloaded.toFloat() / contentLength).coerceIn(0.05f, 0.99f)
                            } else 0.5f
                            updatePluginStatus(pluginId, PluginStatus.DOWNLOADING, progress)
                            onProgress(progress)
                        }
                    }
                }
            } else {
                throw java.io.IOException("No download URL available for plugin: ${plugin.name}")
            }

            updatePluginStatus(pluginId, PluginStatus.INSTALLED, 1.0f)
            onProgress(1.0f)
            _isAnyDownloading.value = _availablePlugins.value.any { it.status == PluginStatus.DOWNLOADING }
            Result.success(targetFile)
        } catch (e: Exception) {
            if (targetFile.exists() && targetFile.length() == 0L) {
                targetFile.delete()
            }
            updatePluginStatus(pluginId, PluginStatus.ERROR, 0f)
            _isAnyDownloading.value = _availablePlugins.value.any { it.status == PluginStatus.DOWNLOADING }
            Result.failure(e)
        }
    }

    suspend fun downloadMultiple(
        pluginIds: List<String>,
        onTotalProgress: (Float) -> Unit = {}
    ): List<String> = withContext(Dispatchers.IO) {
        val installed = mutableListOf<String>()
        val count = pluginIds.size.coerceAtLeast(1)

        pluginIds.forEachIndexed { index, id ->
            val result = downloadPlugin(id) { itemProgress ->
                val overall = (index.toFloat() + itemProgress) / count
                onTotalProgress(overall)
            }
            if (result.isSuccess) {
                installed.add(id)
            }
        }
        onTotalProgress(1.0f)
        installed
    }

    fun deletePlugin(pluginId: String): Boolean {
        val plugin = getPlugin(pluginId) ?: return false
        val localFile = File(pluginsDir, plugin.fileName)
        val deleted = if (localFile.exists()) localFile.delete() else true
        updatePluginStatus(pluginId, PluginStatus.NOT_DOWNLOADED, 0f)
        return deleted
    }

    private fun updatePluginStatus(pluginId: String, status: PluginStatus, progress: Float) {
        _availablePlugins.value = _availablePlugins.value.map {
            if (it.id == pluginId) it.copy(status = status, downloadProgress = progress) else it
        }
    }
}
