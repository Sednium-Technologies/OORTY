package oorty.sednium.app.pocket

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Handles streaming downloads of ONNX model files from HuggingFace/remotes
 * into the app's protected internal storage (filesDir/models/pocket/).
 */
class ModelDownloader(private val context: Context) {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val activeCalls = ConcurrentHashMap<String, okhttp3.Call>()

    val storageDir: File
        get() = File(context.filesDir, "models/pocket").apply {
            if (!exists()) {
                mkdirs()
            }
        }

    fun getModelFile(model: PocketModelInfo): File {
        return File(storageDir, model.fileName)
    }

    fun isModelDownloaded(model: PocketModelInfo): Boolean {
        val file = getModelFile(model)
        // Ensure file exists and is reasonably close to expected size (> 100KB at minimum)
        return file.exists() && file.isFile && file.length() > 100 * 1024
    }

    fun deleteModel(model: PocketModelInfo): Boolean {
        cancelDownload(model.id)
        val file = getModelFile(model)
        val tmpFile = File(storageDir, "${model.fileName}.tmp")
        tmpFile.delete()
        return if (file.exists()) file.delete() else true
    }

    fun cancelDownload(modelId: String) {
        activeCalls.remove(modelId)?.cancel()
    }

    suspend fun downloadModel(
        model: PocketModelInfo,
        onProgress: (progress: Float, downloadedBytes: Long, totalBytes: Long) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        val destinationFile = getModelFile(model)
        val tmpFile = File(storageDir, "${model.fileName}.tmp")

        if (tmpFile.exists()) {
            tmpFile.delete()
        }

        val request = Request.Builder()
            .url(model.downloadUrl)
            .header("User-Agent", "Oorty-Pocket-Server/1.0")
            .build()

        val call = client.newCall(request)
        activeCalls[model.id] = call

        try {
            val response = call.execute()
            if (!response.isSuccessful) {
                return@withContext Result.failure(
                    IOException("Server returned HTTP ${response.code}: ${response.message}")
                )
            }

            val body = response.body ?: return@withContext Result.failure(
                IOException("Response body was empty for ${model.name}")
            )

            val contentLength = body.contentLength().let { if (it > 0) it else model.sizeBytes }
            var downloadedBytes = 0L

            body.byteStream().use { inputStream ->
                FileOutputStream(tmpFile).use { outputStream ->
                    val buffer = ByteArray(64 * 1024)
                    var bytesRead: Int

                    while (inputStream.read(buffer).also { bytesRead = it } != -1) {
                        currentCoroutineContext().ensureActive()
                        outputStream.write(buffer, 0, bytesRead)
                        downloadedBytes += bytesRead

                        val progress = if (contentLength > 0) {
                            (downloadedBytes.toFloat() / contentLength.toFloat()).coerceIn(0f, 1f)
                        } else {
                            0.5f
                        }
                        onProgress(progress, downloadedBytes, contentLength)
                    }
                    outputStream.flush()
                }
            }

            currentCoroutineContext().ensureActive()

            // Atomic rename from .tmp to final destination
            if (destinationFile.exists()) {
                destinationFile.delete()
            }
            if (!tmpFile.renameTo(destinationFile)) {
                // Fallback copy if renameTo fails across file boundaries
                tmpFile.copyTo(destinationFile, overwrite = true)
                tmpFile.delete()
            }

            onProgress(1.0f, destinationFile.length(), destinationFile.length())
            Result.success(destinationFile)
        } catch (e: Exception) {
            tmpFile.delete()
            Result.failure(e)
        } finally {
            activeCalls.remove(model.id)
        }
    }
}
