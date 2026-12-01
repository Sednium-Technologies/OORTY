@file:Suppress("UnsafeOptInUsageError")

package oorty.sednium.app.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Computer
import androidx.compose.material.icons.filled.FlashlightOff
import androidx.compose.material.icons.filled.FlashlightOn
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import oorty.sednium.app.markdown.MarkdownView
import oorty.sednium.app.remote.AndroidRemoteLoopbackProxy
import oorty.sednium.app.remote.RemoteUpstreamTarget
import oorty.sednium.app.remote.RemoteWebViewScreen
import oorty.sednium.app.remote.UpstreamHttpResponse
import oorty.sednium.app.sync.OortyMigrationContract
import oorty.sednium.app.sync.OortyPairingPayload
import oorty.sednium.app.sync.OortyRelayPairingInfo
import oorty.sednium.app.sync.RemoteChatMessage
import oorty.sednium.app.sync.RemoteChatTask
import oorty.sednium.app.sync.RemoteConnectionState
import oorty.sednium.app.sync.SavedPairedDevice
import oorty.sednium.app.sync.SyncJson
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.SedniumColors

private fun formatTimestamp(timestamp: Long): String {
    if (timestamp <= 0) return ""
    return runCatching {
        val dt = Instant.ofEpochMilli(timestamp).atZone(ZoneId.systemDefault())
        dt.format(DateTimeFormatter.ofPattern("HH:mm:ss"))
    }.getOrElse { "" }
}

private fun formatRelativeTime(timestamp: Long): String {
    if (timestamp <= 0) return ""
    val diff = System.currentTimeMillis() - timestamp
    return when {
        diff < 60_000 -> "just now"
        diff < 3_600_000 -> "${diff / 60_000}m ago"
        diff < 86_400_000 -> "${diff / 3_600_000}h ago"
        else -> "${diff / 86_400_000}d ago"
    }
}

enum class RemoteControlTab {
    NATIVE_CONSOLE,
    REMOTE_UI
}

internal fun resolveRemoteUpstreamTarget(
    customEndpointUrl: String,
    pairedDevice: SavedPairedDevice?,
    explicitTarget: RemoteUpstreamTarget?,
    bearerToken: String? = null
): RemoteUpstreamTarget {
    if (explicitTarget != null) return explicitTarget
    val normalizedToken = bearerToken?.trim()?.takeIf { it.isNotEmpty() }
    val trimmed = customEndpointUrl.trim()
    if (trimmed.isNotEmpty()) {
        val relay = pairedDevice?.relay
        return if ((trimmed.startsWith("ws://", ignoreCase = true) || trimmed.startsWith("wss://", ignoreCase = true)) && relay != null) {
            RemoteUpstreamTarget.RelayTunnel(relay.copy(url = trimmed), bearerToken = normalizedToken)
        } else {
            RemoteUpstreamTarget.DirectHttp(baseUrl = trimmed, authToken = normalizedToken)
        }
    }
    if (pairedDevice != null) {
        pairedDevice.relay?.let { return RemoteUpstreamTarget.RelayTunnel(it, bearerToken = normalizedToken) }
        val host = pairedDevice.hosts.firstOrNull { it.isNotBlank() } ?: pairedDevice.host
        if (host.isNotBlank()) {
            return RemoteUpstreamTarget.DirectHttp(
                baseUrl = "http://$host:${pairedDevice.port}",
                authToken = normalizedToken
            )
        }
    }
    return RemoteUpstreamTarget.InProcessHandler {
        UpstreamHttpResponse(
            statusCode = 503,
            headers = mapOf("Content-Type" to "text/html; charset=utf-8"),
            body = "<html><body><h3>No self-hosted desktop endpoint configured</h3><p>Pair with Desktop or enter a LAN, Tailscale, quick-tunnel, or sync-relay URL.</p></body></html>"
                .toByteArray(Charsets.UTF_8)
        )
    }
}

