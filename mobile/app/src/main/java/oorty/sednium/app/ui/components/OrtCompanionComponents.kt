package oorty.sednium.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Close
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.FileProvider
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import android.content.Intent
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.lazy.rememberLazyListState
import oorty.sednium.app.aif.AifDecryptedBlock
import oorty.sednium.app.aif.AifInspectionSummary
import oorty.sednium.app.aif.AifV4Store
import oorty.sednium.app.aif.DeviceAifKeyStore
import oorty.sednium.app.aif.OrbitalRing
import oorty.sednium.app.model.MissionCardState
import oorty.sednium.app.model.OortsMissionCard
import oorty.sednium.app.model.OrtConfig
import oorty.sednium.app.model.OrtReminder
import oorty.sednium.app.pty.OortyPtyBridge
import oorty.sednium.app.ui.theme.SedniumColors
import oorty.sednium.app.workspace.LocalWorkspaceManager
import oorty.sednium.app.workspace.WorkspaceEntry

// Canonical Sednium Layout Primitives
private val HairlineBorder = BorderStroke(1.dp, Color(0x1AFFFFFF))
private val HairlineBorderOrange = BorderStroke(1.dp, Color(0x33EC5E27))
private val MinTouchTarget = 48.dp

/**
 * Ambient companion status bar (56dp height) placed in top bar or header.
 */
@Composable
fun OrtCompanionHeader(
    status: String,
    aifBlockCount: Int,
    onOpenHud: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .height(56.dp)
            .clickable(onClick = onOpenHud),
        color = SedniumColors.DarkBackground,
        border = HairlineBorder
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                // Inseparable Brand Pair: Orange dot + Milk White text
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .background(SedniumColors.Orange, CircleShape)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "ORT // $status",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Milk,
                    fontSize = 12.sp,
                    letterSpacing = 1.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            Surface(
                color = SedniumColors.DarkSurface,
                shape = RoundedCornerShape(2.dp),
                border = HairlineBorderOrange
            ) {
                Text(
                    text = "AIF: $aifBlockCount",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Orange,
                    fontSize = 11.sp,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

/**
 * Introspective thought reflection rendered in Crimson Pro / Serif Italic
 * flanked by a 2dp Sednium Orange hairline left rule.
 */
@Composable
fun OrtThoughtReflection(
    reflectionText: String,
    modifier: Modifier = Modifier
) {
    if (reflectionText.isBlank()) return

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp)
    ) {
        // Sednium Orange Hairline Left Rule
        Box(
            modifier = Modifier
                .width(2.dp)
                .height(IntrinsicSize.Min)
                .background(SedniumColors.Orange)
        )
        Spacer(modifier = Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "[// ORT REFLECTION]",
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
                color = SedniumColors.Orange,
                letterSpacing = 1.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = reflectionText,
                fontFamily = FontFamily.Serif,
                fontStyle = FontStyle.Italic,
                color = SedniumColors.Milk.copy(alpha = 0.85f),
                fontSize = 13.sp,
                lineHeight = 19.sp
            )
        }
    }
}

/**
 * Thumb-Zone Oorts swarm telemetry chip (48dp min touch target).
 */
