package oorty.sednium.app.api

import android.content.Context
import android.net.Uri
import android.os.Environment
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

enum class HfModelFormat {
    GGUF, LITERT, TASK, EXECUTORCH, ONNX, MNN
}

data class HfGgufFile(
    val path: String,
    val sizeBytes: Long,
    val format: HfModelFormat = when {
        path.endsWith(".task", ignoreCase = true) -> HfModelFormat.TASK
        path.endsWith(".litertlm", ignoreCase = true) || path.endsWith(".tflite", ignoreCase = true) -> HfModelFormat.LITERT
        path.endsWith(".pte", ignoreCase = true) -> HfModelFormat.EXECUTORCH
        path.endsWith(".ort", ignoreCase = true) || path.endsWith(".onnx", ignoreCase = true) -> HfModelFormat.ONNX
        path.endsWith(".mnn", ignoreCase = true) -> HfModelFormat.MNN
        else -> HfModelFormat.GGUF
    }
)

object HuggingFaceApi {

    private val client = OkHttpClient.Builder()
        .connectTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    suspend fun listGgufFiles(repoId: String): List<HfGgufFile> = withContext(Dispatchers.IO) {
        val cleanRepo = repoId.trim().trim('/')
        val url = "https://huggingface.co/api/models/$cleanRepo/tree/main"
        val request = Request.Builder().url(url).build()

        try {
            val response = client.newCall(request).execute()
            if (!response.isSuccessful) return@withContext emptyList()

            val body = response.body?.string() ?: return@withContext emptyList()
            val array = json.parseToJsonElement(body).jsonArray

            array.mapNotNull { element ->
                val obj = element.jsonObject
                val path = obj["path"]?.jsonPrimitive?.content ?: return@mapNotNull null
                val size = obj["size"]?.jsonPrimitive?.content?.toLongOrNull() ?: 0L
                val lower = path.lowercase()
                if (lower.endsWith(".gguf") || lower.endsWith(".tflite") || lower.endsWith(".litertlm") || lower.endsWith(".task") ||
                    lower.endsWith(".pte") || lower.endsWith(".ort") || lower.endsWith(".onnx") || lower.endsWith(".mnn")) {
                    val fmt = when {
                        lower.endsWith(".task") -> HfModelFormat.TASK
                        lower.endsWith(".litertlm") || lower.endsWith(".tflite") -> HfModelFormat.LITERT
                        lower.endsWith(".pte") -> HfModelFormat.EXECUTORCH
                        lower.endsWith(".ort") || lower.endsWith(".onnx") -> HfModelFormat.ONNX
                        lower.endsWith(".mnn") -> HfModelFormat.MNN
                        else -> HfModelFormat.GGUF
                    }
                    HfGgufFile(path = path, sizeBytes = size, format = fmt)
                } else null
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    suspend fun findBestModelFile(repoId: String): HfGgufFile? {
        val files = listGgufFiles(repoId)
        if (files.isEmpty()) return null
        val primaryGguf = files.filter { file ->
            file.format == HfModelFormat.GGUF &&
                !file.path.contains("mmproj", ignoreCase = true) &&
                !file.path.contains("mtp-", ignoreCase = true)
        }
        return primaryGguf.firstOrNull { it.path.contains("q4_k_m", ignoreCase = true) }
            ?: primaryGguf.firstOrNull { it.path.contains("q4_0", ignoreCase = true) }
            ?: primaryGguf.firstOrNull { it.path.contains("q4_k_s", ignoreCase = true) }
            ?: primaryGguf.firstOrNull { it.path.contains("iq4_nl", ignoreCase = true) }
            ?: primaryGguf.firstOrNull { it.path.contains("q4", ignoreCase = true) }
            ?: primaryGguf.firstOrNull { it.path.contains("q5_k_m", ignoreCase = true) }
            ?: primaryGguf.firstOrNull()
            ?: files.firstOrNull { it.format == HfModelFormat.LITERT }
            ?: files.firstOrNull { it.format == HfModelFormat.TASK }
            ?: files.firstOrNull()
    }

    suspend fun searchGgufModels(
        query: String = "",
        formatFilter: HfModelFormat? = null,
        limit: Int = 30
    ): List<HfGgufFileSummary> = withContext(Dispatchers.IO) {
        val cleanQuery = query.trim()
        val filterParam = when (formatFilter) {
            HfModelFormat.GGUF -> "&filter=gguf"
            HfModelFormat.LITERT -> ""
            HfModelFormat.TASK -> ""
            else -> ""
        }

        val url = if (cleanQuery.isNotBlank()) {
            val encoded = java.net.URLEncoder.encode(cleanQuery, "UTF-8")
            "https://huggingface.co/api/models?search=$encoded$filterParam&limit=$limit"
        } else {
            "https://huggingface.co/api/models?search=gguf&sort=downloads&direction=-1&limit=$limit"
        }

        val request = Request.Builder()
            .url(url)
            .header("User-Agent", "Oorty-Android-App")
            .build()

        try {
            val response = client.newCall(request).execute()
            if (!response.isSuccessful) return@withContext emptyList()

            val body = response.body?.string() ?: return@withContext emptyList()
            val array = json.parseToJsonElement(body).jsonArray

            array.mapNotNull { elem ->
                try {
                    val obj = elem.jsonObject
                    val id = obj["id"]?.jsonPrimitive?.content ?: return@mapNotNull null
                    val downloads = obj["downloads"]?.jsonPrimitive?.content?.toIntOrNull() ?: 0
                    val likes = obj["likes"]?.jsonPrimitive?.content?.toIntOrNull() ?: 0
                    val parts = id.split("/")
                    val author = parts.getOrNull(0) ?: "community"
                    val name = parts.getOrNull(1) ?: id
                    HfGgufFileSummary(id = id, author = author, name = name, downloads = downloads, likes = likes)
                } catch (e: Exception) {
                    null
                }
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    suspend fun downloadModelFile(
        context: Context,
        repoId: String,
        filePath: String,
        onProgress: (bytesRead: Long, totalBytes: Long, progressFraction: Float, speedMbPerSec: Float) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        val cleanRepo = repoId.trim().trim('/')
        val cleanFilePath = filePath.trim().trim('/')
        val fileName = cleanFilePath.substringAfterLast("/")
        val downloadUrl = "https://huggingface.co/$cleanRepo/resolve/main/$cleanFilePath?download=true"

        // Always save directly to app internal storage
        val targetDir = File(context.filesDir, "models").apply { mkdirs() }
        val targetFile = File(targetDir, fileName)

        val request = Request.Builder()
            .url(downloadUrl)
            .header("User-Agent", "Oorty-Android-App")
            .header("Accept-Encoding", "identity")
            .build()

        try {
            val response = client.newCall(request).execute()
            if (!response.isSuccessful) {
                return@withContext Result.failure(Exception("HTTP ${response.code}: ${response.message}"))
            }

            val body = response.body ?: return@withContext Result.failure(Exception("Empty response body from HuggingFace"))
            val totalBytes = body.contentLength()

            val buffer = ByteArray(32 * 1024)
            var bytesReadTotal = 0L
            val startTime = System.currentTimeMillis()

            body.byteStream().use { input ->
                FileOutputStream(targetFile).use { output ->
                    var read: Int
                    while (input.read(buffer).also { read = it } != -1) {
                        output.write(buffer, 0, read)
                        bytesReadTotal += read
                        val elapsedSec = (System.currentTimeMillis() - startTime) / 1000f
                        val speedMb = if (elapsedSec > 0) (bytesReadTotal / (1024 * 1024f)) / elapsedSec else 0f
                        val progress = if (totalBytes > 0) (bytesReadTotal.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else 0.5f
                        onProgress(bytesReadTotal, totalBytes, progress, speedMb)
                    }
                    output.flush()
                }
            }

            Result.success(targetFile)
        } catch (e: Exception) {
            if (targetFile.exists() && targetFile.length() == 0L) {
                targetFile.delete()
            }
            Result.failure(e)
        }
    }
}

data class HfGgufFileSummary(
    val id: String,
    val author: String,
    val name: String,
    val downloads: Int = 0,
    val likes: Int = 0
)
