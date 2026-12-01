package oorty.sednium.app.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.Text
import androidx.compose.material3.Surface
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.rememberDrawerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.fillMaxWidth
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.Attachment
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.ChatSession
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.ui.components.ImageViewerOverlay
import oorty.sednium.app.ui.screens.ChatListScreen
import oorty.sednium.app.ui.screens.ChatScreen
import oorty.sednium.app.ui.screens.RemoteControlScreen
import oorty.sednium.app.ui.screens.SettingsScreen
import oorty.sednium.app.pocket.PocketServerScreen
import oorty.sednium.app.sync.OortyDeviceMigrationConsent
import oorty.sednium.app.sync.OortyApiKeyConsent
import oorty.sednium.app.sync.ApiKeyConsentStatus
import oorty.sednium.app.sync.OortyDeviceMigrationSectionId
import oorty.sednium.app.sync.OortyPairingPayload
import oorty.sednium.app.sync.AndroidMigrationSections
import oorty.sednium.app.sync.RemoteConnectionState
import oorty.sednium.app.sync.RemoteChatMessage
import oorty.sednium.app.sync.RemoteChatTask
import oorty.sednium.app.sync.RemoteSyncClient
import oorty.sednium.app.sync.DeviceIdentityStore
import java.time.Instant
import android.provider.Settings
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

enum class LocalServerStatus {
    OFFLINE, IDLE, PROCESSING, UNKNOWN
}