@Composable
fun RemoteControlScreen(
    onBack: () -> Unit,
    connectionState: RemoteConnectionState = RemoteConnectionState.IDLE,
    remoteTasks: List<RemoteChatTask> = emptyList(),
    selectedRemoteTaskId: String? = null,
    onSelectRemoteTaskId: (String) -> Unit = {},
    remoteMessages: List<RemoteChatMessage> = emptyList(),
    remoteMessage: String = "",
    includeRemoteApiKeys: Boolean = false,
    onToggleApiKeys: () -> Unit = {},
    includeAifDeviceKey: Boolean = false,
    onToggleAifDeviceKey: () -> Unit = {},
    pairedDevice: SavedPairedDevice? = null,
    remoteUpstreamTarget: RemoteUpstreamTarget? = null,
    onExportData: () -> Unit = {},
    onImportData: () -> Unit = {},
    onSendPrompt: (String) -> Unit = {},
    onStopPrompt: () -> Unit = {},
    onPairingPayload: (OortyPairingPayload) -> Unit = {},
    pairingCode: String? = null,
    onConfirmPairing: (String) -> Unit = {},
    onRefreshTasks: () -> Unit = {},
    onCreateTask: () -> Unit = {},
    sessionEstablished: Boolean = connectionState == RemoteConnectionState.CONNECTED
) {
    if (sessionEstablished &&
        connectionState != RemoteConnectionState.IDLE &&
        connectionState != RemoteConnectionState.ERROR
    ) {
        RemoteWorkspaceConsole(
            onBack = onBack,
            connectionState = connectionState,
            remoteTasks = remoteTasks,
            selectedRemoteTaskId = selectedRemoteTaskId,
            onSelectRemoteTaskId = onSelectRemoteTaskId,
            remoteMessages = remoteMessages,
            remoteMessage = remoteMessage,
            includeRemoteApiKeys = includeRemoteApiKeys,
            onToggleApiKeys = onToggleApiKeys,
            includeAifDeviceKey = includeAifDeviceKey,
            onToggleAifDeviceKey = onToggleAifDeviceKey,
            pairedDevice = pairedDevice,
            remoteUpstreamTarget = remoteUpstreamTarget,
            onExportData = onExportData,
            onImportData = onImportData,
            onSendPrompt = onSendPrompt,
            onStopPrompt = onStopPrompt,
            onRefreshTasks = onRefreshTasks,
            onCreateTask = onCreateTask
        )
    } else {
        RemotePairingScanner(
            onBack = onBack,
            onPairingPayload = onPairingPayload,
            pairingCode = pairingCode,
            onConfirmPairing = onConfirmPairing
        )
    }
}

