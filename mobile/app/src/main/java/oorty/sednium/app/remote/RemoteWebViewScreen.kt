package oorty.sednium.app.remote

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Build
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import java.io.File
import java.net.URI
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.SedniumColors

/**
 * Pure-JVM predicate pinning privileged Remote WebView navigation strictly to `http://127.0.0.1:<boundPort>`.
 * Blocks external hosts, `https://`, `file://`, `content://`, `javascript:`, `data:`, and wrong ports.
 */
fun isAllowedLoopbackUri(uriString: String?, boundPort: Int): Boolean {
    if (uriString.isNullOrBlank() || boundPort !in 1..65535) return false
    val uri = try {
        URI(uriString.trim())
    } catch (_: Exception) {
        return false
    }
    if (!uri.scheme.equals("http", ignoreCase = true)) return false
    if (uri.host != "127.0.0.1") return false
    if (uri.port != boundPort) return false
    if (uri.rawUserInfo != null) return false
    return uri.rawAuthority == "127.0.0.1:$boundPort"
}

fun isAllowedLoopbackUri(uri: Uri?, boundPort: Int): Boolean =
    isAllowedLoopbackUri(uri?.toString(), boundPort)

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun RemoteWebViewScreen(
    proxy: AndroidRemoteLoopbackProxy,
    modifier: Modifier = Modifier,
    onStatusMessage: (String) -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val isDark = LocalSedniumIsDark.current
    val surfaceColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
    val borderColor = if (isDark) SedniumColors.Charcoal700 else SedniumColors.Gray200
    val primaryAccent = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val textColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
    val textSecondary = if (isDark) SedniumColors.Charcoal400 else SedniumColors.Charcoal500

    val boundPort = proxy.boundPort
    val entryUrl = remember(proxy, boundPort) { proxy.initialEntryUrl() }
    var statusBanner by remember { mutableStateOf("Loopback gateway 127.0.0.1:$boundPort") }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

    // Pending WebChromeClient file chooser callback
    var pendingFileCallback by remember { mutableStateOf<((List<Uri>) -> Unit)?>(null) }
    val safChooserLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        pendingFileCallback?.invoke(uris)
        pendingFileCallback = null
    }

    // Direct SAF upload button -> streams URIs to POST http://127.0.0.1:<port>/api/remote/files/upload
    val directUploadLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            val cookie = CookieManager.getInstance().getCookie("http://127.0.0.1:$boundPort")
                ?: proxy.currentSessionCookieHeader()
                .orEmpty()
            if (cookie.isBlank()) {
                statusBanner = "Session cookie unavailable for upload"
                onStatusMessage(statusBanner)
                return@launch
            }
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    RemoteFileBridge.uploadUris(
                        context = context,
                        uris = uris,
                        boundPort = boundPort,
                        sessionCookie = cookie
                    )
                }
            }
            result.onSuccess { res ->
                statusBanner = if (res.statusCode in 200..299) {
                    "Uploaded ${res.uploadedCount} file(s) to desktop"
                } else {
                    "Upload failed (${res.statusCode})"
                }
                onStatusMessage(statusBanner)
            }.onFailure { err ->
                statusBanner = "Upload error: ${err.message ?: "failed"}"
                onStatusMessage(statusBanner)
            }
        }
    }

    // API < 29 ACTION_CREATE_DOCUMENT fallback state
    var pendingTempDownload by remember { mutableStateOf<File?>(null) }
    val createDocLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("*/*")
    ) { destUri ->
        val tempFile = pendingTempDownload
        pendingTempDownload = null
        if (destUri != null && tempFile != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openOutputStream(destUri)?.use { out ->
                        tempFile.inputStream().use { input -> input.copyTo(out) }
                    }
                }
                tempFile.delete()
            }
            statusBanner = "Saved download via SAF"
            onStatusMessage(statusBanner)
        } else {
            tempFile?.delete()
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            pendingTempDownload?.delete()
            webViewRef?.apply {
                stopLoading()
                destroy()
            }
            webViewRef = null
        }
    }

    Column(modifier = modifier.fillMaxSize()) {
        // Security status + native SAF upload bar
        Surface(
            color = surfaceColor,
            border = BorderStroke(1.dp, borderColor),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 6.dp)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    Icons.Filled.Lock,
                    contentDescription = "Loopback Pinned",
                    tint = SedniumColors.Green500,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = statusBanner,
                    style = MaterialTheme.typography.labelSmall.copy(
                        color = textSecondary,
                        fontSize = 11.sp
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Surface(
                    onClick = { directUploadLauncher.launch(arrayOf("*/*")) },
                    shape = RoundedCornerShape(8.dp),
                    color = primaryAccent.copy(alpha = 0.14f),
                    border = BorderStroke(1.dp, primaryAccent.copy(alpha = 0.45f))
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            Icons.Filled.CloudUpload,
                            contentDescription = "Upload File",
                            tint = primaryAccent,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = "Upload",
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = FontWeight.Bold,
                                color = primaryAccent
                            )
                        )
                    }
                }
                Surface(
                    onClick = { webViewRef?.reload() },
                    shape = RoundedCornerShape(8.dp),
                    color = if (isDark) SedniumColors.Charcoal700 else SedniumColors.Gray100,
                    border = BorderStroke(1.dp, borderColor)
                ) {
                    Box(modifier = Modifier.padding(4.dp)) {
                        Icon(
                            Icons.Filled.Refresh,
                            contentDescription = "Reload Remote UI",
                            tint = textColor,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .background(if (isDark) SedniumColors.DarkBackground else SedniumColors.Milk)
        ) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    WebView(ctx).apply {
                        CookieManager.getInstance().setAcceptCookie(true)
                        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)

                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.allowFileAccess = false
                        @Suppress("DEPRECATION")
                        settings.allowFileAccessFromFileURLs = false
                        @Suppress("DEPRECATION")
                        settings.allowUniversalAccessFromFileURLs = false
                        settings.allowContentAccess = false
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            settings.safeBrowsingEnabled = true
                        }

                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: WebView?,
                                request: WebResourceRequest?
                            ): Boolean {
                                val target = request?.url
                                if (!isAllowedLoopbackUri(target, boundPort)) {
                                    statusBanner = "Blocked non-loopback URI"
                                    onStatusMessage("Blocked external URI: ${target?.toString().orEmpty()}")
                                    return true
                                }
                                return false
                            }
                        }

                        webChromeClient = object : WebChromeClient() {
                            override fun onShowFileChooser(
                                webView: WebView?,
                                filePathCallback: ValueCallback<Array<Uri>>?,
                                fileChooserParams: FileChooserParams?
                            ): Boolean {
                                return RemoteFileBridge.handleShowFileChooser(
                                    filePathCallback = filePathCallback,
                                    fileChooserParams = fileChooserParams,
                                    launchSafPicker = { mimeTypes, onResult ->
                                        pendingFileCallback = onResult
                                        safChooserLauncher.launch(mimeTypes)
                                    }
                                )
                            }
                        }

                        setDownloadListener { url, _, contentDisposition, mimeType, _ ->
                            val cookie = CookieManager.getInstance().getCookie("http://127.0.0.1:$boundPort")
                                ?: proxy.currentSessionCookieHeader()
                            scope.launch {
                                val res = withContext(Dispatchers.IO) {
                                    RemoteFileBridge.downloadToDevice(
                                        context = ctx,
                                        url = url,
                                        contentDisposition = contentDisposition,
                                        mimeType = mimeType,
                                        boundPort = boundPort,
                                        sessionCookie = cookie,
                                        onCreateDocumentFallback = { filename, _, tempFile ->
                                            pendingTempDownload = tempFile
                                            createDocLauncher.launch(filename)
                                        }
                                    )
                                }
                                res.onSuccess { savedName ->
                                    statusBanner = "Downloaded $savedName"
                                    onStatusMessage(statusBanner)
                                }.onFailure { err ->
                                    statusBanner = "Download blocked: ${err.message ?: "failed"}"
                                    onStatusMessage(statusBanner)
                                }
                            }
                        }

                        loadUrl(entryUrl)
                        webViewRef = this
                    }
                }
            )
        }
    }
}