/**
 * The root composable. Functionally equivalent to App.tsx: a single
 * always-mounted Chat page, with the Chat List sliding in from the left
 * (ModalNavigationDrawer == ChatListDrawer.tsx) and Settings presented as
 * a bottom sheet (ModalBottomSheet == SettingsDrawer.tsx), plus the
 * full-screen ImageViewerOverlay stacked on top of everything (z-[100]
 * in the original).
 *
 * State here is intentionally minimal/in-memory; wire a real
 * ViewModel + Room/DataStore-backed repository for persistence parity
 * with the original's localStorage-based `sednium_settings` /
 * `sednium_chats` keys.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun SedniumApp(
    chats: List<ChatSession>,
    currentChatId: String,
    settings: AppSettings,
    mcpServerManager: oorty.sednium.app.mcp.McpServerManager,
    pluginManager: oorty.sednium.app.plugins.PluginManager? = null,
    speechService: oorty.sednium.app.plugins.speech.SpeechService? = null,
    onUpdateSettings: (AppSettings) -> Unit,
    onUpdateSessionConfig: (ChatSession) -> Unit,
    onSelectChat: (String) -> Unit,
    onNewChat: () -> Unit,
    onDeleteChat: (String) -> Unit,
    onDeleteMultipleChats: (List<String>) -> Unit,
    onRenameChat: (String, String) -> Unit,
    onTogglePin: (String) -> Unit,
    onClearCurrentChat: () -> Unit,
    onSend: (String, List<Attachment>, Boolean) -> Unit,
    onStopGeneration: () -> Unit = {},
    onRetry: () -> Unit,
    isLoading: Boolean,
    onOpenPromptLab: () -> Unit = {},
    onImportRemoteSections: (AndroidMigrationSections, Boolean, Boolean) -> Unit = { _, _, _ -> },
    onExportRemoteSections: (RemoteSyncClient, String, Boolean, Boolean) -> Unit = { _, _, _, _ -> },
    onBranchChat: ((ChatMessage) -> Unit)? = null,
    onSendToModel: ((ChatMessage, ModelProvider, String) -> Unit)? = null,
    onEditUserMessage: ((ChatMessage) -> Unit)? = null
) {
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val isDark = oorty.sednium.app.ui.theme.LocalSedniumIsDark.current

    var isSettingsOpen by remember { mutableStateOf(false) }
    var showSessionConfig by remember { mutableStateOf(false) }
    var showVoiceMode by remember { mutableStateOf(false) }
    var isRemoteOpen by remember { mutableStateOf(false) }
    var isPocketServerOpen by remember { mutableStateOf(false) }
    var isOortDeckOpen by remember { mutableStateOf(false) }
    var startupAvailableUpdate by remember { mutableStateOf<oorty.sednium.app.update.SelectedReleaseArtifact?>(null) }
    var dismissedUpdateTag by remember { mutableStateOf<String?>(null) }
    var isInstallingStartupUpdate by remember { mutableStateOf(false) }
    var startupUpdateProgress by remember { mutableStateOf<Float?>(null) }
    var startupUpdateError by remember { mutableStateOf<String?>(null) }
    var remoteState by remember { mutableStateOf(RemoteConnectionState.IDLE) }
    var remoteMessage by remember { mutableStateOf("Scan the PC QR code to pair this device.") }
    var remoteSessionEstablished by remember { mutableStateOf(false) }
    var pairingCode by remember { mutableStateOf<String?>(null) }
    var remoteTasks by remember { mutableStateOf<List<RemoteChatTask>>(emptyList()) }
    var selectedRemoteTaskId by remember { mutableStateOf<String?>(null) }
    var remoteMessages by remember { mutableStateOf<List<RemoteChatMessage>>(emptyList()) }
    var remotePrompt by remember { mutableStateOf("") }
    var includeRemoteApiKeys by remember { mutableStateOf(false) }
    var includeAifDeviceKey by remember { mutableStateOf(false) }
    val remoteContext = androidx.compose.ui.platform.LocalContext.current
    val remoteClient = remember(remoteContext) {
        RemoteSyncClient().apply { identityStore = DeviceIdentityStore(remoteContext) }
    }
    val remoteDeviceId = remember(remoteContext) {
        Settings.Secure.getString(remoteContext.contentResolver, Settings.Secure.ANDROID_ID)
            ?: "android-device"
    }
    remoteClient.onMigrationSections = { sections ->
        onImportRemoteSections(sections, includeRemoteApiKeys, includeAifDeviceKey)
    }
    remoteClient.onPairingChallenge = { code ->
        pairingCode = code
        remoteMessage = "Compare this code on the PC, then confirm."
    }
    remoteClient.onRemoteChatTasks = { tasks ->
        remoteTasks = tasks
        if (selectedRemoteTaskId == null && tasks.firstOrNull() != null) {
            selectedRemoteTaskId = tasks.first().taskId
            remoteClient.requestRemoteChatSnapshot(tasks.first().taskId)
        }
    }
    remoteClient.onRemoteChatSnapshot = { taskId, messages ->
        if (taskId == selectedRemoteTaskId) remoteMessages = messages
    }
    remoteClient.onRemoteChatEvent = { type, taskId ->
        if (type == "prompt-accepted" && taskId == selectedRemoteTaskId) {
            taskId?.let { remoteClient.requestRemoteChatSnapshot(it) }
        }
        if (type == "created" && taskId != null) {
            selectedRemoteTaskId = taskId
            remoteMessages = emptyList()
            remoteClient.requestRemoteChatSnapshot(taskId)
            remoteClient.requestRemoteChatTasks()
        }
    }
    remoteClient.onMigrationManifest = { manifest, manifestHash ->
        val selected = manifest.sections
            .map { it.sectionId }
            .filter { it != OortyDeviceMigrationSectionId.SECRETS_API_KEYS }
        val now = Instant.now()
        val grantSecrets = (includeRemoteApiKeys && remoteClient.migrationProviderIds.isNotEmpty()) || includeAifDeviceKey
        val apiKeyConsent = if (grantSecrets) {
            OortyApiKeyConsent(
                status = ApiKeyConsentStatus.GRANTED,
                providerIds = if (includeRemoteApiKeys) remoteClient.migrationProviderIds else emptyList(),
                grantedAt = now.toString(),
                includeAifDeviceKey = includeAifDeviceKey
            )
        } else {
            OortyApiKeyConsent(ApiKeyConsentStatus.NOT_REQUESTED)
        }
        remoteClient.acceptMigration(
            OortyDeviceMigrationConsent(
                transferId = manifest.transferId,
                sourceDeviceId = manifest.source.deviceId,
                targetDeviceId = manifest.target.deviceId,
                manifestSha256 = manifestHash,
                selectedSectionIds = selected,
                apiKeys = apiKeyConsent,
                grantedAt = now.toString(),
                expiresAt = now.plusSeconds(120).toString()
            ),
            includeAifDeviceKey = includeAifDeviceKey
        )
    }
    androidx.compose.runtime.LaunchedEffect(remoteState) {
        if (remoteState == RemoteConnectionState.CONNECTED) remoteClient.requestRemoteChatTasks()
    }
    androidx.compose.runtime.LaunchedEffect(remoteState, selectedRemoteTaskId, isRemoteOpen) {
        val taskId = selectedRemoteTaskId
        if (!isRemoteOpen || remoteState != RemoteConnectionState.CONNECTED || taskId == null) {
            return@LaunchedEffect
        }
        while (true) {
            remoteClient.requestRemoteChatSnapshot(taskId)
            kotlinx.coroutines.delay(1_500)
        }
    }
    var isPresetMenuOpen by remember { mutableStateOf(false) }
    var input by remember { mutableStateOf("") }
    var attachments by remember { mutableStateOf(listOf<Attachment>()) }
    var selectedImage by remember { mutableStateOf<String?>(null) }
    var exportText by remember { mutableStateOf("") }
    var localServerStatus by remember { mutableStateOf(LocalServerStatus.UNKNOWN) }
    val currentChat = chats.find { it.id == currentChatId } ?: chats.firstOrNull()
    val isConfigValid = settings.model.isNotBlank()

    // Speech & Voice State Collection
    val isListening by (speechService?.isListening?.collectAsState() ?: remember { mutableStateOf(false) })
    val isSpeaking by (speechService?.isSpeaking?.collectAsState() ?: remember { mutableStateOf(false) })
    val spokenMessageId by (speechService?.spokenMessageId?.collectAsState() ?: remember { mutableStateOf(null) })
    val liveSpokenText by (speechService?.liveSpokenText?.collectAsState() ?: remember { mutableStateOf("") })
    val soundLevel by (speechService?.soundLevel?.collectAsState() ?: remember { mutableStateOf(0f) })

    var lastSpokenMsgId by remember { mutableStateOf<String?>(null) }

    // If in Voice Mode and speech recognized, trigger send
    androidx.compose.runtime.LaunchedEffect(showVoiceMode) {
        if (showVoiceMode && speechService != null) {
            speechService.isContinuousMode = true
            speechService.onSpeechRecognized = { transcript ->
                if (transcript.isNotBlank()) {
                    onSend(transcript, emptyList(), true)
                }
            }
            speechService.onSpeechComplete = {
                // When TTS finished reading the model's response in voice mode, automatically resume listening
                if (showVoiceMode) {
                    speechService.startListening()
                }
            }
            speechService.onInterruption = {
                if (showVoiceMode) {
                    speechService.stopSpeaking()
                    speechService.startListening()
                }
            }
            speechService.startListening()
        } else {
            speechService?.isContinuousMode = false
            speechService?.stopListening()
            speechService?.stopSpeaking()
        }
    }

    // Watchdog to auto-resume listening when in Hands-Free Voice Mode if speech and generation are done
    androidx.compose.runtime.LaunchedEffect(showVoiceMode, isLoading, isSpeaking, isListening) {
        if (showVoiceMode && speechService != null && !isLoading && !isSpeaking && !isListening) {
            kotlinx.coroutines.delay(350)
            if (showVoiceMode && !isLoading && !speechService.isSpeaking.value && !speechService.isListening.value) {
                speechService.isContinuousMode = true
                speechService.startListening()
            }
        }
    }

    // Auto-speak model response when in Hands-Free Voice Mode (fallback for non-streaming turns)
    androidx.compose.runtime.LaunchedEffect(isLoading, showVoiceMode, currentChat?.messages?.size) {
        if (showVoiceMode && speechService != null && !isLoading) {
            val lastMsg = currentChat?.messages?.lastOrNull()
            if (lastMsg != null && lastMsg.role == oorty.sednium.app.model.Role.MODEL && lastMsg.id != lastSpokenMsgId) {
                lastSpokenMsgId = lastMsg.id
                if (lastMsg.content.isNotBlank() && !isSpeaking) {
                    speechService.speakText(
                        text = lastMsg.content,
                        messageId = lastMsg.id,
                        rate = settings.ttsSpeechRate,
                        pitch = settings.ttsPitch,
                        persona = settings.voicePersona
                    )
                }
            }
        }
    }

    androidx.compose.runtime.LaunchedEffect(settings.provider, settings.localBaseUrl, isLoading) {
        if (settings.provider != ModelProvider.LOCAL) {
            localServerStatus = LocalServerStatus.UNKNOWN
            return@LaunchedEffect
        }
        if (isLoading) {
            localServerStatus = LocalServerStatus.PROCESSING
            return@LaunchedEffect
        }
        
        while (true) {
            localServerStatus = withContext(Dispatchers.IO) {
                try {
                    val baseUrl = settings.localBaseUrl.removeSuffix("/")
                    // Ollama uses /api/tags or /api/version, standard OpenAI uses /models.
                    // We can just try to connect to the baseUrl.
                    val urlStr = if (baseUrl.endsWith("/v1")) baseUrl.replace("/v1", "/") else baseUrl
                    val url = URL(urlStr)
                    val connection = url.openConnection() as HttpURLConnection
                    connection.connectTimeout = 3000
                    connection.readTimeout = 3000
                    connection.requestMethod = "GET"
                    val code = connection.responseCode
                    if (code in 200..404) LocalServerStatus.IDLE else LocalServerStatus.OFFLINE
                } catch (e: Exception) {
                    LocalServerStatus.OFFLINE
                }
            }
            delay(5000)
        }
    }

    val context = androidx.compose.ui.platform.LocalContext.current
    val contentResolver = context.contentResolver

    androidx.compose.runtime.LaunchedEffect(
        settings.updateConfig.autoCheck,
        settings.updateConfig.repoSlug,
        settings.updateConfig.channel
    ) {
        if (!settings.updateConfig.autoCheck) {
            startupAvailableUpdate = null
            return@LaunchedEffect
        }
        when (val outcome = oorty.sednium.app.update.AndroidAppUpdater.checkForUpdate(
            config = settings.updateConfig,
            currentVersion = oorty.sednium.app.BuildConfig.VERSION_NAME
        )) {
            is oorty.sednium.app.update.UpdateCheckOutcome.Available -> {
                if (outcome.artifact.release.tagName != dismissedUpdateTag) {
                    startupAvailableUpdate = outcome.artifact
                    startupUpdateError = null
                }
            }
            is oorty.sednium.app.update.UpdateCheckOutcome.UpToDate -> {
                startupAvailableUpdate = null
            }
            is oorty.sednium.app.update.UpdateCheckOutcome.Error -> {
                // Silent on startup auto-check; manual check in Settings surfaces network errors.
            }
        }
    }
    
    val exportLauncher = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.CreateDocument("text/plain")
    ) { uri ->
        uri?.let {
            scope.launch(kotlinx.coroutines.Dispatchers.IO) {
                try {
                    contentResolver.openOutputStream(it)?.use { outputStream ->
                        outputStream.write(exportText.toByteArray())
                    }
                } catch (e: Exception) {
                    e.printStackTrace()
                }
            }
        }
    }

    val pickerLauncher = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.GetMultipleContents()
    ) { uris ->
        val newAttachments = uris.mapNotNull { uri ->
            val typeStr = contentResolver.getType(uri) ?: "application/octet-stream"
            val type = if (typeStr.startsWith("image/")) oorty.sednium.app.model.AttachmentType.IMAGE else oorty.sednium.app.model.AttachmentType.TEXT
            var name = "attachment"

            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                val nameIndex = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (cursor.moveToFirst() && nameIndex != -1) {
                    name = cursor.getString(nameIndex)
                }
            }
            
            Attachment(type = type, mimeType = typeStr, data = uri.toString(), name = name)
        }
        attachments = attachments + newAttachments
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            val isDark = oorty.sednium.app.ui.theme.LocalSedniumIsDark.current
            ModalDrawerSheet(
                drawerContainerColor = if (isDark) oorty.sednium.app.ui.theme.SedniumColors.DarkBackground else oorty.sednium.app.ui.theme.SedniumColors.Milk
            ) {
                ChatListScreen(
                    chats = chats,
                    currentChatId = currentChatId,
                    onSelectChat = { id -> onSelectChat(id); scope.launch { drawerState.close() } },
                    onNewChat = { onNewChat(); scope.launch { drawerState.close() } },
                    onClose = { scope.launch { drawerState.close() } },
                    onDeleteChat = onDeleteChat,
                    onDeleteMultiple = onDeleteMultipleChats,
                    onRenameChat = onRenameChat,
                    onTogglePin = onTogglePin,
                    onOpenPromptLab = { onOpenPromptLab(); scope.launch { drawerState.close() } },
                    onOpenRemote = {
                        isRemoteOpen = true
                        scope.launch { drawerState.close() }
                        if (remoteState != RemoteConnectionState.CONNECTED) {
                            val savedLink = remoteClient.identityStore?.getSavedLink()
                            if (savedLink != null) {
                                remoteSessionEstablished = true
                                remoteMessage = "Reconnecting to saved desktop…"
                                remoteClient.reconnect(
                                    savedLink,
                                    onState = { state ->
                                        remoteState = state
                                        if (state == RemoteConnectionState.CONNECTED) {
                                            remoteMessage = "Reconnected to desktop."
                                        }
                                        if (state == RemoteConnectionState.ERROR) {
                                            remoteSessionEstablished = false
                                            remoteMessage = "Saved desktop is offline. Scan the PC QR code to pair again."
                                        }
                                    },
                                    onEvent = { event -> remoteMessage = event.type }
                                )
                            }
                        }
                    },
                    onOpenPocketServer = { isPocketServerOpen = true; scope.launch { drawerState.close() } },
                    onOpenOortDeck = { isOortDeckOpen = true; scope.launch { drawerState.close() } }
                )
            }
        }
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            ChatScreen(
                chatTitle = currentChat?.title ?: "Oorty AI",
                settings = settings,
                localServerStatus = localServerStatus,
                messages = currentChat?.messages ?: emptyList(),
                isLoading = isLoading,
                isConfigValid = isConfigValid,
                input = input,
                attachments = attachments,
                isPresetMenuOpen = isPresetMenuOpen,
                currentlySpokenMessageId = spokenMessageId,
                onSpeakMessage = { msg ->
                    if (spokenMessageId == msg.id) {
                        speechService?.stopSpeaking()
                    } else {
                        speechService?.speakText(msg.content, msg.id, settings.ttsSpeechRate, settings.ttsPitch, settings.voicePersona)
                    }
                },
                onOpenVoiceMode = {
                    showVoiceMode = true
                },
                onInputChange = { input = it },
                onSend = {
                    if (input.isNotBlank() || attachments.isNotEmpty()) {
                        onSend(input, attachments, false)
                        input = ""
                        attachments = emptyList()
                    }
                },
                onStop = onStopGeneration,
                onRetry = onRetry,
                onAttachClick = { pickerLauncher.launch("*/*") },
                onRemoveAttachment = { idx -> attachments = attachments.toMutableList().also { it.removeAt(idx) } },
                onTogglePresetMenu = { isPresetMenuOpen = !isPresetMenuOpen },
                onSelectPreset = { preset ->
                    onUpdateSettings(
                        settings.copy(
                            provider = preset.provider,
                            model = preset.model,
                            chatMode = preset.chatMode,
                            quickSystemInstruction = preset.systemInstruction,
                            temperature = preset.temperature ?: settings.temperature,
                            topP = preset.topP ?: settings.topP,
                            maxTokens = preset.maxTokens ?: settings.maxTokens,
                            cloudReasoningEffort = preset.cloudReasoningEffort ?: settings.cloudReasoningEffort,
                            localReasoningEffort = preset.localReasoningEffort ?: settings.localReasoningEffort,
                            activePresetId = preset.id
                        )
                    )
                    isPresetMenuOpen = false
                },
                onBranchChat = onBranchChat,
                onSendToModel = onSendToModel,
                onEditUserMessage = { userMsg ->
                    input = userMsg.content
                    attachments = userMsg.attachments
                    onEditUserMessage?.invoke(userMsg)
                },
                onMenuClick = { scope.launch { drawerState.open() } },
                onExportClick = {
                    val chat = currentChat
                    if (chat != null) {
                        exportText = chat.messages.joinToString("\n\n") { msg ->
                            val roleName = if (msg.role == oorty.sednium.app.model.Role.USER) "You" else "AI"
                            "[$roleName]\n${msg.content}"
                        }
                        val safeTitle = chat.title.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(20).ifBlank { "chat" }
                        val filename = "oorty_export_${safeTitle}.txt"
                        exportLauncher.launch(filename)
                    }
                },
                onClearClick = onClearCurrentChat,
                onSettingsClick = { isSettingsOpen = true },
                onSessionConfigClick = { showSessionConfig = true },
                onImageClick = { url -> selectedImage = url },
                onOpenOortDeck = { isOortDeckOpen = true }
            )

            ImageViewerOverlay(
                imageUrl = selectedImage,
                onDismiss = { selectedImage = null }
            ) { url ->
                coil.compose.AsyncImage(
                    model = url, 
                    contentDescription = null, 
                    modifier = Modifier.fillMaxWidth(),
                    contentScale = androidx.compose.ui.layout.ContentScale.Fit
                )
            }

            val pendingStartupUpdate = startupAvailableUpdate
            if (pendingStartupUpdate != null && pendingStartupUpdate.release.tagName != dismissedUpdateTag) {
                val accentColor = if (isDark) oorty.sednium.app.ui.theme.SedniumColors.DarkOrange else oorty.sednium.app.ui.theme.SedniumColors.Orange
                val dialogBg = if (isDark) oorty.sednium.app.ui.theme.SedniumColors.DarkSurface else oorty.sednium.app.ui.theme.SedniumColors.Milk
                val notesScroll = androidx.compose.foundation.rememberScrollState()
                val releaseNotes = pendingStartupUpdate.release.body.trim()
                    .ifBlank { "New release available from ${settings.updateConfig.repoSlug}." }
                val hasSha256 = pendingStartupUpdate.sha256Asset != null

                androidx.compose.material3.AlertDialog(
                    onDismissRequest = {
                        if (!isInstallingStartupUpdate) {
                            dismissedUpdateTag = pendingStartupUpdate.release.tagName
                            startupAvailableUpdate = null
                        }
                    },
                    containerColor = dialogBg,
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(oorty.sednium.app.ui.theme.SedniumRadii.md),
                    title = {
                        Text(
                            text = "Update Available · ${pendingStartupUpdate.release.tagName}",
                            color = accentColor,
                            fontWeight = androidx.compose.ui.text.font.FontWeight.Bold
                        )
                    },
                    text = {
                        Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = "${pendingStartupUpdate.apkAsset.name} · " +
                                    if (hasSha256) "SHA-256 + Signer Verified" else "Missing .sha256 digest",
                                style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                                color = if (hasSha256) oorty.sednium.app.ui.theme.SedniumColors.Green500 else oorty.sednium.app.ui.theme.SedniumColors.Red500,
                                fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold
                            )
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 220.dp)
                                    .verticalScroll(notesScroll)
                            ) {
                                Text(
                                    text = releaseNotes,
                                    style = androidx.compose.material3.MaterialTheme.typography.bodySmall,
                                    color = if (isDark) oorty.sednium.app.ui.theme.SedniumColors.Gray200 else oorty.sednium.app.ui.theme.SedniumColors.Charcoal900
                                )
                            }
                            startupUpdateProgress?.let { prog ->
                                androidx.compose.material3.LinearProgressIndicator(
                                    progress = { prog },
                                    modifier = androidx.compose.ui.Modifier.fillMaxWidth(),
                                    color = accentColor
                                )
                            }
                            startupUpdateError?.let { err ->
                                Text(
                                    text = err,
                                    style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                                    color = oorty.sednium.app.ui.theme.SedniumColors.Red500
                                )
                            }
                        }
                    },
                    confirmButton = {
                        Button(
                            enabled = !isInstallingStartupUpdate && hasSha256,
                            colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                                containerColor = accentColor,
                                contentColor = oorty.sednium.app.ui.theme.SedniumColors.Milk
                            ),
                            onClick = {
                                isInstallingStartupUpdate = true
                                startupUpdateProgress = 0f
                                startupUpdateError = null
                                scope.launch {
                                    val res = oorty.sednium.app.update.AndroidAppUpdater.downloadVerifyAndInstall(
                                        context = context,
                                        artifact = pendingStartupUpdate,
                                        config = settings.updateConfig,
                                        onProgress = { startupUpdateProgress = it }
                                    )
                                    isInstallingStartupUpdate = false
                                    startupUpdateProgress = null
                                    res.onSuccess {
                                        dismissedUpdateTag = pendingStartupUpdate.release.tagName
                                        startupAvailableUpdate = null
                                    }.onFailure { err ->
                                        startupUpdateError = err.message ?: "Update verification/install failed"
                                    }
                                }
                            }
                        ) {
                            Text(if (isInstallingStartupUpdate) "Installing..." else "Install Update")
                        }
                    },
                    dismissButton = {
                        androidx.compose.material3.TextButton(
                            enabled = !isInstallingStartupUpdate,
                            onClick = {
                                dismissedUpdateTag = pendingStartupUpdate.release.tagName
                                startupAvailableUpdate = null
                            }
                        ) {
                            Text("Later", color = accentColor)
                        }
                    }
                )
            }

            if (isRemoteOpen) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    RemoteControlScreen(
                        onBack = {
                            remoteClient.close()
                            remoteState = RemoteConnectionState.IDLE
                            remoteSessionEstablished = false
                            isRemoteOpen = false
                        },
                        connectionState = remoteState,
                        remoteTasks = remoteTasks,
                        selectedRemoteTaskId = selectedRemoteTaskId,
                        onSelectRemoteTaskId = { taskId ->
                            selectedRemoteTaskId = taskId
                            remoteClient.requestRemoteChatSnapshot(taskId)
                        },
                        remoteMessages = remoteMessages,
                        remoteMessage = remoteMessage,
                        includeRemoteApiKeys = includeRemoteApiKeys,
                        onToggleApiKeys = { includeRemoteApiKeys = !includeRemoteApiKeys },
                        includeAifDeviceKey = includeAifDeviceKey,
                        onToggleAifDeviceKey = { includeAifDeviceKey = !includeAifDeviceKey },
                        pairedDevice = remoteClient.identityStore?.getSavedLink(),
                        onExportData = {
                            remoteMessage = "Sending phone chats and settings…"
                            onExportRemoteSections(remoteClient, remoteDeviceId, includeRemoteApiKeys, includeAifDeviceKey)
                        },
                        onImportData = {
                            remoteMessage = "Requesting chats and settings…"
                            remoteClient.requestMigration(remoteDeviceId, "3.5.0")
                        },
                        onSendPrompt = { prompt ->
                            val taskId = selectedRemoteTaskId
                            if (taskId != null && prompt.isNotBlank()) {
                                remoteClient.sendRemoteChatPrompt(taskId, prompt)
                            }
                        },
                        onStopPrompt = {
                            selectedRemoteTaskId?.let { remoteClient.stopRemoteChat(it) }
                        },
                        onPairingPayload = { payload: OortyPairingPayload ->
                            pairingCode = null
                            remoteSessionEstablished = false
                            remoteMessage = "Pairing with PC…"
                            remoteClient.connect(
                                payload,
                                onState = { state ->
                                    remoteState = state
                                    if (state == RemoteConnectionState.CONNECTED) {
                                        remoteSessionEstablished = true
                                        remoteMessage = "Paired over secure Oorty sync."
                                    }
                                    if (state == RemoteConnectionState.ERROR) {
                                        remoteSessionEstablished = false
                                        remoteMessage = "Pairing failed. Refresh the PC QR code and try again."
                                    }
                                },
                                onEvent = { event -> remoteMessage = event.type },
                                expectedDeviceId = remoteDeviceId,
                                includeAifDeviceKey = includeAifDeviceKey
                            )
                        },
                        pairingCode = pairingCode,
                        onConfirmPairing = { code ->
                            if (remoteClient.confirmPairing(code)) pairingCode = null
                        },
                        onRefreshTasks = {
                            remoteClient.requestRemoteChatTasks()
                        },
                        onCreateTask = {
                            remoteMessage = "Creating a new desktop task…"
                            remoteClient.createRemoteChat()
                        },
                        sessionEstablished = remoteSessionEstablished
                    )
                }
            }

            if (isPocketServerOpen) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    PocketServerScreen(
                        onBack = { isPocketServerOpen = false }
                    )
                }
            }
        }
    }

    var showMcpServers by remember { mutableStateOf(false) }
    var showAddMcpServer by remember { mutableStateOf(false) }
    var showMcpDisclaimer by remember { mutableStateOf(false) }
    var initialMcpName by remember { mutableStateOf("") }
    var initialMcpUrl by remember { mutableStateOf("https://") }
    var initialMcpAuthToken by remember { mutableStateOf<String?>(null) }
    var editingMcpId by remember { mutableStateOf<String?>(null) }

    if (isSettingsOpen) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { isSettingsOpen = false },
            sheetState = sheetState,
            containerColor = if (isDark) oorty.sednium.app.ui.theme.SedniumColors.DarkSurface else oorty.sednium.app.ui.theme.SedniumColors.Milk,
            modifier = Modifier.fillMaxSize(),
            shape = androidx.compose.foundation.shape.RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)
        ) {
            SettingsScreen(
                settings = settings,
                localServerStatus = localServerStatus,
                mcpServerManager = mcpServerManager,
                pluginManager = pluginManager,
                speechService = speechService,
                onOpenMcpServers = { showMcpServers = true },
                onUpdateSettings = onUpdateSettings,
                onClose = { 
                    scope.launch { sheetState.hide() }.invokeOnCompletion {
                        if (!sheetState.isVisible) {
                            isSettingsOpen = false
                        }
                    }
                }
            )
        }
    }

    // --- Onboarding First-Load Plugin Screen ---
    if (!settings.hasCompletedPluginOnboarding && pluginManager != null) {
        oorty.sednium.app.ui.screens.PluginOnboardingScreen(
            pluginManager = pluginManager,
            onCompleteOnboarding = { selectedIds ->
                onUpdateSettings(
                    settings.copy(
                        hasCompletedPluginOnboarding = true,
                        installedPluginIds = settings.installedPluginIds + selectedIds,
                        activePluginIds = settings.activePluginIds + selectedIds
                    )
                )
            },
            onSkip = {
                onUpdateSettings(settings.copy(hasCompletedPluginOnboarding = true))
            }
        )
    }

    // --- Continuous Hands-Free Live Mode Voice Overlay ---
    if (showVoiceMode && speechService != null) {
        val lastModelMessage = currentChat?.messages?.lastOrNull { it.role == oorty.sednium.app.model.Role.MODEL }?.content ?: ""
        oorty.sednium.app.ui.components.LiveModeOverlay(
            isListening = isListening,
            isSpeaking = isSpeaking,
            isLoading = isLoading,
            soundLevel = soundLevel,
            userSaidText = liveSpokenText.ifBlank { input },
            modelResponseText = lastModelMessage,
            onMicClick = {
                if (isSpeaking) {
                    speechService.stopSpeaking()
                    speechService.startListening()
                } else if (isListening) {
                    speechService.isContinuousMode = false
                    speechService.stopListening()
                } else {
                    speechService.isContinuousMode = true
                    speechService.startListening()
                }
            },
            onClose = {
                showVoiceMode = false
                speechService.isContinuousMode = false
                speechService.stopListening()
                speechService.stopSpeaking()
            }
        )
    }

    if (showMcpServers) {
        val mcpSheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { showMcpServers = false },
            sheetState = mcpSheetState,
            containerColor = if (isDark) oorty.sednium.app.ui.theme.SedniumColors.DarkSurface else oorty.sednium.app.ui.theme.SedniumColors.Milk,
            modifier = Modifier.fillMaxSize(),
            shape = androidx.compose.foundation.shape.RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)
        ) {
            oorty.sednium.app.ui.screens.McpServersScreen(
                mcpServerManager = mcpServerManager,
                configs = settings.mcpServers,
                onAddClick = {
                    initialMcpName = ""
                    initialMcpUrl = "https://"
                    initialMcpAuthToken = null
                    editingMcpId = null
                    if (settings.mcpDisclaimerAcknowledged) showAddMcpServer = true else showMcpDisclaimer = true
                },
                onPresetClick = { name, url ->
                    initialMcpName = name
                    initialMcpUrl = url
                    initialMcpAuthToken = null
                    editingMcpId = null
                    if (settings.mcpDisclaimerAcknowledged) showAddMcpServer = true else showMcpDisclaimer = true
                },
                onEditServer = { config ->
                    initialMcpName = config.name
                    initialMcpUrl = config.url
                    initialMcpAuthToken = config.authToken
                    editingMcpId = config.id
                    showAddMcpServer = true
                },
                onToggleServer = { serverId, enabled ->
                    val updatedServers = settings.mcpServers.map { server ->
                        if (server.id == serverId) server.copy(enabled = enabled) else server
                    }
                    onUpdateSettings(settings.copy(mcpServers = updatedServers))
                    if (!enabled) {
                        mcpServerManager.disconnect(serverId)
                    } else {
                        updatedServers.find { it.id == serverId }?.let { mcpServerManager.connect(it) }
                    }
                },
                onRemove = { serverId ->
                    onUpdateSettings(settings.copy(mcpServers = settings.mcpServers.filter { it.id != serverId }))
                    mcpServerManager.disconnect(serverId)
                },
                onReconnectAll = { mcpServerManager.reconnectAll(settings.mcpServers) },
                onToggleTool = { serverId, toolName, enabled ->
                    val updatedServers = settings.mcpServers.map { server ->
                        if (server.id != serverId) return@map server
                        val updatedDisabled = if (enabled) server.disabledTools - toolName else server.disabledTools + toolName
                        server.copy(disabledTools = updatedDisabled)
                    }
                    onUpdateSettings(settings.copy(mcpServers = updatedServers))
                },
                onClose = {
                    scope.launch { mcpSheetState.hide() }.invokeOnCompletion {
                        if (!mcpSheetState.isVisible) {
                            showMcpServers = false
                        }
                    }
                }
            )
        }
    }

    if (showSessionConfig && currentChat != null) {
        oorty.sednium.app.ui.components.SessionConfigDialog(
            session = currentChat,
            globalSettings = settings,
            onDismiss = { showSessionConfig = false },
            onSave = { updatedSession ->
                onUpdateSessionConfig(updatedSession)
                showSessionConfig = false
            }
        )
    }

    if (showAddMcpServer) {
        oorty.sednium.app.ui.components.AddMcpServerDialog(
            initialName = initialMcpName,
            initialUrl = initialMcpUrl,
            initialAuthToken = initialMcpAuthToken,
            onDismiss = { showAddMcpServer = false },
            onAdd = { name, url, authToken ->
                val newConfig = oorty.sednium.app.model.MCPConfig(
                    id = editingMcpId ?: java.util.UUID.randomUUID().toString(),
                    name = name,
                    url = url,
                    authToken = authToken?.takeIf { it.isNotBlank() },
                    disabledTools = settings.mcpServers.find { it.id == editingMcpId }?.disabledTools ?: emptySet(),
                    enabled = settings.mcpServers.find { it.id == editingMcpId }?.enabled ?: true
                )
                val updatedServers = if (editingMcpId != null) {
                    settings.mcpServers.map { if (it.id == editingMcpId) newConfig else it }
                } else {
                    settings.mcpServers + newConfig
                }
                onUpdateSettings(settings.copy(mcpServers = updatedServers))
                if (editingMcpId != null) mcpServerManager.disconnect(editingMcpId!!)
                mcpServerManager.connect(newConfig)
                showAddMcpServer = false
            }
        )
    }

    if (showMcpDisclaimer) {
        oorty.sednium.app.ui.components.McpDisclaimerDialog(
            onDismiss = { showMcpDisclaimer = false },
            onAcknowledge = {
                onUpdateSettings(settings.copy(mcpDisclaimerAcknowledged = true))
                showMcpDisclaimer = false
                showAddMcpServer = true
            }
        )
    }

    if (isOortDeckOpen) {
        oorty.sednium.app.ui.components.OortsSwarmBottomSheet(
            cards = emptyList(),
            isVisible = isOortDeckOpen,
            onDismiss = { isOortDeckOpen = false },
            onResolvePermission = { _, _, _ -> },
            onPauseSwarm = {},
            onAbortSwarm = {}
        )
    }
}