@Composable
fun OortsSwarmChip(
    activeWorkerCount: Int,
    elapsedSeconds: Float,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .height(MinTouchTarget)
            .clickable(onClick = onClick),
        color = SedniumColors.DarkSurface,
        shape = RoundedCornerShape(4.dp),
        border = HairlineBorderOrange
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .background(SedniumColors.Orange, CircleShape)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "OORTS // $activeWorkerCount ACTIVE WORKER${if (activeWorkerCount != 1) "S" else ""}",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Milk,
                    fontSize = 11.sp,
                    letterSpacing = 0.5.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            Text(
                text = "%.1fs".format(elapsedSeconds),
                fontFamily = FontFamily.Monospace,
                color = SedniumColors.Orange,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}

/**
 * Expandable Bottom Sheet / Drawer for Oorts Swarm Telemetry.
 * Features 48dp touch targets, SWARM / TRACE / LOGS tabs, and Permission Approval Cards.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OortsSwarmBottomSheet(
    cards: List<OortsMissionCard>,
    isVisible: Boolean,
    onDismiss: () -> Unit,
    onResolvePermission: (cardId: String, requestId: String, decision: String) -> Unit,
    onPauseSwarm: () -> Unit = {},
    onAbortSwarm: () -> Unit = {},
    terminalLogs: List<String> = emptyList()
) {
    if (!isVisible) return

    var selectedTab by remember { mutableStateOf(0) } // 0: SWARM, 1: WORKSPACE, 2: TERMINAL, 3: AIF MEMORY
    val tabTitles = listOf("SWARM (${cards.size})", "WORKSPACE", "TERMINAL", "AIF MEMORY")

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = SedniumColors.DarkSurface,
        scrimColor = Color.Black.copy(alpha = 0.7f),
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(vertical = 10.dp)
                    .width(40.dp)
                    .height(4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(SedniumColors.Orange.copy(alpha = 0.6f))
            )
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.85f)
                .padding(horizontal = 16.dp, vertical = 8.dp)
        ) {
            // Header bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(MinTouchTarget),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "OORTS SWARM DECK",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Milk,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.sp
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = onPauseSwarm,
                        modifier = Modifier.height(36.dp),
                        border = HairlineBorder,
                        contentPadding = PaddingValues(horizontal = 12.dp)
                    ) {
                        Text("PAUSE", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Milk)
                    }
                    Button(
                        onClick = onAbortSwarm,
                        modifier = Modifier.height(36.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Red700),
                        contentPadding = PaddingValues(horizontal = 12.dp)
                    ) {
                        Text("ABORT", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.White)
                    }
                }
            }

            // Segmented Tab Row with min 48dp touch targets
            TabRow(
                selectedTabIndex = selectedTab,
                containerColor = SedniumColors.DarkBackground,
                contentColor = SedniumColors.Orange,
                divider = { Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(Color(0x1AFFFFFF))) }
            ) {
                tabTitles.forEachIndexed { index, title ->
                    Tab(
                        selected = selectedTab == index,
                        onClick = { selectedTab = index },
                        modifier = Modifier.height(MinTouchTarget),
                        text = {
                            Text(
                                text = title,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 11.sp,
                                fontWeight = if (selectedTab == index) FontWeight.Bold else FontWeight.Normal
                            )
                        }
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Inline High-Risk Permission Approval Card
            val pendingRequests = cards.flatMap { card ->
                card.permissionRequests.filter { it.status == "pending" }.map { card.id to it }
            }

            if (pendingRequests.isNotEmpty()) {
                pendingRequests.forEach { (cardId, request) ->
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 12.dp),
                        color = Color(0xFF261010),
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, SedniumColors.Red500)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "PERMISSION REQUIRED // ${request.riskLevel.name} RISK",
                                fontFamily = FontFamily.Monospace,
                                color = SedniumColors.Red500,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = "Tool: ${request.toolName}",
                                fontFamily = FontFamily.Monospace,
                                color = SedniumColors.Milk,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                            if (request.justification.isNotBlank()) {
                                Text(
                                    text = request.justification,
                                    fontFamily = FontFamily.SansSerif,
                                    color = SedniumColors.Milk.copy(alpha = 0.7f),
                                    fontSize = 11.sp
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Button(
                                    onClick = { onResolvePermission(cardId, request.requestId, "allowed_once") },
                                    modifier = Modifier.weight(1f).height(MinTouchTarget),
                                    colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                                ) {
                                    Text("ALLOW ONCE", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.White)
                                }
                                OutlinedButton(
                                    onClick = { onResolvePermission(cardId, request.requestId, "denied") },
                                    modifier = Modifier.weight(1f).height(MinTouchTarget),
                                    border = BorderStroke(1.dp, SedniumColors.Red500)
                                ) {
                                    Text("DENY", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Red500)
                                }
                            }
                        }
                    }
                }
            }

            // Tab Content
            when (selectedTab) {
                0 -> { // SWARM MATRIX
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (cards.isEmpty()) {
                            item {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(32.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "No mission cards active in swarm",
                                        fontFamily = FontFamily.Monospace,
                                        color = SedniumColors.Milk.copy(alpha = 0.4f),
                                        fontSize = 12.sp
                                    )
                                }
                            }
                        } else {
                            items(cards) { card ->
                                Surface(
                                    modifier = Modifier.fillMaxWidth(),
                                    color = SedniumColors.DarkBackground,
                                    shape = RoundedCornerShape(4.dp),
                                    border = HairlineBorder
                                ) {
                                    Column(modifier = Modifier.padding(12.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = card.title,
                                                fontFamily = FontFamily.SansSerif,
                                                fontWeight = FontWeight.Bold,
                                                color = SedniumColors.Milk,
                                                fontSize = 13.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f)
                                            )
                                            val stateColor = when (card.state) {
                                                MissionCardState.VERIFIED -> Color(0xFF34D399)
                                                MissionCardState.FAILED, MissionCardState.CANCELLED -> SedniumColors.Red500
                                                MissionCardState.NEEDS_YOU -> Color(0xFFFBBF24)
                                                MissionCardState.WORKING -> SedniumColors.Orange
                                                else -> SedniumColors.Milk.copy(alpha = 0.5f)
                                            }
                                            Text(
                                                text = "[${card.state.name}]",
                                                fontFamily = FontFamily.Monospace,
                                                color = stateColor,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(
                                                text = "ROLE: ${card.assignedRole.name}",
                                                fontFamily = FontFamily.Monospace,
                                                color = SedniumColors.Milk.copy(alpha = 0.6f),
                                                fontSize = 10.sp
                                            )
                                            Text(
                                                text = "TURNS: ${card.turnCount}/${card.maxTurns}",
                                                fontFamily = FontFamily.Monospace,
                                                color = SedniumColors.Milk.copy(alpha = 0.6f),
                                                fontSize = 10.sp
                                            )
                                        }
                                        if (card.receipt != null) {
                                            Spacer(modifier = Modifier.height(4.dp))
                                            Text(
                                                text = "RECEIPT: exit ${card.receipt.exitCode} (${card.receipt.durationMs}ms)",
                                                fontFamily = FontFamily.Monospace,
                                                color = if (card.receipt.status == "verified") Color(0xFF34D399) else SedniumColors.Red500,
                                                fontSize = 9.sp
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                1 -> { // HARNESS² WORKSPACE FILESYSTEM
                    HarnessWorkspaceTab()
                }

                2 -> { // TERMUX-STYLE INTERACTIVE SHELL TERMINAL
                    HarnessTerminalTab()
                }

                3 -> { // AIF .AI MEMORY FORMAT MANAGER
                    HarnessAifMemoryTab()
                }
            }
        }
    }
}

/**
 * Harness² Agent-Driven Workspace Filesystem Manager.
 * Strictly path-jailed under `filesDir/workspace` via [LocalWorkspaceManager].
 */
@Composable
fun HarnessWorkspaceTab(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val workspaceManager = remember(context) { LocalWorkspaceManager(context) }

    var entries by remember { mutableStateOf(listOf<WorkspaceEntry>()) }
    var selectedEntry by remember { mutableStateOf<WorkspaceEntry?>(null) }
    var fileContent by remember { mutableStateOf("") }
    var showNewFileDialog by remember { mutableStateOf(false) }
    var newFileName by remember { mutableStateOf("") }

    fun refreshFiles() {
        entries = runCatching {
            workspaceManager.listTree(recursive = true, maxDepth = 4)
                .filter { !it.isDirectory }
        }.getOrElse { emptyList() }
    }

    LaunchedEffect(Unit) {
        refreshFiles()
    }

    Column(modifier = modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "HARNESS² WORKSPACE // ${entries.size} FILE${if (entries.size != 1) "S" else ""}",
                fontFamily = FontFamily.Monospace,
                color = SedniumColors.Orange,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { showNewFileDialog = true },
                    modifier = Modifier.height(34.dp),
                    border = HairlineBorderOrange,
                    contentPadding = PaddingValues(horizontal = 10.dp)
                ) {
                    Text("+ New File", fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Milk)
                }
                IconButton(
                    onClick = { refreshFiles() },
                    modifier = Modifier.size(34.dp)
                ) {
                    Icon(
                        Icons.Filled.Refresh,
                        contentDescription = "Refresh",
                        tint = SedniumColors.Orange,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }
        }

        if (entries.isEmpty()) {
            Box(
                modifier = Modifier.fillMaxWidth().weight(1f),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Workspace is empty. Create a file or let an agent generate one.",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    color = Color.Gray
                )
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(entries, key = { it.relativePath }) { entry ->
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                selectedEntry = entry
                                fileContent = runCatching {
                                    workspaceManager.resolveSafe(entry.relativePath).readText()
                                }.getOrElse { e -> "Error reading file: ${e.message}" }
                            },
                        color = SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = HairlineBorder
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = entry.relativePath,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = SedniumColors.Milk,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "workspace/${entry.relativePath} • ${entry.sizeBytes} B",
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 10.sp,
                                    color = Color.Gray
                                )
                            }
                            Text(
                                text = "EDIT",
                                fontFamily = FontFamily.Monospace,
                                fontSize = 10.sp,
                                color = SedniumColors.Orange,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }
    }

    // Create New File Dialog
    if (showNewFileDialog) {
        Dialog(onDismissRequest = { showNewFileDialog = false }) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(8.dp),
                color = SedniumColors.DarkSurface,
                border = HairlineBorderOrange
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("CREATE NEW FILE", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = SedniumColors.Orange, fontSize = 12.sp)
                    Spacer(modifier = Modifier.height(10.dp))
                    OutlinedTextField(
                        value = newFileName,
                        onValueChange = { newFileName = it },
                        label = { Text("Filename (e.g. script.sh, notes.md)", fontFamily = FontFamily.Monospace, fontSize = 11.sp) },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true
                    )
                    Spacer(modifier = Modifier.height(14.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = { showNewFileDialog = false }) {
                            Text("Cancel", color = Color.Gray)
                        }
                        Spacer(modifier = Modifier.width(8.dp))
                        Button(
                            onClick = {
                                if (newFileName.isNotBlank()) {
                                    runCatching {
                                        workspaceManager.writeFileAtomic(newFileName.trim(), "")
                                        newFileName = ""
                                        showNewFileDialog = false
                                        refreshFiles()
                                    }.onFailure { err ->
                                        Toast.makeText(context, err.message ?: "Invalid workspace path", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                        ) {
                            Text("Create", color = Color.White)
                        }
                    }
                }
            }
        }
    }

    // File Editor / Viewer Dialog
    if (selectedEntry != null) {
        val target = selectedEntry!!
        Dialog(onDismissRequest = { selectedEntry = null }) {
            Surface(
                modifier = Modifier.fillMaxWidth().fillMaxHeight(0.85f),
                shape = RoundedCornerShape(8.dp),
                color = SedniumColors.DarkSurface,
                border = HairlineBorderOrange
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = target.name,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = SedniumColors.Milk,
                            fontSize = 13.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        IconButton(onClick = { selectedEntry = null }) {
                            Icon(Icons.Filled.Close, contentDescription = "Close", tint = SedniumColors.Orange)
                        }
                    }
                    Text(
                        text = "workspace/${target.relativePath}",
                        fontFamily = FontFamily.Monospace,
                        color = Color.Gray,
                        fontSize = 9.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedTextField(
                        value = fileContent,
                        onValueChange = { fileContent = it },
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        textStyle = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Milk)
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedButton(
                            onClick = {
                                runCatching {
                                    workspaceManager.deleteSafe(target.relativePath)
                                    selectedEntry = null
                                    refreshFiles()
                                    Toast.makeText(context, "File deleted", Toast.LENGTH_SHORT).show()
                                }.onFailure { err ->
                                    Toast.makeText(context, err.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                                }
                            },
                            border = BorderStroke(1.dp, SedniumColors.Red500)
                        ) {
                            Text("Delete", color = SedniumColors.Red500, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                        }
                        Button(
                            onClick = {
                                runCatching {
                                    workspaceManager.writeFileAtomic(target.relativePath, fileContent)
                                    selectedEntry = null
                                    refreshFiles()
                                    Toast.makeText(context, "Saved changes", Toast.LENGTH_SHORT).show()
                                }.onFailure { err ->
                                    Toast.makeText(context, err.message ?: "Save failed", Toast.LENGTH_SHORT).show()
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                        ) {
                            Text("Save", color = Color.White, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}

/**
 * Persistent POSIX PTY Interactive Terminal Composable (`OortyPtyBridge` + `oorty_pty.cpp`).
 * Streams live bytes, preserves `cd` and env vars across commands, and provides
 * `Ctrl+C`, `Tab`, `Up`, and `Clear` quick keys.
 */
@Composable
fun HarnessTerminalTab(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val workspaceManager = remember(context) { LocalWorkspaceManager(context) }
    val ptyBridge = remember(context) { OortyPtyBridge.getInstance(context) }
    val sessionId = OortyPtyBridge.INTERACTIVE_TERMINAL_SESSION_ID
    val listState = rememberLazyListState()

    var commandInput by remember { mutableStateOf("") }
    var commandHistory by remember { mutableStateOf(listOf<String>()) }
    var historyCursor by remember { mutableStateOf(-1) }
    var currentCwd by remember { mutableStateOf(workspaceManager.rootDir.absolutePath) }
    var ptyConnected by remember { mutableStateOf(false) }
    var ptyError by remember { mutableStateOf<String?>(null) }
    var terminalLines by remember {
        mutableStateOf(
            listOf(
                "Oorty Persistent POSIX PTY v3.5",
                "Jail root: ${workspaceManager.rootDir.absolutePath}"
            )
        )
    }

    LaunchedEffect(sessionId) {
        val initResult = withContext(Dispatchers.IO) {
            runCatching {
                ptyBridge.getOrCreateSession(sessionId, workspaceManager.rootDir)
            }
        }
        initResult.onSuccess { state ->
            ptyConnected = state.isAlive
            currentCwd = state.cwd
            ptyError = null
            ptyBridge.outputFlow(sessionId).collect { chunk ->
                val text = chunk.toString(Charsets.UTF_8)
                    .replace(Regex("\u001B\\[[0-9;?]*[A-Za-z]"), "")
                    .replace("\r\n", "\n")
                    .replace('\r', '\n')
                val newLines = text.split('\n').filterIndexed { idx, line ->
                    !(idx == text.split('\n').lastIndex && line.isEmpty())
                }
                if (newLines.isNotEmpty()) {
                    terminalLines = (terminalLines + newLines).takeLast(400)
                }
            }
        }.onFailure { err ->
            ptyConnected = false
            ptyError = err.message ?: "POSIX PTY unavailable"
            terminalLines = terminalLines + "[PTY Error: ${ptyError}]"
        }
    }

    LaunchedEffect(terminalLines.size) {
        if (terminalLines.isNotEmpty()) {
            listState.animateScrollToItem(terminalLines.lastIndex)
        }
    }

    fun sendLine(rawCmd: String) {
        val trimmed = rawCmd.trim()
        if (trimmed.isEmpty()) return
        commandHistory = (commandHistory + trimmed).takeLast(50)
        historyCursor = -1
        commandInput = ""

        if (trimmed.startsWith("cd ")) {
            val targetArg = trimmed.removePrefix("cd ").trim()
            if (targetArg.isNotEmpty()) {
                runCatching { workspaceManager.resolveSafe(targetArg) }
                    .onSuccess { resolved -> currentCwd = resolved.absolutePath }
            }
        }

        scope.launch(Dispatchers.IO) {
            if (!ptyConnected) {
                runCatching {
                    val state = ptyBridge.getOrCreateSession(sessionId, workspaceManager.rootDir)
                    ptyConnected = state.isAlive
                    currentCwd = state.cwd
                }
            }
            val ok = ptyBridge.write(sessionId, "$trimmed\n")
            if (!ok) {
                withContext(Dispatchers.Main) {
                    terminalLines = (terminalLines + "[PTY write failed — session disconnected]").takeLast(400)
                }
            }
        }
    }

    Column(modifier = modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = if (ptyConnected) "PTY LIVE // $currentCwd" else "PTY OFFLINE // ${ptyError ?: "initializing"}",
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
                color = if (ptyConnected) Color(0xFF34D399) else SedniumColors.Red500,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            Text(
                text = "CWD PERSIST",
                fontFamily = FontFamily.Monospace,
                fontSize = 9.sp,
                color = SedniumColors.Orange
            )
        }

        Surface(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            color = Color(0xFF090A0C),
            shape = RoundedCornerShape(4.dp),
            border = HairlineBorder
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize().padding(8.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                items(terminalLines) { line ->
                    Text(
                        text = line,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.sp,
                        color = if (line.startsWith("$ ") || line.startsWith("# ")) SedniumColors.Orange else Color(0xFFE2E8F0),
                        lineHeight = 15.sp
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        // Quick keys row: Ctrl+C, Tab, Up, Clear
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            OutlinedButton(
                onClick = {
                    scope.launch(Dispatchers.IO) {
                        ptyBridge.sendInterrupt(sessionId)
                    }
                    terminalLines = (terminalLines + "^C").takeLast(400)
                },
                modifier = Modifier.height(34.dp),
                border = BorderStroke(1.dp, SedniumColors.Red500),
                contentPadding = PaddingValues(horizontal = 10.dp)
            ) {
                Text("Ctrl+C", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Red500)
            }
            OutlinedButton(
                onClick = {
                    scope.launch(Dispatchers.IO) {
                        ptyBridge.write(sessionId, "\t")
                    }
                },
                modifier = Modifier.height(34.dp),
                border = HairlineBorder,
                contentPadding = PaddingValues(horizontal = 10.dp)
            ) {
                Text("Tab", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Milk)
            }
            OutlinedButton(
                onClick = {
                    if (commandHistory.isNotEmpty()) {
                        val nextCursor = if (historyCursor < 0) commandHistory.lastIndex else (historyCursor - 1).coerceAtLeast(0)
                        historyCursor = nextCursor
                        commandInput = commandHistory[nextCursor]
                    }
                },
                modifier = Modifier.height(34.dp),
                border = HairlineBorder,
                contentPadding = PaddingValues(horizontal = 10.dp)
            ) {
                Text("Up", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Milk)
            }
            OutlinedButton(
                onClick = { terminalLines = listOf("PTY screen cleared. CWD: $currentCwd") },
                modifier = Modifier.height(34.dp),
                border = HairlineBorder,
                contentPadding = PaddingValues(horizontal = 10.dp)
            ) {
                Text("Clear", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = commandInput,
                onValueChange = { commandInput = it },
                placeholder = { Text("Enter shell command...", fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = Color.Gray) },
                modifier = Modifier.weight(1f),
                singleLine = true,
                textStyle = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = SedniumColors.Milk)
            )
            Button(
                onClick = { sendLine(commandInput) },
                enabled = commandInput.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange),
                modifier = Modifier.height(48.dp)
            ) {
                Text("RUN", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
            }
        }
    }
}

/**
 * AIF v4.1 Cognitive Memory Orbital Ring Inspector.
 * Scans `.ai` files, verifies HMAC-SHA256 headers, displays orbital ring counts
 * (`INT16_CORE`, `INT8_RING`, `INT2_CRUST`), decrypts ChaCha20+Gzip blocks, commits new notes,
 * manages `aif_device.key` hex import/export, and shares `.ai` binaries via FileProvider.
 */
@Composable
fun HarnessAifMemoryTab(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val keyStore = remember(context) { DeviceAifKeyStore(context) }

    var summaries by remember { mutableStateOf(listOf<AifInspectionSummary>()) }
    var keyFingerprint by remember { mutableStateOf("--------") }
    var currentKeyHex by remember { mutableStateOf("") }
    var selectedSummary by remember { mutableStateOf<AifInspectionSummary?>(null) }
    var decryptedBlocks by remember { mutableStateOf(listOf<AifDecryptedBlock>()) }
    var isDecrypting by remember { mutableStateOf(false) }
    var decryptError by remember { mutableStateOf<String?>(null) }
    var ringFilter by remember { mutableStateOf<OrbitalRing?>(null) }

    var showKeyDialog by remember { mutableStateOf(false) }
    var importKeyInput by remember { mutableStateOf("") }
    var showNoteDialog by remember { mutableStateOf(false) }
    var noteTargetPath by remember { mutableStateOf("") }
    var noteTextInput by remember { mutableStateOf("") }
    var noteTagsInput by remember { mutableStateOf("") }
    var noteImportance by remember { mutableFloatStateOf(0.85f) }
    var reweightTarget by remember { mutableStateOf<AifDecryptedBlock?>(null) }
    var reweightValue by remember { mutableFloatStateOf(0.5f) }

    fun scanAiFiles() {
        scope.launch(Dispatchers.IO) {
            val hex = keyStore.exportKeyHex()
            val derived = AifV4Store.deriveKeys(AifV4Store.hexToBytes(hex))
            val discovered = context.filesDir.walkTopDown()
                .maxDepth(4)
                .filter { it.isFile && it.name.endsWith(".ai") }
                .sortedByDescending { it.lastModified() }
                .map { AifV4Store.inspectFile(it, derived) }
                .toList()
            withContext(Dispatchers.Main) {
                currentKeyHex = hex
                keyFingerprint = if (hex.length >= 16) "${hex.take(8)}...${hex.takeLast(8)}" else hex
                summaries = discovered
                selectedSummary?.let { current ->
                    selectedSummary = discovered.firstOrNull { it.filePath == current.filePath }
                }
            }
        }
    }

    fun openInspector(summary: AifInspectionSummary) {
        selectedSummary = summary
        ringFilter = null
        isDecrypting = true
        decryptError = null
        decryptedBlocks = emptyList()
        scope.launch(Dispatchers.IO) {
            val result = runCatching {
                val derived = keyStore.loadDerivedKeys()
                AifV4Store.readAllDecryptedBlocks(File(summary.filePath), derived)
            }
            withContext(Dispatchers.Main) {
                isDecrypting = false
                result.onSuccess { (_, blocks) ->
                    decryptedBlocks = blocks
                }.onFailure { err ->
                    decryptError = err.message ?: err::class.java.simpleName
                }
            }
        }
    }

    fun shareAiBinary(file: File) {
        try {
            val shareUri = runCatching {
                FileProvider.getUriForFile(context, "oorty.sednium.app.fileprovider", file)
            }.getOrElse {
                val stagedDir = File(context.cacheDir, "aif_share").apply { mkdirs() }
                val stagedFile = File(stagedDir, file.name)
                file.copyTo(stagedFile, overwrite = true)
                FileProvider.getUriForFile(context, "oorty.sednium.app.fileprovider", stagedFile)
            }
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "application/octet-stream"
                putExtra(Intent.EXTRA_SUBJECT, file.name)
                putExtra(Intent.EXTRA_STREAM, shareUri)
                putExtra(Intent.EXTRA_TEXT, "AIF v4.1 Cognitive Memory (${file.name}, ${file.length()} bytes)")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(
                Intent.createChooser(shareIntent, "Share .ai memory").apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            )
        } catch (e: Exception) {
            Toast.makeText(context, "Share failed: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }

    LaunchedEffect(Unit) {
        scanAiFiles()
    }

    Column(modifier = modifier.fillMaxSize()) {
        // Header Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "AIF v4.1 ORBITAL RING INSPECTOR",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Orange,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "KEY: $keyFingerprint",
                    fontFamily = FontFamily.Monospace,
                    color = Color.Gray,
                    fontSize = 9.sp
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(
                    onClick = {
                        importKeyInput = ""
                        showKeyDialog = true
                    },
                    modifier = Modifier.height(32.dp),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    border = HairlineBorderOrange
                ) {
                    Text("KEY", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = SedniumColors.Orange)
                }
                Button(
                    onClick = {
                        val defaultTarget = selectedSummary?.filePath
                            ?: File(context.filesDir, "aif/memory.ai").absolutePath
                        noteTargetPath = defaultTarget
                        noteTextInput = ""
                        noteTagsInput = ""
                        noteImportance = 0.85f
                        showNoteDialog = true
                    },
                    modifier = Modifier.height(32.dp),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                ) {
                    Text("+ NOTE", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.White)
                }
                IconButton(onClick = { scanAiFiles() }, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.Filled.Refresh, contentDescription = "Refresh", tint = SedniumColors.Orange, modifier = Modifier.size(16.dp))
                }
            }
        }

        val activeSummary = selectedSummary
        if (activeSummary != null) {
            // Decrypted Block Inspector View
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedButton(
                    onClick = {
                        selectedSummary = null
                        decryptedBlocks = emptyList()
                        decryptError = null
                    },
                    modifier = Modifier.height(32.dp),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    border = HairlineBorder
                ) {
                    Text("<- FILES", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = SedniumColors.Milk)
                }
                Text(
                    text = "${activeSummary.fileName} (${activeSummary.projectId})",
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.sp,
                    color = SedniumColors.Milk,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .weight(1f)
                        .padding(horizontal = 8.dp)
                )
                Button(
                    onClick = { shareAiBinary(File(activeSummary.filePath)) },
                    modifier = Modifier.height(32.dp),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                ) {
                    Text("SHARE .AI", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.White)
                }
            }

            // Ring Filter Row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                val filters = listOf<Pair<String, OrbitalRing?>>(
                    "ALL (${activeSummary.totalBlocks})" to null,
                    "CORE (${activeSummary.coreCount})" to OrbitalRing.INT16_CORE,
                    "RING (${activeSummary.ringCount})" to OrbitalRing.INT8_RING,
                    "CRUST (${activeSummary.crustCount})" to OrbitalRing.INT2_CRUST
                )
                filters.forEach { (label, targetRing) ->
                    val isSelected = ringFilter == targetRing
                    Surface(
                        modifier = Modifier
                            .weight(1f)
                            .clickable { ringFilter = targetRing },
                        color = if (isSelected) SedniumColors.Orange else SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = if (isSelected) null else HairlineBorder
                    ) {
                        Text(
                            text = label,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) Color.White else SedniumColors.Milk.copy(alpha = 0.75f),
                            modifier = Modifier.padding(vertical = 6.dp, horizontal = 4.dp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            when {
                isDecrypting -> {
                    Box(modifier = Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                        Text("Decrypting ChaCha20 blocks...", fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Orange)
                    }
                }
                decryptError != null -> {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, SedniumColors.Red500)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text("DECRYPTION / MAC VERIFICATION FAILED", fontFamily = FontFamily.Monospace, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = SedniumColors.Red500)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(decryptError.orEmpty(), fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Milk)
                            Spacer(modifier = Modifier.height(6.dp))
                            Text("If this .ai file was synced from Desktop, tap KEY to import your Desktop aif_device.key hex.", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.Gray)
                        }
                    }
                }
                else -> {
                    val visibleBlocks = decryptedBlocks.filter { ringFilter == null || it.entry.ring == ringFilter }
                    if (visibleBlocks.isEmpty()) {
                        Box(modifier = Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                            Text("No blocks in selected orbital ring.", fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = Color.Gray)
                        }
                    } else {
                        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(visibleBlocks, key = { it.blockId }) { block ->
                                val ringColor = when (block.entry.ring) {
                                    OrbitalRing.INT16_CORE -> SedniumColors.Orange
                                    OrbitalRing.INT8_RING -> SedniumColors.Milk
                                    OrbitalRing.INT2_CRUST -> Color.Gray
                                }
                                Surface(
                                    modifier = Modifier.fillMaxWidth(),
                                    color = SedniumColors.DarkBackground,
                                    shape = RoundedCornerShape(4.dp),
                                    border = if (block.entry.ring == OrbitalRing.INT16_CORE) HairlineBorderOrange else HairlineBorder
                                ) {
                                    Column(modifier = Modifier.padding(10.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = block.entry.ring.name,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 9.sp,
                                                color = ringColor
                                            )
                                            Text(
                                                text = "IMP ${"%.2f".format(Locale.US, block.entry.importance)} · ${block.entry.size}B",
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 9.sp,
                                                color = Color.Gray
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(
                                            text = block.blockId,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 9.sp,
                                            color = SedniumColors.Milk.copy(alpha = 0.6f)
                                        )
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(
                                            text = block.textPreview,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 11.sp,
                                            color = SedniumColors.Milk
                                        )
                                        if (block.entry.topicTags.isNotEmpty()) {
                                            Spacer(modifier = Modifier.height(6.dp))
                                            Text(
                                                text = block.entry.topicTags.joinToString(" ") { "#$it" },
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 9.sp,
                                                color = SedniumColors.Orange
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            val tsText = remember(block.entry.timestamp) {
                                                SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)
                                                    .format(Date(block.entry.timestamp * 1000L))
                                            }
                                            Text(tsText, fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.Gray)
                                            OutlinedButton(
                                                onClick = {
                                                    reweightTarget = block
                                                    reweightValue = block.entry.importance.toFloat()
                                                },
                                                modifier = Modifier.height(28.dp),
                                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                                                border = HairlineBorder
                                            ) {
                                                Text("REWEIGHT", fontFamily = FontFamily.Monospace, fontSize = 8.sp, color = SedniumColors.Milk)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else if (summaries.isEmpty()) {
            Box(modifier = Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "No .ai format files found in local storage yet.",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.sp,
                        color = Color.Gray
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "Tap + NOTE to initialize an AIF v4.1 memory file.",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                        color = SedniumColors.Orange
                    )
                }
            }
        } else {
            // File List View with Orbital Ring Counts
            LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(summaries, key = { it.filePath }) { summary ->
                    val file = File(summary.filePath)
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { openInspector(summary) },
                        color = SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = if (summary.verified) HairlineBorderOrange else BorderStroke(1.dp, SedniumColors.Red500.copy(alpha = 0.5f))
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = summary.fileName,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = SedniumColors.Milk,
                                    fontSize = 12.sp,
                                    modifier = Modifier.weight(1f),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = if (summary.verified) "VERIFIED · ${formatAifSize(summary.fileSizeBytes)}" else "KEY/MAC ERR · ${formatAifSize(summary.fileSizeBytes)}",
                                    fontFamily = FontFamily.Monospace,
                                    color = if (summary.verified) Color(0xFF34D399) else SedniumColors.Red500,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            if (summary.verified) {
                                Text(
                                    text = "${summary.formatVersion} · ${summary.projectId} / ${summary.modelId}",
                                    fontFamily = FontFamily.Monospace,
                                    color = SedniumColors.Milk.copy(alpha = 0.7f),
                                    fontSize = 10.sp
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Text("CORE: ${summary.coreCount}", fontFamily = FontFamily.Monospace, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = SedniumColors.Orange)
                                    Text("RING: ${summary.ringCount}", fontFamily = FontFamily.Monospace, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = SedniumColors.Milk)
                                    Text("CRUST: ${summary.crustCount}", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
                                    Text("LINKS: ${summary.graphLinkCount}", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
                                }
                            } else {
                                Text(
                                    text = summary.errorMessage ?: "MAC verification failed",
                                    fontFamily = FontFamily.Monospace,
                                    color = SedniumColors.Red500,
                                    fontSize = 9.sp,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = summary.filePath,
                                fontFamily = FontFamily.Monospace,
                                color = Color.Gray,
                                fontSize = 9.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = { openInspector(summary) },
                                    modifier = Modifier.height(32.dp),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                                    border = HairlineBorderOrange
                                ) {
                                    Text("INSPECT", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = SedniumColors.Orange)
                                }
                                OutlinedButton(
                                    onClick = {
                                        noteTargetPath = summary.filePath
                                        noteTextInput = ""
                                        noteTagsInput = ""
                                        noteImportance = 0.85f
                                        showNoteDialog = true
                                    },
                                    modifier = Modifier.height(32.dp),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                                    border = HairlineBorder
                                ) {
                                    Text("+ NOTE", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = SedniumColors.Milk)
                                }
                                Button(
                                    onClick = { shareAiBinary(file) },
                                    modifier = Modifier.height(32.dp),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                                ) {
                                    Text("SHARE .AI", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.White)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Device Key Management Dialog
    if (showKeyDialog) {
        Dialog(onDismissRequest = { showKeyDialog = false }) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = SedniumColors.DarkSurface,
                shape = RoundedCornerShape(6.dp),
                border = HairlineBorderOrange
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("AIF DEVICE KEY (aif_device.key)", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = SedniumColors.Orange)
                    Text("256-bit key stored in Android Keystore. Export or import 64-char hex to share .ai files with Desktop.", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = HairlineBorder
                    ) {
                        Text(
                            text = currentKeyHex,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.sp,
                            color = SedniumColors.Milk,
                            modifier = Modifier.padding(8.dp)
                        )
                    }
                    OutlinedButton(
                        onClick = {
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            clipboard.setPrimaryClip(ClipData.newPlainText("aif_device.key", currentKeyHex))
                            Toast.makeText(context, "Device key hex copied", Toast.LENGTH_SHORT).show()
                        },
                        modifier = Modifier.fillMaxWidth(),
                        border = HairlineBorderOrange
                    ) {
                        Text("COPY EXPORT HEX", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Orange)
                    }
                    OutlinedTextField(
                        value = importKeyInput,
                        onValueChange = { importKeyInput = it },
                        label = { Text("Import 64-char hex key", fontFamily = FontFamily.Monospace, fontSize = 10.sp) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        textStyle = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Milk)
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { showKeyDialog = false },
                            modifier = Modifier.weight(1f),
                            border = HairlineBorder
                        ) {
                            Text("CLOSE", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
                        }
                        Button(
                            onClick = {
                                val trimmed = importKeyInput.trim()
                                scope.launch(Dispatchers.IO) {
                                    val imported = runCatching { keyStore.importKeyHex(trimmed) }
                                    withContext(Dispatchers.Main) {
                                        imported.onSuccess {
                                            showKeyDialog = false
                                            Toast.makeText(context, "Imported aif_device.key", Toast.LENGTH_SHORT).show()
                                            scanAiFiles()
                                            selectedSummary?.let { openInspector(it) }
                                        }.onFailure { err ->
                                            Toast.makeText(context, err.message ?: "Invalid hex key", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                }
                            },
                            enabled = importKeyInput.trim().length == 64,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                        ) {
                            Text("IMPORT HEX", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.White)
                        }
                    }
                }
            }
        }
    }

    // Append Note Dialog
    if (showNoteDialog) {
        val previewRing = OrbitalRing.fromImportance(noteImportance.toDouble())
        Dialog(onDismissRequest = { showNoteDialog = false }) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = SedniumColors.DarkSurface,
                shape = RoundedCornerShape(6.dp),
                border = HairlineBorderOrange
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("COMMIT AIF v4.1 NOTE", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = SedniumColors.Orange)
                    Text(
                        text = "TARGET: ${File(noteTargetPath).name} · RING: ${previewRing.name}",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                        color = SedniumColors.Milk
                    )
                    OutlinedTextField(
                        value = noteTextInput,
                        onValueChange = { noteTextInput = it },
                        label = { Text("Note / invariant text", fontFamily = FontFamily.Monospace, fontSize = 10.sp) },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 90.dp),
                        textStyle = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Milk)
                    )
                    OutlinedTextField(
                        value = noteTagsInput,
                        onValueChange = { noteTagsInput = it },
                        label = { Text("Topic tags (comma-separated)", fontFamily = FontFamily.Monospace, fontSize = 10.sp) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        textStyle = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Milk)
                    )
                    Text(
                        text = "IMPORTANCE: ${"%.2f".format(Locale.US, noteImportance)} -> ${previewRing.name}",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                        color = SedniumColors.Orange
                    )
                    Slider(
                        value = noteImportance,
                        onValueChange = { noteImportance = it },
                        valueRange = 0f..1f
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { showNoteDialog = false },
                            modifier = Modifier.weight(1f),
                            border = HairlineBorder
                        ) {
                            Text("CANCEL", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
                        }
                        Button(
                            onClick = {
                                val text = noteTextInput.trim()
                                val target = File(noteTargetPath)
                                val tags = noteTagsInput.split(",").map { it.trim() }.filter { it.isNotEmpty() }
                                val imp = noteImportance.toDouble()
                                scope.launch(Dispatchers.IO) {
                                    val committed = runCatching {
                                        val derived = keyStore.loadDerivedKeys()
                                        AifV4Store.appendNote(
                                            file = target,
                                            text = text,
                                            importance = imp,
                                            keys = derived,
                                            topicTags = tags
                                        )
                                    }
                                    withContext(Dispatchers.Main) {
                                        committed.onSuccess {
                                            showNoteDialog = false
                                            Toast.makeText(context, "Committed to ${target.name}", Toast.LENGTH_SHORT).show()
                                            scanAiFiles()
                                            selectedSummary?.takeIf { it.filePath == target.absolutePath }?.let { openInspector(it) }
                                        }.onFailure { err ->
                                            Toast.makeText(context, "Commit failed: ${err.message}", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                }
                            },
                            enabled = noteTextInput.isNotBlank(),
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                        ) {
                            Text("COMMIT", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.White)
                        }
                    }
                }
            }
        }
    }

    // Reweight Block Dialog
    val targetBlock = reweightTarget
    val currentSelectedSummary = selectedSummary
    if (targetBlock != null && currentSelectedSummary != null) {
        val nextRing = OrbitalRing.fromImportance(reweightValue.toDouble())
        Dialog(onDismissRequest = { reweightTarget = null }) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = SedniumColors.DarkSurface,
                shape = RoundedCornerShape(6.dp),
                border = HairlineBorderOrange
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("REWEIGHT ORBITAL BLOCK", fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = SedniumColors.Orange)
                    Text(targetBlock.blockId, fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = SedniumColors.Milk)
                    Text(
                        text = "${targetBlock.entry.ring.name} -> ${nextRing.name} (${"%.2f".format(Locale.US, reweightValue)})",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                        color = SedniumColors.Orange
                    )
                    Slider(
                        value = reweightValue,
                        onValueChange = { reweightValue = it },
                        valueRange = 0f..1f
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { reweightTarget = null },
                            modifier = Modifier.weight(1f),
                            border = HairlineBorder
                        ) {
                            Text("CANCEL", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.Gray)
                        }
                        Button(
                            onClick = {
                                val targetFile = File(currentSelectedSummary.filePath)
                                val newImp = reweightValue.toDouble()
                                scope.launch(Dispatchers.IO) {
                                    val updated = runCatching {
                                        val derived = keyStore.loadDerivedKeys()
                                        AifV4Store.reweightBlock(targetFile, targetBlock.blockId, newImp, derived)
                                    }
                                    withContext(Dispatchers.Main) {
                                        updated.onSuccess {
                                            reweightTarget = null
                                            scanAiFiles()
                                            openInspector(currentSelectedSummary)
                                        }.onFailure { err ->
                                            Toast.makeText(context, "Reweight failed: ${err.message}", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = SedniumColors.Orange)
                        ) {
                            Text("APPLY", fontFamily = FontFamily.Monospace, fontSize = 10.sp, color = Color.White)
                        }
                    }
                }
            }
        }
    }
}

private fun formatAifSize(bytes: Long): String {
    return if (bytes < 1024L) "${bytes}B" else "${bytes / 1024L}KB"
}

/**
 * Mobile Companion HUD Dialog for Ort (Singular Companion)
 * Shows cognitive memory rings (INT16_CORE, INT8_RING) and reminders.
 */
@Composable
fun OrtCompanionHudDialog(
    config: OrtConfig,
    aifCoreCount: Int,
    aifRingCount: Int,
    reminders: List<OrtReminder>,
    onDismiss: () -> Unit
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .wrapContentHeight(),
            color = SedniumColors.DarkSurface,
            shape = RoundedCornerShape(6.dp),
            border = HairlineBorderOrange
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                // Header
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(modifier = Modifier.size(10.dp).background(SedniumColors.Orange, CircleShape))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "${config.persona.name.uppercase()} // ${config.persona.title.uppercase()}",
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = SedniumColors.Milk,
                            fontSize = 13.sp
                        )
                    }
                    TextButton(onClick = onDismiss) {
                        Text("[CLOSE]", fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = SedniumColors.Orange)
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                // AIF Memory Section
                Text(
                    text = "AIF v4.1 COGNITIVE MEMORY",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 10.sp,
                    color = SedniumColors.Orange,
                    letterSpacing = 1.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        modifier = Modifier.weight(1f),
                        color = SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = HairlineBorder
                    ) {
                        Column(modifier = Modifier.padding(8.dp)) {
                            Text("INT16_CORE", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.Gray)
                            Text("$aifCoreCount blocks", fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = SedniumColors.Orange, fontWeight = FontWeight.Bold)
                        }
                    }
                    Surface(
                        modifier = Modifier.weight(1f),
                        color = SedniumColors.DarkBackground,
                        shape = RoundedCornerShape(4.dp),
                        border = HairlineBorder
                    ) {
                        Column(modifier = Modifier.padding(8.dp)) {
                            Text("INT8_RING", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = Color.Gray)
                            Text("$aifRingCount blocks", fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = SedniumColors.Milk, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                // Active Reminders
                Text(
                    text = "SCHEDULED REMINDERS (${reminders.size})",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 10.sp,
                    color = SedniumColors.Orange,
                    letterSpacing = 1.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(6.dp))
                if (reminders.isEmpty()) {
                    Text(
                        text = "No pending reminders.",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.sp,
                        color = Color.Gray,
                        fontStyle = FontStyle.Italic
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        reminders.take(5).forEach { r ->
                            Surface(
                                modifier = Modifier.fillMaxWidth(),
                                color = SedniumColors.DarkBackground,
                                shape = RoundedCornerShape(2.dp),
                                border = HairlineBorder
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(8.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(r.title, fontFamily = FontFamily.SansSerif, fontSize = 11.sp, color = SedniumColors.Milk, maxLines = 1)
                                    Text("[${r.priority.uppercase()}]", fontFamily = FontFamily.Monospace, fontSize = 9.sp, color = SedniumColors.Orange)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