@Composable
fun RemoteWorkspaceConsole(
    onBack: () -> Unit,
    connectionState: RemoteConnectionState,
    remoteTasks: List<RemoteChatTask>,
    selectedRemoteTaskId: String?,
    onSelectRemoteTaskId: (String) -> Unit,
    remoteMessages: List<RemoteChatMessage>,
    remoteMessage: String,
    includeRemoteApiKeys: Boolean,
    onToggleApiKeys: () -> Unit,
    includeAifDeviceKey: Boolean = false,
    onToggleAifDeviceKey: () -> Unit = {},
    pairedDevice: SavedPairedDevice? = null,
    remoteUpstreamTarget: RemoteUpstreamTarget? = null,
    onExportData: () -> Unit,
    onImportData: () -> Unit,
    onSendPrompt: (String) -> Unit,
    onStopPrompt: () -> Unit,
    onRefreshTasks: () -> Unit,
    onCreateTask: () -> Unit
) {
    val isDark = LocalSedniumIsDark.current
    val bgColor = if (isDark) SedniumColors.DarkBackground else SedniumColors.Milk
    val surfaceColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
    val cardBorderColor = if (isDark) SedniumColors.Charcoal700 else SedniumColors.Gray200
    val primaryAccent = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val textColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
    val textSecondaryColor = if (isDark) SedniumColors.Charcoal400 else SedniumColors.Charcoal500

    var selectedTab by remember { mutableStateOf(RemoteControlTab.NATIVE_CONSOLE) }
    var customUpstreamUrl by remember { mutableStateOf("") }
    var promptInput by remember { mutableStateOf("") }
    val listState = rememberLazyListState()

    LaunchedEffect(remoteMessages.size, remoteMessages.lastOrNull()?.content) {
        if (remoteMessages.isNotEmpty()) {
            listState.animateScrollToItem(remoteMessages.size - 1)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(bgColor)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
    ) {
        // Top Action Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Surface(
                onClick = onBack,
                shape = CircleShape,
                color = if (isDark) SedniumColors.Charcoal800 else SedniumColors.Gray100,
                border = BorderStroke(1.dp, cardBorderColor),
                modifier = Modifier.size(40.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back",
                        tint = textColor,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = "PC Remote Console",
                    color = textColor,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                )

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    val infiniteTransition = rememberInfiniteTransition(label = "pulseTransition")
                    val pulseAlpha by infiniteTransition.animateFloat(
                        initialValue = 0.35f,
                        targetValue = 1f,
                        animationSpec = infiniteRepeatable(
                            animation = tween(1000, easing = LinearEasing),
                            repeatMode = RepeatMode.Reverse
                        ),
                        label = "pulseAlpha"
                    )

                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(SedniumColors.Green500.copy(alpha = pulseAlpha))
                    )

                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = if (isDark) SedniumColors.Charcoal700 else SedniumColors.Gray200,
                        border = BorderStroke(0.5.dp, cardBorderColor)
                    ) {
                        Text(
                            text = "LAN WebSocket",
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = textSecondaryColor
                            )
                        )
                    }
                }
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Button(
                    onClick = onStopPrompt,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SedniumColors.Red600,
                        contentColor = Color.White
                    ),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                    modifier = Modifier.height(36.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            Icons.Filled.Stop,
                            contentDescription = "Abort Run",
                            modifier = Modifier.size(16.dp),
                            tint = Color.White
                        )
                        Text(
                            text = "Abort Run",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold)
                        )
                    }
                }

                Surface(
                    onClick = onRefreshTasks,
                    shape = CircleShape,
                    color = if (isDark) SedniumColors.Charcoal800 else SedniumColors.Gray100,
                    border = BorderStroke(1.dp, cardBorderColor),
                    modifier = Modifier.size(36.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            Icons.Filled.Refresh,
                            contentDescription = "Refresh Tasks",
                            tint = textColor,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }

        // Telemetry Strip
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = SedniumColors.Green500.copy(alpha = 0.15f),
                border = BorderStroke(1.dp, SedniumColors.Green500.copy(alpha = 0.4f))
            ) {
                Text(
                    text = "● ${connectionState.name}",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        color = SedniumColors.Green500,
                        fontSize = 11.sp
                    )
                )
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = surfaceColor,
                border = BorderStroke(1.dp, cardBorderColor)
            ) {
                Text(
                    text = "📋 ${remoteTasks.size} Tasks",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = textSecondaryColor,
                        fontSize = 11.sp
                    )
                )
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = surfaceColor,
                border = BorderStroke(1.dp, cardBorderColor)
            ) {
                Text(
                    text = "🔒 AES-GCM-256",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = primaryAccent,
                        fontSize = 11.sp
                    )
                )
            }

            Surface(
                onClick = onToggleApiKeys,
                shape = RoundedCornerShape(10.dp),
                color = if (includeRemoteApiKeys) primaryAccent.copy(alpha = 0.15f) else surfaceColor,
                border = BorderStroke(1.dp, if (includeRemoteApiKeys) primaryAccent else cardBorderColor)
            ) {
                Text(
                    text = if (includeRemoteApiKeys) "🔑 API Keys: Included" else "🔑 API Keys: Excluded",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        color = if (includeRemoteApiKeys) primaryAccent else textSecondaryColor,
                        fontSize = 11.sp
                    )
                )
            }

            Surface(
                onClick = onToggleAifDeviceKey,
                shape = RoundedCornerShape(10.dp),
                color = if (includeAifDeviceKey) primaryAccent.copy(alpha = 0.15f) else surfaceColor,
                border = BorderStroke(1.dp, if (includeAifDeviceKey) primaryAccent else cardBorderColor)
            ) {
                Text(
                    text = if (includeAifDeviceKey) "🗝️ AIF Key: Synced" else "🗝️ AIF Key: Excluded",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        color = if (includeAifDeviceKey) primaryAccent else textSecondaryColor,
                        fontSize = 11.sp
                    )
                )
            }
        }

        // Mode Switcher: Native Console vs Dedicated Remote UI WebView
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            listOf(
                RemoteControlTab.NATIVE_CONSOLE to "Native Console",
                RemoteControlTab.REMOTE_UI to "Remote UI"
            ).forEach { (tab, label) ->
                val active = selectedTab == tab
                Surface(
                    onClick = { selectedTab = tab },
                    shape = RoundedCornerShape(10.dp),
                    color = if (active) primaryAccent else surfaceColor,
                    border = BorderStroke(1.dp, if (active) primaryAccent else cardBorderColor),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(
                        text = label,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(vertical = 7.dp),
                        style = MaterialTheme.typography.labelMedium.copy(
                            fontWeight = FontWeight.Bold,
                            color = if (active) Color.White else textSecondaryColor
                        )
                    )
                }
            }
        }

        if (selectedTab == RemoteControlTab.REMOTE_UI) {
            val resolvedTarget = remember(customUpstreamUrl, pairedDevice, remoteUpstreamTarget) {
                resolveRemoteUpstreamTarget(customUpstreamUrl, pairedDevice, remoteUpstreamTarget)
            }
            val loopbackProxy = remember(resolvedTarget) {
                AndroidRemoteLoopbackProxy(upstream = resolvedTarget).apply { start() }
            }
            DisposableEffect(loopbackProxy) {
                onDispose { loopbackProxy.close() }
            }

            OutlinedTextField(
                value = customUpstreamUrl,
                onValueChange = { customUpstreamUrl = it },
                placeholder = {
                    Text(
                        text = "Optional self-hosted URL (LAN / Tailscale / https:// / wss://)",
                        style = MaterialTheme.typography.labelSmall,
                        color = textSecondaryColor
                    )
                },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = primaryAccent,
                    unfocusedBorderColor = cardBorderColor,
                    focusedContainerColor = surfaceColor,
                    unfocusedContainerColor = surfaceColor,
                    focusedTextColor = textColor,
                    unfocusedTextColor = textColor
                )
            )

            RemoteWebViewScreen(
                proxy = loopbackProxy,
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
            )
            return@Column
        }

        // PC Tasks / Workspaces Carousel
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "PC WORKSPACES",
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.sp,
                        color = textSecondaryColor
                    )
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (selectedRemoteTaskId != null) {
                        Text(
                            text = "Active: #${selectedRemoteTaskId.take(8)}",
                            style = MaterialTheme.typography.labelSmall.copy(color = primaryAccent)
                        )
                    }
                    Surface(
                        onClick = onCreateTask,
                        shape = RoundedCornerShape(8.dp),
                        color = primaryAccent.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, primaryAccent.copy(alpha = 0.45f))
                    ) {
                        Text(
                            text = "+ New Task",
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = FontWeight.Bold,
                                color = primaryAccent
                            )
                        )
                    }
                }
            }

            if (remoteTasks.isEmpty()) {
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 2.dp),
                    shape = RoundedCornerShape(12.dp),
                    color = surfaceColor,
                    border = BorderStroke(1.dp, cardBorderColor)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Icon(
                            Icons.Filled.Computer,
                            contentDescription = null,
                            tint = textSecondaryColor,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "No PC workspaces active. Tap refresh or start a session on desktop.",
                            style = MaterialTheme.typography.bodySmall,
                            color = textSecondaryColor
                        )
                    }
                }
            } else {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    items(remoteTasks, key = { it.taskId }) { task ->
                        val isSelected = (task.taskId == selectedRemoteTaskId)
                        Surface(
                            onClick = { onSelectRemoteTaskId(task.taskId) },
                            shape = RoundedCornerShape(14.dp),
                            color = if (isSelected) {
                                if (isDark) SedniumColors.Charcoal700 else primaryAccent.copy(alpha = 0.08f)
                            } else surfaceColor,
                            border = BorderStroke(
                                if (isSelected) 1.5.dp else 1.dp,
                                if (isSelected) primaryAccent else cardBorderColor
                            ),
                            modifier = Modifier.width(170.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    val statusText = task.status ?: "active"
                                    Surface(
                                        shape = RoundedCornerShape(6.dp),
                                        color = if (isSelected) primaryAccent.copy(alpha = 0.2f) else if (isDark) SedniumColors.Charcoal600 else SedniumColors.Gray200
                                    ) {
                                        Text(
                                            text = statusText.uppercase(),
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                            style = MaterialTheme.typography.labelSmall.copy(
                                                fontSize = 9.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isSelected) primaryAccent else textSecondaryColor
                                            )
                                        )
                                    }
                                    if (isSelected) {
                                        Icon(
                                            Icons.Filled.Check,
                                            contentDescription = "Selected",
                                            tint = primaryAccent,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }

                                Text(
                                    text = task.title.ifBlank { "Untitled Session" },
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.SemiBold,
                                        color = textColor
                                    ),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )

                                Text(
                                    text = formatRelativeTime(task.updatedAt),
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        color = textSecondaryColor,
                                        fontSize = 11.sp
                                    )
                                )
                            }
                        }
                    }
                }
            }
        }

        // Live Markdown Chat Streaming View
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (remoteMessages.isEmpty()) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 40.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Surface(
                                shape = CircleShape,
                                color = if (isDark) SedniumColors.Charcoal800 else SedniumColors.Gray100,
                                border = BorderStroke(1.dp, cardBorderColor),
                                modifier = Modifier.size(56.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        Icons.Filled.SmartToy,
                                        contentDescription = null,
                                        tint = primaryAccent,
                                        modifier = Modifier.size(28.dp)
                                    )
                                }
                            }
                            Text(
                                text = "Workspace Chat Snapshot",
                                style = MaterialTheme.typography.titleSmall.copy(
                                    fontWeight = FontWeight.Bold,
                                    color = textColor
                                )
                            )
                            Text(
                                text = if (selectedRemoteTaskId != null) "Send a prompt below to interact with this desktop session." else "Select a workspace from above to view chat history.",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = textSecondaryColor,
                                    textAlign = TextAlign.Center
                                ),
                                modifier = Modifier.padding(horizontal = 32.dp)
                            )
                        }
                    }
                }
            } else {
                items(remoteMessages, key = { it.id ?: "${it.timestamp}_${it.role}_${it.content.hashCode()}" }) { message ->
                    val isUser = message.role.equals("user", ignoreCase = true)
                    val roleLabel = if (isUser) "User" else "Desktop LLM"
                    val roleColor = if (isUser) SedniumColors.Blue400 else primaryAccent

                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = if (isUser) {
                            if (isDark) SedniumColors.Charcoal800 else SedniumColors.Gray100
                        } else {
                            if (isDark) Color(0xFF222222) else SedniumColors.White
                        },
                        border = BorderStroke(
                            1.dp,
                            if (isUser) cardBorderColor else primaryAccent.copy(alpha = 0.25f)
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            // Role Badge & Timestamp
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        if (isUser) Icons.Filled.Person else Icons.Filled.SmartToy,
                                        contentDescription = null,
                                        tint = roleColor,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text(
                                        text = roleLabel,
                                        style = MaterialTheme.typography.labelSmall.copy(
                                            fontWeight = FontWeight.Bold,
                                            color = roleColor
                                        )
                                    )
                                }
                                Text(
                                    text = formatTimestamp(message.timestamp),
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        color = textSecondaryColor,
                                        fontSize = 11.sp
                                    )
                                )
                            }

                            // Expandable Thought / Reasoning section
                            if (!message.thought.isNullOrBlank()) {
                                var isThoughtExpanded by remember(message.id ?: message.timestamp) { mutableStateOf(false) }
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = if (isDark) SedniumColors.Charcoal700 else SedniumColors.Gray100,
                                    border = BorderStroke(0.5.dp, cardBorderColor),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable { isThoughtExpanded = !isThoughtExpanded },
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Icon(
                                                    Icons.Filled.Psychology,
                                                    contentDescription = null,
                                                    tint = SedniumColors.Orange,
                                                    modifier = Modifier.size(14.dp)
                                                )
                                                Text(
                                                    text = "Reasoning & Memories",
                                                    style = MaterialTheme.typography.labelSmall.copy(
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = textSecondaryColor
                                                    )
                                                )
                                            }
                                            Icon(
                                                if (isThoughtExpanded) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                                                contentDescription = null,
                                                tint = textSecondaryColor,
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                        AnimatedVisibility(visible = isThoughtExpanded) {
                                            Column(modifier = Modifier.padding(top = 6.dp)) {
                                                HorizontalDivider(color = cardBorderColor, thickness = 0.5.dp)
                                                Text(
                                                    text = message.thought,
                                                    modifier = Modifier.padding(top = 6.dp),
                                                    style = MaterialTheme.typography.bodySmall.copy(
                                                        fontFamily = FontFamily.Monospace,
                                                        fontStyle = FontStyle.Italic,
                                                        fontSize = 12.sp,
                                                        color = if (isDark) SedniumColors.Gray300 else SedniumColors.Charcoal600
                                                    )
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            // Markdown Message Content
                            if (message.content.isNotBlank()) {
                                MarkdownView(
                                    content = message.content,
                                    isDark = isDark,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            } else {
                                Text(
                                    text = "Thinking on desktop hardware…",
                                    style = MaterialTheme.typography.bodySmall.copy(
                                        fontStyle = FontStyle.Italic,
                                        color = textSecondaryColor
                                    )
                                )
                            }
                        }
                    }
                }
            }
        }

        // Fast Command Chips
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                onClick = onStopPrompt,
                shape = RoundedCornerShape(8.dp),
                color = SedniumColors.Red600.copy(alpha = 0.15f),
                border = BorderStroke(1.dp, SedniumColors.Red600.copy(alpha = 0.4f))
            ) {
                Text(
                    text = "🛑 /stop",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        color = SedniumColors.Red600
                    )
                )
            }

            Surface(
                onClick = { onSendPrompt("/status") },
                shape = RoundedCornerShape(8.dp),
                color = surfaceColor,
                border = BorderStroke(1.dp, cardBorderColor)
            ) {
                Text(
                    text = "📊 /status",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = textColor
                    )
                )
            }

            Surface(
                onClick = {
                    promptInput = if (promptInput.isBlank()) "/plan " else "$promptInput /plan "
                },
                shape = RoundedCornerShape(8.dp),
                color = surfaceColor,
                border = BorderStroke(1.dp, cardBorderColor)
            ) {
                Text(
                    text = "📝 /plan",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = textColor
                    )
                )
            }

            Surface(
                onClick = onImportData,
                shape = RoundedCornerShape(8.dp),
                color = surfaceColor,
                border = BorderStroke(1.dp, cardBorderColor)
            ) {
                Text(
                    text = "🔄 Sync Data",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = primaryAccent
                    )
                )
            }
        }

        // Interactive Prompt Input Field & Send Button
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = promptInput,
                onValueChange = { promptInput = it },
                placeholder = {
                    Text(
                        text = if (selectedRemoteTaskId != null) "Message Desktop LLM…" else "Select workspace to chat…",
                        style = MaterialTheme.typography.bodyMedium,
                        color = textSecondaryColor
                    )
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(20.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = primaryAccent,
                    unfocusedBorderColor = cardBorderColor,
                    focusedContainerColor = surfaceColor,
                    unfocusedContainerColor = surfaceColor,
                    focusedTextColor = textColor,
                    unfocusedTextColor = textColor
                ),
                maxLines = 4
            )

            Surface(
                onClick = {
                    val prompt = promptInput.trim()
                    if (prompt.isNotBlank() && selectedRemoteTaskId != null) {
                        onSendPrompt(prompt)
                        promptInput = ""
                    }
                },
                enabled = promptInput.isNotBlank() && selectedRemoteTaskId != null,
                shape = CircleShape,
                color = if (promptInput.isNotBlank() && selectedRemoteTaskId != null) primaryAccent else cardBorderColor,
                modifier = Modifier.size(48.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.AutoMirrored.Filled.Send,
                        contentDescription = "Send Prompt",
                        tint = if (promptInput.isNotBlank() && selectedRemoteTaskId != null) Color.White else textSecondaryColor,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }

        // Data Transfer Card
        Surface(
            shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
            color = surfaceColor,
            border = BorderStroke(1.dp, cardBorderColor),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (remoteMessage.isNotBlank()) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            Icons.Filled.Sync,
                            contentDescription = null,
                            tint = primaryAccent,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = remoteMessage,
                            style = MaterialTheme.typography.labelSmall.copy(color = textSecondaryColor),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedButton(
                        onClick = onImportData,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, primaryAccent.copy(alpha = 0.5f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = primaryAccent),
                        modifier = Modifier.weight(1f)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(
                                Icons.Filled.CloudDownload,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Text("Receive PC Data", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold))
                        }
                    }

                    Button(
                        onClick = onExportData,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = primaryAccent,
                            contentColor = Color.White
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(
                                Icons.Filled.CloudUpload,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Text("Send Phone Data", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold))
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun RemotePairingScanner(
    onBack: () -> Unit,
    onPairingPayload: (OortyPairingPayload) -> Unit,
    pairingCode: String? = null,
    onConfirmPairing: (String) -> Unit = {}
) {
    val context = LocalContext.current
    val previewView = remember { PreviewView(context) }
    val executor = remember { Executors.newSingleThreadExecutor() }
    val scanner = remember {
        BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .build()
        )
    }
    val cameraProviderRef = remember { arrayOfNulls<ProcessCameraProvider>(1) }
    var camera by remember { mutableStateOf<Camera?>(null) }
    var isTorchOn by remember { mutableStateOf(false) }
    val delivered = remember { AtomicBoolean(false) }

    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        )
    }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted -> hasCameraPermission = granted }

    LaunchedEffect(Unit) {
        if (!hasCameraPermission) permissionLauncher.launch(Manifest.permission.CAMERA)
    }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { camera?.cameraControl?.enableTorch(false) }
            cameraProviderRef[0]?.unbindAll()
            scanner.close()
            executor.shutdownNow()
        }
    }

    LaunchedEffect(hasCameraPermission) {
        if (!hasCameraPermission) return@LaunchedEffect
        val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
        cameraProviderFuture.addListener(
            {
                val cameraProvider = cameraProviderFuture.get()
                cameraProviderRef[0] = cameraProvider
                val lifecycleOwner = context as? LifecycleOwner ?: return@addListener
                val preview = Preview.Builder().build().also {
                    it.surfaceProvider = previewView.surfaceProvider
                }
                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                analysis.setAnalyzer(executor) { imageProxy ->
                    val mediaImage = imageProxy.image
                    if (mediaImage == null || delivered.get()) {
                        imageProxy.close()
                    } else {
                        val image = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
                        scanner.process(image)
                            .addOnSuccessListener { barcodes ->
                                val raw = barcodes.firstNotNullOfOrNull { it.rawValue } ?: return@addOnSuccessListener
                                runCatching {
                                    SyncJson.decodeFromString<OortyPairingPayload>(raw).also {
                                        OortyMigrationContract.validatePairingPayload(it)
                                    }
                                }.onSuccess { payload ->
                                    if (delivered.compareAndSet(false, true)) onPairingPayload(payload)
                                }
                            }
                            .addOnCompleteListener { imageProxy.close() }
                    }
                }
                runCatching {
                    cameraProvider.unbindAll()
                    val boundCamera = cameraProvider.bindToLifecycle(
                        lifecycleOwner,
                        CameraSelector.DEFAULT_BACK_CAMERA,
                        preview,
                        analysis
                    )
                    camera = boundCamera
                }
            },
            ContextCompat.getMainExecutor(context)
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        if (hasCameraPermission) {
            // Live camera preview layer
            AndroidView(
                factory = { previewView },
                modifier = Modifier.fillMaxSize()
            )

            // Scrim overlay with centered viewfinder cutout
            val reticleSize = 260.dp
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
            ) {
                // Dim exterior
                drawRect(color = Color(0x99000000))

                val reticlePx = reticleSize.toPx()
                val left = (size.width - reticlePx) / 2f
                val top = (size.height - reticlePx) / 2f
                val cornerRadius = CornerRadius(24.dp.toPx(), 24.dp.toPx())

                // Punch out clear rounded window for scanning
                drawRoundRect(
                    color = Color.Transparent,
                    topLeft = Offset(left, top),
                    size = Size(reticlePx, reticlePx),
                    cornerRadius = cornerRadius,
                    blendMode = BlendMode.Clear
                )
            }

            // Viewfinder reticle overlay (corner brackets & animated scan beam)
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                val infiniteTransition = rememberInfiniteTransition(label = "scanBeam")
                val scanProgress by infiniteTransition.animateFloat(
                    initialValue = 0.05f,
                    targetValue = 0.95f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(durationMillis = 2000, easing = LinearEasing),
                        repeatMode = RepeatMode.Reverse
                    ),
                    label = "beamOffset"
                )

                // Reticle frame
                Box(
                    modifier = Modifier
                        .size(reticleSize)
                        .clip(RoundedCornerShape(24.dp))
                ) {
                    // Precision corner brackets
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val stroke = 3.5.dp.toPx()
                        val cornerLen = 28.dp.toPx()
                        val r = 24.dp.toPx()
                        val accentColor = SedniumColors.Orange
                        val w = size.width
                        val h = size.height

                        // Top-Left bracket
                        val pathTL = Path().apply {
                            moveTo(0f, cornerLen)
                            lineTo(0f, r)
                            arcTo(
                                rect = Rect(0f, 0f, r * 2, r * 2),
                                startAngleDegrees = 180f,
                                sweepAngleDegrees = 90f,
                                forceMoveTo = false
                            )
                            lineTo(cornerLen, 0f)
                        }
                        drawPath(pathTL, color = accentColor, style = Stroke(width = stroke, cap = StrokeCap.Round))

                        // Top-Right bracket
                        val pathTR = Path().apply {
                            moveTo(w - cornerLen, 0f)
                            lineTo(w - r, 0f)
                            arcTo(
                                rect = Rect(w - r * 2, 0f, w, r * 2),
                                startAngleDegrees = 270f,
                                sweepAngleDegrees = 90f,
                                forceMoveTo = false
                            )
                            lineTo(w, cornerLen)
                        }
                        drawPath(pathTR, color = accentColor, style = Stroke(width = stroke, cap = StrokeCap.Round))

                        // Bottom-Left bracket
                        val pathBL = Path().apply {
                            moveTo(0f, h - cornerLen)
                            lineTo(0f, h - r)
                            arcTo(
                                rect = Rect(0f, h - r * 2, r * 2, h),
                                startAngleDegrees = 180f,
                                sweepAngleDegrees = -90f,
                                forceMoveTo = false
                            )
                            lineTo(cornerLen, h)
                        }
                        drawPath(pathBL, color = accentColor, style = Stroke(width = stroke, cap = StrokeCap.Round))

                        // Bottom-Right bracket
                        val pathBR = Path().apply {
                            moveTo(w - cornerLen, h)
                            lineTo(w - r, h)
                            arcTo(
                                rect = Rect(w - r * 2, h - r * 2, w, h),
                                startAngleDegrees = 90f,
                                sweepAngleDegrees = -90f,
                                forceMoveTo = false
                            )
                            lineTo(w, h - cornerLen)
                        }
                        drawPath(pathBR, color = accentColor, style = Stroke(width = stroke, cap = StrokeCap.Round))
                    }

                    // Animated laser beam with soft vertical glow
                    val beamY = (reticleSize - 16.dp) * scanProgress
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .offset(y = beamY)
                            .height(2.5.dp)
                            .padding(horizontal = 8.dp)
                            .background(
                                Brush.horizontalGradient(
                                    colors = listOf(
                                        Color.Transparent,
                                        SedniumColors.Orange.copy(alpha = 0.6f),
                                        SedniumColors.Orange,
                                        SedniumColors.Orange.copy(alpha = 0.6f),
                                        Color.Transparent
                                    )
                                )
                            )
                    )
                }

                // Instructions pill floating below viewfinder
                if (pairingCode == null) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = Color(0xD91A1A1A),
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.15f)),
                        modifier = Modifier
                            .align(Alignment.Center)
                            .offset(y = (reticleSize / 2) + 40.dp)
                            .padding(horizontal = 24.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Icon(
                                Icons.Filled.QrCodeScanner,
                                contentDescription = null,
                                tint = SedniumColors.Orange,
                                modifier = Modifier.size(20.dp)
                            )
                            Column {
                                Text(
                                    text = "Point camera at Oorty PC QR Code",
                                    color = Color.White,
                                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold)
                                )
                                Text(
                                    text = "Desktop: Settings → Remote & LAN Sync",
                                    color = Color.White.copy(alpha = 0.65f),
                                    style = MaterialTheme.typography.labelSmall
                                )
                            }
                        }
                    }
                }
            }
        } else {
            // Camera permission required card
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(32.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Surface(
                    modifier = Modifier.size(72.dp),
                    shape = CircleShape,
                    color = SedniumColors.Charcoal800,
                    border = BorderStroke(1.dp, SedniumColors.Orange.copy(alpha = 0.4f))
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            Icons.Filled.CameraAlt,
                            contentDescription = null,
                            tint = SedniumColors.Orange,
                            modifier = Modifier.size(36.dp)
                        )
                    }
                }
                Spacer(Modifier.height(20.dp))
                Text(
                    "Camera Access Required",
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                    color = Color.White,
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    "Oorty uses your camera to scan the desktop pairing QR code for zero-configuration LAN sync.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Color.White.copy(alpha = 0.7f),
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(28.dp))
                Button(
                    onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SedniumColors.Orange,
                        contentColor = Color.White
                    ),
                    modifier = Modifier.fillMaxWidth(0.8f)
                ) {
                    Text(
                        "Grant Permission",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold)
                    )
                }
            }
        }

        // Top Navigation & Action Bar with statusBarsPadding
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Surface(
                onClick = onBack,
                shape = CircleShape,
                color = Color(0x66000000),
                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.2f)),
                modifier = Modifier.size(44.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back",
                        tint = Color.White,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }

            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    text = "Oorty LAN Sync",
                    color = Color.White,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                )
                Text(
                    text = "Scan PC pairing QR code",
                    color = Color.White.copy(alpha = 0.7f),
                    style = MaterialTheme.typography.labelSmall
                )
            }

            Surface(
                onClick = {
                    if (camera?.cameraInfo?.hasFlashUnit() == true) {
                        val next = !isTorchOn
                        isTorchOn = next
                        camera?.cameraControl?.enableTorch(next)
                    }
                },
                shape = CircleShape,
                color = if (isTorchOn) SedniumColors.Orange else Color(0x66000000),
                border = BorderStroke(1.dp, if (isTorchOn) SedniumColors.Orange else Color.White.copy(alpha = 0.2f)),
                modifier = Modifier.size(44.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        if (isTorchOn) Icons.Filled.FlashlightOn else Icons.Filled.FlashlightOff,
                        contentDescription = "Torch",
                        tint = Color.White,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }

        // Bottom Pairing Code Confirmation Card
        if (pairingCode != null) {
            Surface(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 20.dp)
                    .fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                color = SedniumColors.Charcoal800,
                border = BorderStroke(1.5.dp, SedniumColors.Orange),
                shadowElevation = 8.dp
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .clip(CircleShape)
                                .background(SedniumColors.Orange.copy(alpha = 0.2f)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                Icons.Filled.Check,
                                contentDescription = null,
                                tint = SedniumColors.Orange,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                        Text(
                            "Pairing Code Detected",
                            style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                            color = Color.White
                        )
                    }

                    // 6-digit code pill
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = SedniumColors.Charcoal900,
                        border = BorderStroke(1.dp, SedniumColors.Orange.copy(alpha = 0.3f)),
                        modifier = Modifier.padding(vertical = 4.dp)
                    ) {
                        Text(
                            text = pairingCode,
                            modifier = Modifier.padding(horizontal = 24.dp, vertical = 10.dp),
                            color = SedniumColors.Orange,
                            style = MaterialTheme.typography.headlineMedium.copy(
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 4.sp
                            )
                        )
                    }

                    Text(
                        text = "Verify that this code matches the verification code shown on your Oorty PC screen before confirming.",
                        color = Color.White.copy(alpha = 0.7f),
                        style = MaterialTheme.typography.bodySmall,
                        textAlign = TextAlign.Center
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        OutlinedButton(
                            onClick = onBack,
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.25f)),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)
                        ) {
                            Text("Cancel", style = MaterialTheme.typography.labelLarge)
                        }
                        Button(
                            onClick = { onConfirmPairing(pairingCode) },
                            modifier = Modifier.weight(1.4f),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = SedniumColors.Orange,
                                contentColor = Color.White
                            )
                        ) {
                            Text(
                                "Approve Pairing",
                                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold)
                            )
                        }
                    }
                }
            }
        }
    }
}
