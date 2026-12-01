package oorty.sednium.app.remote

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source

data class RemoteFileStream(
    val displayName: String,
    val mimeType: String = "application/octet-stream",
    val sizeBytes: Long = -1L,
    val openStream: () -> InputStream?
)

data class RemoteUploadResult(
    val uploadedCount: Int,
    val statusCode: Int,
    val responseBody: String
)

/**
 * Pure-JVM filename sanitizer stripping directory traversal (`..`), path separators (`/` and `\`),
 * and ASCII control characters, falling back to [fallback] when empty.
 */
fun sanitizeDownloadFilename(rawName: String?, fallback: String = "download.bin"): String {
    val cleanFallback = sanitizeSingleSegment(fallback).ifBlank { "download.bin" }
    if (rawName.isNullOrBlank()) return cleanFallback
    return sanitizeSingleSegment(rawName).ifBlank { cleanFallback }
}

private fun sanitizeSingleSegment(raw: String): String {
    val noControls = buildString(raw.length) {
        for (ch in raw) {
            if (!ch.isISOControl() && ch.code >= 0x20 && ch.code != 0x7F) {
                append(ch)
            }
        }
    }
    val normalized = noControls.replace('\\', '/')
    val lastNonDotSegment = normalized
        .split('/')
        .map { it.trim() }
        .lastOrNull { segment ->
            segment.isNotEmpty() && segment != "." && segment != ".."
        }
        ?: return ""

    var cleaned = lastNonDotSegment
    while (cleaned.contains("..")) {
        cleaned = cleaned.replace("..", "")
    }
    cleaned = cleaned
        .replace("/", "")
        .replace("\\", "")
        .trimStart('.', ' ')
        .trim()

    if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") return ""
    return cleaned.take(255)
}

/**
 * Bridges Android Storage Access Framework (SAF) multi-file selection and MediaStore / SAF
 * downloads to the authenticated `127.0.0.1:<port>` loopback proxy.
 */
object RemoteFileBridge {
    private fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(120, TimeUnit.SECONDS)
        .build()

    fun formatSessionCookieHeader(sessionTokenOrCookie: String): String {
        val trimmed = sessionTokenOrCookie.trim()
        return if (trimmed.contains("${LoopbackSecurity.SESSION_COOKIE_NAME}=")) {
            trimmed
        } else {
            "${LoopbackSecurity.SESSION_COOKIE_NAME}=$trimmed"
        }
    }

    /**
     * Streams [streams] directly to `POST http://127.0.0.1:<boundPort>/api/remote/files/upload`
     * with the loopback `oorty_remote_session` cookie and loopback `Origin`/`Host`.
     */
    fun uploadStreamsToLoopback(
        streams: List<RemoteFileStream>,
        boundPort: Int,
        sessionCookie: String,
        httpClient: OkHttpClient = defaultClient()
    ): RemoteUploadResult {
        require(boundPort in 1..65535) { "Invalid loopback port: $boundPort" }
        require(sessionCookie.isNotBlank()) { "Loopback session cookie is required for uploads" }
        if (streams.isEmpty()) {
            return RemoteUploadResult(uploadedCount = 0, statusCode = 204, responseBody = "")
        }

        val multipartBuilder = MultipartBody.Builder().setType(MultipartBody.FORM)
        val safeNames = ArrayList<String>(streams.size)
        streams.forEachIndexed { index, fileStream ->
            val safeName = sanitizeDownloadFilename(fileStream.displayName, "upload_$index.bin")
            safeNames.add(safeName)
            val mediaType = fileStream.mimeType.toMediaTypeOrNull()
                ?: "application/octet-stream".toMediaTypeOrNull()
            val streamingBody = object : RequestBody() {
                override fun contentType() = mediaType
                override fun contentLength(): Long = fileStream.sizeBytes
                override fun writeTo(sink: BufferedSink) {
                    val input = fileStream.openStream()
                        ?: throw IllegalStateException("Unable to open stream for $safeName")
                    input.use { stream ->
                        stream.source().use { source ->
                            sink.writeAll(source)
                        }
                    }
                }
            }
            multipartBuilder.addFormDataPart("files", safeName, streamingBody)
        }

        val urlBuilder = "http://127.0.0.1:$boundPort/api/remote/files/upload".toHttpUrl().newBuilder()
        val singleFileName = if (safeNames.size == 1) safeNames.first() else null
        if (singleFileName != null) {
            urlBuilder.addQueryParameter("path", singleFileName)
        }
        val requestBuilder = Request.Builder()
            .url(urlBuilder.build())
            .header("Host", "127.0.0.1:$boundPort")
            .header("Origin", "http://127.0.0.1:$boundPort")
            .header("Cookie", formatSessionCookieHeader(sessionCookie))
        if (singleFileName != null) {
            requestBuilder.header("x-oorty-file-path", singleFileName)
        }
        val request = requestBuilder
            .post(multipartBuilder.build())
            .build()

        httpClient.newCall(request).execute().use { response ->
            val bodyText = response.body?.string().orEmpty()
            return RemoteUploadResult(
                uploadedCount = safeNames.size,
                statusCode = response.code,
                responseBody = bodyText
            )
        }
    }

    /**
     * Resolves SAF [Uri]s via [Context.getContentResolver] and streams them to the loopback proxy.
     */
    fun uploadUris(
        context: Context,
        uris: List<Uri>,
        boundPort: Int,
        sessionCookie: String,
        httpClient: OkHttpClient = defaultClient()
    ): RemoteUploadResult {
        val resolver = context.contentResolver
        val streams = uris.mapIndexed { idx, uri ->
            var displayName = "upload_$idx.bin"
            var sizeBytes = -1L
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
                ?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                            displayName = cursor.getString(nameIdx)
                        }
                        val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                        if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                            sizeBytes = cursor.getLong(sizeIdx)
                        }
                    }
                }
            val mimeType = resolver.getType(uri) ?: "application/octet-stream"
            RemoteFileStream(
                displayName = displayName,
                mimeType = mimeType,
                sizeBytes = sizeBytes,
                openStream = { resolver.openInputStream(uri) }
            )
        }
        return uploadStreamsToLoopback(streams, boundPort, sessionCookie, httpClient)
    }

    /**
     * Bridges `WebChromeClient.onShowFileChooser` to an Android `OpenMultipleDocuments` SAF picker.
     */
    fun handleShowFileChooser(
        filePathCallback: ValueCallback<Array<Uri>>?,
        fileChooserParams: WebChromeClient.FileChooserParams?,
        launchSafPicker: (mimeTypes: Array<String>, onResult: (List<Uri>) -> Unit) -> Unit
    ): Boolean {
        if (filePathCallback == null) return false
        val acceptTypes = fileChooserParams?.acceptTypes
            ?.filter { it.isNotBlank() }
            ?.toTypedArray()
            ?.takeIf { it.isNotEmpty() }
            ?: arrayOf("*/*")
        launchSafPicker(acceptTypes) { uris ->
            if (uris.isEmpty()) {
                filePathCallback.onReceiveValue(null)
            } else {
                filePathCallback.onReceiveValue(uris.toTypedArray())
            }
        }
        return true
    }

    /**
     * Downloads a remote workspace file from the loopback proxy into `MediaStore.Downloads`
     * on API >= 29 or delegates to `ACTION_CREATE_DOCUMENT` fallback on older Android versions.
     */
    fun downloadToDevice(
        context: Context,
        url: String,
        contentDisposition: String?,
        mimeType: String?,
        boundPort: Int,
        sessionCookie: String?,
        onCreateDocumentFallback: (filename: String, mimeType: String, tempFile: File) -> Unit,
        httpClient: OkHttpClient = defaultClient()
    ): Result<String> = runCatching {
        require(isAllowedLoopbackUri(url, boundPort)) {
            "Refusing download from non-loopback URI: $url"
        }
        val guessed = URLUtil.guessFileName(url, contentDisposition, mimeType)
        val safeName = sanitizeDownloadFilename(guessed, "remote-file.bin")
        val resolvedMime = mimeType?.takeIf { it.isNotBlank() } ?: "application/octet-stream"

        val reqBuilder = Request.Builder()
            .url(url)
            .header("Host", "127.0.0.1:$boundPort")
            .header("Origin", "http://127.0.0.1:$boundPort")
        if (!sessionCookie.isNullOrBlank()) {
            reqBuilder.header("Cookie", formatSessionCookieHeader(sessionCookie))
        }

        httpClient.newCall(reqBuilder.build()).execute().use { response ->
            if (!response.isSuccessful) {
                error("Download failed with HTTP ${response.code}")
            }
            val bodyStream = response.body?.byteStream() ?: error("Empty download response")

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, resolvedMime)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: error("MediaStore.Downloads insert returned null")
                try {
                    resolver.openOutputStream(itemUri)?.use { out ->
                        bodyStream.use { input -> input.copyTo(out) }
                    } ?: error("Unable to open MediaStore output stream")
                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    resolver.update(itemUri, values, null, null)
                } catch (t: Throwable) {
                    resolver.delete(itemUri, null, null)
                    throw t
                }
                safeName
            } else {
                val tempFile = File.createTempFile("oorty_dl_", "_$safeName", context.cacheDir)
                FileOutputStream(tempFile).use { out ->
                    bodyStream.use { input -> input.copyTo(out) }
                }
                onCreateDocumentFallback(safeName, resolvedMime, tempFile)
                safeName
            }
        }
    }
}
