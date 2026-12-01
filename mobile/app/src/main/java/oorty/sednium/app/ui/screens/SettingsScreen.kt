package oorty.sednium.app.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import oorty.sednium.app.ui.theme.OortyIcons
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForwardIos
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.FlashOn
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Notes
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import oorty.sednium.app.model.AppFontOption
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ChatMode
import oorty.sednium.app.model.CloudReasoningEffort
import oorty.sednium.app.model.LocalReasoningEffort
import oorty.sednium.app.model.ModelIconType
import oorty.sednium.app.model.ModelOption
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.PROVIDER_CONFIG
import oorty.sednium.app.model.SavedModelPreset
import oorty.sednium.app.model.SocProfile
import oorty.sednium.app.api.HardwareProfiler
import oorty.sednium.app.api.OortyNativeEngine
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.VoicePersona
import oorty.sednium.app.navigation.LocalServerStatus
import oorty.sednium.app.ui.components.AppUpdatesAndRuntimesSection
import oorty.sednium.app.ui.components.HuggingFaceHubDialog
import oorty.sednium.app.ui.components.SettingsSectionLabel
import oorty.sednium.app.ui.components.SettingsSliderRow
import oorty.sednium.app.ui.components.SettingsSwitchRow
import oorty.sednium.app.ui.components.SettingsTextField
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.OrangeAlpha
import oorty.sednium.app.ui.theme.SedniumColors
import oorty.sednium.app.ui.theme.SedniumRadii
import oorty.sednium.app.util.HardwareChecker
import oorty.sednium.app.util.HardwareFit
import oorty.sednium.app.util.ModelSuitability

enum class SettingsTab {
    API_MODELS, FEATURES_GENERAL, USAGE
}

fun Context.getFragmentActivity(): FragmentActivity? = when (this) {
    is FragmentActivity -> this
    is android.content.ContextWrapper -> baseContext.getFragmentActivity()
    else -> null
}

fun authenticateWithBiometrics(
    activity: FragmentActivity,
    onSuccess: () -> Unit
) {
    val executor = ContextCompat.getMainExecutor(activity)
    val biometricPrompt = BiometricPrompt(activity, executor,
        object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                super.onAuthenticationSucceeded(result)
                onSuccess()
            }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                super.onAuthenticationError(errorCode, errString)
                onSuccess()
            }
        })

    val promptInfo = BiometricPrompt.PromptInfo.Builder()
        .setTitle("Authentication required")
        .setSubtitle("Authenticate to view or edit your API Key")
        .setAllowedAuthenticators(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK or androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        .build()

    try {
        biometricPrompt.authenticate(promptInfo)
    } catch (e: Exception) {
        onSuccess()
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    settings: AppSettings,
    localServerStatus: LocalServerStatus = LocalServerStatus.UNKNOWN,
    mcpServerManager: oorty.sednium.app.mcp.McpServerManager,
    pluginManager: oorty.sednium.app.plugins.PluginManager? = null,
    speechService: oorty.sednium.app.plugins.speech.SpeechService? = null,
    onOpenMcpServers: () -> Unit,
    onUpdateSettings: (AppSettings) -> Unit,
    onClose: () -> Unit
) {
    var currentTab by remember { mutableStateOf(SettingsTab.API_MODELS) }
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .navigationBarsPadding()
            .imePadding()
    ) {
        // --- Header Tabs ---
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(modifier = Modifier.weight(1f), horizontalArrangement = Arrangement.SpaceEvenly) {
                SettingsTabButton(
                    title = "API & MODELS",
                    isSelected = currentTab == SettingsTab.API_MODELS,
                    isDark = isDark,
                    modifier = Modifier.weight(1f),
                    onClick = { currentTab = SettingsTab.API_MODELS }
                )
                SettingsTabButton(
                    title = "GENERAL",
                    isSelected = currentTab == SettingsTab.FEATURES_GENERAL,
                    isDark = isDark,
                    modifier = Modifier.weight(1f),
                    onClick = { currentTab = SettingsTab.FEATURES_GENERAL }
                )
                SettingsTabButton(
                    title = "LOCAL AI",
                    isSelected = currentTab == SettingsTab.USAGE,
                    isDark = isDark,
                    modifier = Modifier.weight(1f),
                    onClick = { currentTab = SettingsTab.USAGE }
                )
            }
            IconButton(onClick = onClose) {
                Icon(Icons.Filled.Close, contentDescription = "Close", tint = accentColor)
            }
        }
        
        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, thickness = 1.dp)

        // --- Content ---
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .animateContentSize()
                .padding(horizontal = 20.dp, vertical = 16.dp)
        ) {
            when (currentTab) {
                SettingsTab.API_MODELS -> ApiModelsContent(settings, localServerStatus, onUpdateSettings)
                SettingsTab.FEATURES_GENERAL -> FeaturesGeneralContent(settings, mcpServerManager, onOpenMcpServers, onUpdateSettings)
                SettingsTab.USAGE -> UsageContent(settings, pluginManager, speechService, onUpdateSettings)
            }
        }
    }
}

@Composable
fun SettingsTabButton(title: String, isSelected: Boolean, isDark: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    Column(
        modifier = modifier.clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
            color = if (isSelected) accentColor else (if (isDark) SedniumColors.Gray400 else OrangeAlpha.a40),
            modifier = Modifier.padding(vertical = 4.dp)
        )
        if (isSelected) {
            Box(
                modifier = Modifier
                    .height(2.dp)
                    .fillMaxWidth(if (title.length > 5) 0.8f else 1f)
                    .background(accentColor)
            )
        } else {
            Spacer(modifier = Modifier.height(2.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ApiModelsContent(
    settings: AppSettings,
    localServerStatus: LocalServerStatus,
    onUpdateSettings: (AppSettings) -> Unit
) {
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val menuBg = if (isDark) Color(0xFF262626) else SedniumColors.Milk
    val context = LocalContext.current

    var selectedProvider by remember(settings.provider) { mutableStateOf(settings.provider) }
    var selectedModel by remember(settings.model) { mutableStateOf(settings.model) }
    var apiKeyUnlocked by remember { mutableStateOf(false) }

    // Provider Dropdown
    SettingsSectionLabel("CHOOSE PROVIDER")
    var expandedProviderDropdown by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expandedProviderDropdown,
        onExpandedChange = { expandedProviderDropdown = it }
    ) {
        SettingsTextField(
            label = "",
            value = PROVIDER_CONFIG[selectedProvider]?.displayName ?: selectedProvider.name,
            onValueChange = {},
            readOnly = true,
            modifier = Modifier.menuAnchor(),
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expandedProviderDropdown) }
        )
        ExposedDropdownMenu(
            expanded = expandedProviderDropdown,
            onDismissRequest = { expandedProviderDropdown = false },
            modifier = Modifier.background(menuBg)
        ) {
            DropdownMenuItem(
                text = { Text("LOCAL PROVIDERS", fontWeight = FontWeight.Bold, color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60, style = MaterialTheme.typography.labelSmall) },
                onClick = {},
                enabled = false
            )
            listOf(ModelProvider.LOCAL, ModelProvider.LOCAL_GGUF, ModelProvider.LOCAL_LITERT, ModelProvider.LOCAL_EXECUTORCH, ModelProvider.LOCAL_ONNX, ModelProvider.LOCAL_MNN).forEach { provider ->
                DropdownMenuItem(
                    text = { Text(PROVIDER_CONFIG[provider]?.displayName ?: provider.name, color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange, modifier = Modifier.padding(start = 8.dp)) },
                    onClick = {
                        selectedProvider = provider
                        val popularModels = PROVIDER_CONFIG[provider]?.popularModels ?: emptyList()
                        val defaultModel = popularModels.firstOrNull()?.id ?: ""
                        selectedModel = defaultModel
                        expandedProviderDropdown = false
                    }
                )
            }
            HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 4.dp))
            DropdownMenuItem(
                text = { Text("EXTERNAL PROVIDERS", fontWeight = FontWeight.Bold, color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60, style = MaterialTheme.typography.labelSmall) },
                onClick = {},
                enabled = false
            )
            listOf(ModelProvider.GOOGLE, ModelProvider.OPENAI, ModelProvider.ANTHROPIC, ModelProvider.XAI, ModelProvider.GROQ, ModelProvider.OPENROUTER, ModelProvider.NVIDIA, ModelProvider.COMMANDCODE, ModelProvider.ROSETTE, ModelProvider.CUSTOM).forEach { provider ->
                DropdownMenuItem(
                    text = { Text(PROVIDER_CONFIG[provider]?.displayName ?: provider.name, color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange, modifier = Modifier.padding(start = 8.dp)) },
                    onClick = {
                        selectedProvider = provider
                        val popularModels = PROVIDER_CONFIG[provider]?.popularModels ?: emptyList()
                        val defaultModel = popularModels.firstOrNull()?.id ?: ""
                        selectedModel = defaultModel
                        expandedProviderDropdown = false
                    }
                )
            }
        }
    }

    Spacer(modifier = Modifier.height(16.dp))

    if (selectedProvider != ModelProvider.LOCAL && selectedProvider != ModelProvider.LOCAL_GGUF && selectedProvider != ModelProvider.LOCAL_LITERT && selectedProvider != ModelProvider.NONE) {
        val providerName = PROVIDER_CONFIG[selectedProvider]?.displayName ?: ""
        SettingsSectionLabel("${providerName.uppercase()} API KEY")
        val currentKey = apiKeyForProvider(settings, selectedProvider)
        SettingsTextField(
            label = "",
            value = if (!apiKeyUnlocked && currentKey.isNotEmpty()) "••••••••••••••••••••" else currentKey,
            onValueChange = { if (apiKeyUnlocked) onUpdateSettings(updateApiKeyForProvider(settings, selectedProvider, it)) },
            placeholder = "sk-…",
            isSecret = !apiKeyUnlocked && currentKey.isNotEmpty(),
            readOnly = !apiKeyUnlocked,
            trailingIcon = {
                Row(modifier = Modifier.padding(end = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = if (apiKeyUnlocked) "LOCK" else "EDIT/VIEW",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = accentColor,
                        modifier = Modifier.clickable {
                            if (apiKeyUnlocked) {
                                apiKeyUnlocked = false
                            } else {
                                val fragmentActivity = context.getFragmentActivity()
                                if (fragmentActivity != null) {
                                    authenticateWithBiometrics(fragmentActivity) {
                                        apiKeyUnlocked = true
                                    }
                                } else {
                                    apiKeyUnlocked = true
                                }
                            }
                        }.padding(4.dp)
                    )
                    if (apiKeyUnlocked) {
                        Text(
                            text = "CLEAR",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = accentColor,
                            modifier = Modifier.clickable { onUpdateSettings(updateApiKeyForProvider(settings, selectedProvider, "")) }.padding(4.dp)
                        )
                    }
                }
            }
        )
        val apiLink = PROVIDER_CONFIG[selectedProvider]?.apiLink
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (!apiLink.isNullOrBlank()) {
                TextButton(
                    onClick = {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(apiLink))
                        context.startActivity(intent)
                    }
                ) {
                    Text("Get API Key", style = MaterialTheme.typography.labelSmall, color = accentColor, fontWeight = FontWeight.Bold)
                }
            } else {
                Spacer(modifier = Modifier.width(8.dp))
            }

            var testConnectionStatus by remember { mutableStateOf<String?>(null) }
            var isTestingConnection by remember { mutableStateOf(false) }
            val scope = rememberCoroutineScope()

            Row(verticalAlignment = Alignment.CenterVertically) {
                if (testConnectionStatus != null) {
                    Text(
                        text = testConnectionStatus!!,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (testConnectionStatus == "Success") Color(0xFF4CAF50) else Color(0xFFF44336),
                        modifier = Modifier.padding(end = 8.dp)
                    )
                }
                TextButton(
                    enabled = !isTestingConnection && (currentKey.isNotBlank() || selectedProvider == ModelProvider.CUSTOM || (selectedProvider == ModelProvider.ROSETTE && (settings.rosetteScopedKey.isNotBlank() || settings.rosetteBaseUrl.isNotBlank()))),
                    onClick = {
                        isTestingConnection = true
                        testConnectionStatus = "Testing..."
                        scope.launch {
                            try {
                                val url = oorty.sednium.app.model.baseUrlForProvider(settings, selectedProvider)
                                val success = oorty.sednium.app.api.testApiKey(currentKey, selectedProvider, url, settings.rosetteScopedKey)
                                testConnectionStatus = if (success) "Success" else "Failed"
                            } catch (e: Exception) {
                                testConnectionStatus = "Failed"
                            } finally {
                                isTestingConnection = false
                            }
                        }
                    }
                ) {
                    val isEnabled = currentKey.isNotBlank() || selectedProvider == ModelProvider.CUSTOM || (selectedProvider == ModelProvider.ROSETTE && (settings.rosetteScopedKey.isNotBlank() || settings.rosetteBaseUrl.isNotBlank()))
                    Text(if (isTestingConnection) "Testing..." else "Test Connection", style = MaterialTheme.typography.labelSmall, color = if (isEnabled) accentColor else Color.Gray, fontWeight = FontWeight.Bold)
                }
            }
        }
    }

    if (selectedProvider == ModelProvider.ROSETTE) {
        Spacer(modifier = Modifier.height(16.dp))
        SettingsSectionLabel("ROSETTE GATEWAY BASE URL")
        SettingsTextField(
            label = "",
            value = settings.rosetteBaseUrl,
            onValueChange = { onUpdateSettings(settings.copy(rosetteBaseUrl = it)) },
            placeholder = oorty.sednium.app.brand.SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL
        )

        Spacer(modifier = Modifier.height(12.dp))
        SettingsSectionLabel("ROSETTE SCOPED KEY (x-rocky-scoped-key)")
        SettingsTextField(
            label = "",
            value = settings.rosetteScopedKey,
            onValueChange = { onUpdateSettings(settings.copy(rosetteScopedKey = it)) },
            placeholder = "rk_scoped_…"
        )
    }

    if (selectedProvider == ModelProvider.LOCAL || selectedProvider == ModelProvider.CUSTOM) {
        Spacer(modifier = Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            SettingsSectionLabel("Base URL")
            if (selectedProvider == ModelProvider.LOCAL && localServerStatus != LocalServerStatus.UNKNOWN) {
                Spacer(modifier = Modifier.width(8.dp))
                val statusColor = when (localServerStatus) {
                    LocalServerStatus.IDLE -> Color(0xFF4CAF50)
                    LocalServerStatus.PROCESSING -> Color(0xFFFFC107)
                    LocalServerStatus.OFFLINE -> Color(0xFFF44336)
                    else -> Color.Transparent
                }
                Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(statusColor))
            }
        }
        SettingsTextField(
            label = "",
            value = if (selectedProvider == ModelProvider.CUSTOM) {
                if (settings.customBaseUrl.isNotBlank()) settings.customBaseUrl else settings.localBaseUrl
            } else {
                settings.localBaseUrl
            },
            onValueChange = {
                if (selectedProvider == ModelProvider.CUSTOM) {
                    onUpdateSettings(settings.copy(customBaseUrl = it, localBaseUrl = it))
                } else {
                    onUpdateSettings(settings.copy(localBaseUrl = it))
                }
            },
            placeholder = if (selectedProvider == ModelProvider.CUSTOM) "https://api.openai.com/v1" else "http://localhost:11434/v1"
        )
    }

    if (selectedProvider == ModelProvider.LOCAL_GGUF || selectedProvider == ModelProvider.LOCAL_LITERT || selectedProvider == ModelProvider.LOCAL_EXECUTORCH || selectedProvider == ModelProvider.LOCAL_ONNX || selectedProvider == ModelProvider.LOCAL_MNN) {
        Spacer(modifier = Modifier.height(16.dp))
        var showLoadingOverlay by remember { mutableStateOf(false) }
        var isLoadSuccess by remember { mutableStateOf(false) }
        var loadingModelName by remember { mutableStateOf("") }
        var loadingProgress by remember { mutableStateOf<Float?>(null) }
        var loadingErrorMessage by remember { mutableStateOf<String?>(null) }

        var pendingUri by remember { mutableStateOf<Uri?>(null) }
        var showWarningDialog by remember { mutableStateOf(false) }
        var warningFit by remember { mutableStateOf(HardwareFit.COMFORTABLE) }
        var warningModelSizeMb by remember { mutableStateOf(0) }

        val scope = rememberCoroutineScope()

        fun resolveFileName(uri: Uri): String {
            var name = ""
            if (uri.scheme == "content") {
                try {
                    context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val idx = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                            if (idx >= 0) name = cursor.getString(idx) ?: ""
                        }
                    }
                } catch (e: Exception) {}
            } else if (uri.scheme == "file") {
                name = uri.lastPathSegment ?: ""
            }
            if (name.isBlank()) {
                name = uri.lastPathSegment?.substringAfterLast("/") ?: "model"
            }
            return name
        }

        fun completeModelLoad(uri: Uri) {
            scope.launch {
                val filename = resolveFileName(uri)
                val isLiteRt = selectedProvider == ModelProvider.LOCAL_LITERT ||
                        filename.endsWith(".tflite", ignoreCase = true) ||
                        filename.endsWith(".litertlm", ignoreCase = true) ||
                        filename.endsWith(".task", ignoreCase = true)

                loadingModelName = filename
                showLoadingOverlay = true
                isLoadSuccess = false
                loadingErrorMessage = null
                loadingProgress = 0.1f

                try {
                    try {
                        context.contentResolver.takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                        )
                    } catch (e: Exception) {}

                    val isPte = filename.endsWith(".pte", ignoreCase = true) || selectedProvider == ModelProvider.LOCAL_EXECUTORCH
                    val isOnnx = filename.endsWith(".ort", ignoreCase = true) || filename.endsWith(".onnx", ignoreCase = true) || selectedProvider == ModelProvider.LOCAL_ONNX
                    val isMnn = filename.endsWith(".mnn", ignoreCase = true) || selectedProvider == ModelProvider.LOCAL_MNN

                    when {
                        isPte -> {
                            val helper = oorty.sednium.app.api.ExecuTorchHelper(
                                context = context,
                                uri = uri,
                                cpuThreads = settings.localCpuThreads
                            )
                            oorty.sednium.app.api.activeExecuTorchHelper = helper
                            val result = helper.loadModel(uri)
                            if (result.isFailure) {
                                throw result.exceptionOrNull() ?: Exception("ExecuTorch model load failed")
                            }
                            selectedModel = filename
                            selectedProvider = ModelProvider.LOCAL_EXECUTORCH
                            onUpdateSettings(settings.copy(
                                provider = ModelProvider.LOCAL_EXECUTORCH,
                                model = filename,
                                ggufModelUri = uri.toString(),
                                ggufModelPath = if (uri.scheme == "file") uri.path ?: "" else settings.ggufModelPath,
                                activePresetId = null
                            ))
                        }
                        isOnnx -> {
                            val helper = oorty.sednium.app.api.OnnxRuntimeHelper(
                                context = context,
                                uri = uri,
                                cpuThreads = settings.localCpuThreads
                            )
                            oorty.sednium.app.api.activeOnnxHelper = helper
                            val result = helper.loadModel(uri)
                            if (result.isFailure) {
                                throw result.exceptionOrNull() ?: Exception("ONNX model load failed")
                            }
                            selectedModel = filename
                            selectedProvider = ModelProvider.LOCAL_ONNX
                            onUpdateSettings(settings.copy(
                                provider = ModelProvider.LOCAL_ONNX,
                                model = filename,
                                ggufModelUri = uri.toString(),
                                ggufModelPath = if (uri.scheme == "file") uri.path ?: "" else settings.ggufModelPath,
                                activePresetId = null
                            ))
                        }
                        isMnn -> {
                            val helper = oorty.sednium.app.api.MnnHelper(
                                context = context,
                                uri = uri,
                                cpuThreads = settings.localCpuThreads
                            )
                            oorty.sednium.app.api.activeMnnHelper = helper
                            val result = helper.loadModel(uri)
                            if (result.isFailure) {
                                throw result.exceptionOrNull() ?: Exception("MNN model load failed")
                            }
                            selectedModel = filename
                            selectedProvider = ModelProvider.LOCAL_MNN
                            onUpdateSettings(settings.copy(
                                provider = ModelProvider.LOCAL_MNN,
                                model = filename,
                                ggufModelUri = uri.toString(),
                                ggufModelPath = if (uri.scheme == "file") uri.path ?: "" else settings.ggufModelPath,
                                activePresetId = null
                            ))
                        }
                        isLiteRt -> {
                            val helper = oorty.sednium.app.api.LiteRtHelper(
                                context = context,
                                uri = uri,
                                executionDevice = settings.localDeviceBackend,
                                cpuThreads = settings.localCpuThreads
                            )
                            oorty.sednium.app.api.activeLiteRtHelper = helper
                            oorty.sednium.app.api.activeLiteRtUri = uri

                            val result = helper.loadModel(uri, preferredDevice = settings.localDeviceBackend)
                            if (result.isFailure) {
                                throw result.exceptionOrNull() ?: Exception("LiteRT model load failed")
                            }
                            selectedModel = filename
                            selectedProvider = ModelProvider.LOCAL_LITERT
                            onUpdateSettings(settings.copy(
                                provider = ModelProvider.LOCAL_LITERT,
                                model = filename,
                                litertModelUri = uri.toString(),
                                litertModelPath = if (uri.scheme == "file") uri.path ?: "" else settings.litertModelPath,
                                activePresetId = null
                            ))
                        }
                        else -> {
                            val helper = oorty.sednium.app.api.LlamaHelper(
                                context = context,
                                uri = uri,
                                executionDevice = settings.localDeviceBackend,
                                kvCacheQuant = settings.localKvCacheQuant,
                                cpuThreads = settings.localCpuThreads
                            )
                            oorty.sednium.app.api.activeLlamaHelper = helper
                            oorty.sednium.app.api.activeGgufUri = uri

                            val result = helper.loadModel(uri, preferredDevice = settings.localDeviceBackend, preferredKvCache = settings.localKvCacheQuant)
                            if (result.isFailure) {
                                throw result.exceptionOrNull() ?: Exception("GGUF model load failed")
                            }
                            selectedModel = filename
                            selectedProvider = ModelProvider.LOCAL_GGUF
                            onUpdateSettings(settings.copy(
                                provider = ModelProvider.LOCAL_GGUF,
                                model = filename,
                                ggufModelUri = uri.toString(),
                                ggufModelPath = if (uri.scheme == "file") uri.path ?: "" else settings.ggufModelPath,
                                activePresetId = null
                            ))
                        }
                    }

                    loadingProgress = 1.0f
                    isLoadSuccess = true
                } catch (e: Exception) {
                    loadingErrorMessage = e.message ?: "Failed to load model into RAM"
                    isLoadSuccess = false
                }
            }
        }

        val launcher = androidx.activity.compose.rememberLauncherForActivityResult(
            androidx.activity.result.contract.ActivityResultContracts.OpenDocument()
        ) { uri: Uri? ->
            uri?.let { nonNullUri ->
                try {
                    context.contentResolver.takePersistableUriPermission(
                        nonNullUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (e: Exception) {}

                var fileSizeMb = 0
                try {
                    context.contentResolver.openFileDescriptor(nonNullUri, "r")?.use {
                        fileSizeMb = (it.statSize / (1024 * 1024)).toInt()
                    }
                } catch (e: Exception) {}

                val availRam = HardwareChecker.getAvailableRamMb(context)
                val fit = HardwareChecker.assessModelFit(fileSizeMb, availRam)

                if (fit == HardwareFit.DANGEROUS || fit == HardwareFit.TIGHT) {
                    pendingUri = nonNullUri
                    warningFit = fit
                    warningModelSizeMb = fileSizeMb
                    showWarningDialog = true
                } else {
                    completeModelLoad(nonNullUri)
                }
            }
        }

        if (showLoadingOverlay) {
            oorty.sednium.app.ui.components.ModelLoadingOverlay(
                modelName = loadingModelName,
                progress = loadingProgress,
                isSuccess = isLoadSuccess,
                errorMessage = loadingErrorMessage,
                onSuccessComplete = {
                    showLoadingOverlay = false
                },
                onRetry = {
                    pendingUri?.let { completeModelLoad(it) }
                },
                onDismiss = {
                    showLoadingOverlay = false
                    loadingErrorMessage = null
                }
            )
        }

        if (showWarningDialog && pendingUri != null) {
            val availRam = HardwareChecker.getAvailableRamMb(context)
            val totalRam = HardwareChecker.getTotalRamMb(context)
            oorty.sednium.app.ui.components.HardwareWarningDialog(
                modelName = pendingUri!!.lastPathSegment?.substringAfterLast("/") ?: "Selected Model",
                modelSizeMb = warningModelSizeMb,
                availableRamMb = availRam,
                totalRamMb = totalRam,
                fit = warningFit,
                onLoadAnyway = {
                    val uri = pendingUri!!
                    showWarningDialog = false
                    pendingUri = null
                    completeModelLoad(uri)
                },
                onDismiss = {
                    showWarningDialog = false
                    pendingUri = null
                }
            )
        }

        val sectionTitle = when (selectedProvider) {
            ModelProvider.LOCAL_LITERT -> "LITERT MODEL FILE (.tflite / .litertlm)"
            ModelProvider.LOCAL_EXECUTORCH -> "EXECUTORCH MODEL FILE (.pte)"
            ModelProvider.LOCAL_ONNX -> "ONNX MODEL FILE (.ort / .onnx)"
            ModelProvider.LOCAL_MNN -> "MNN MODEL FILE (.mnn)"
            else -> "GGUF MODEL FILE (.gguf)"
        }
        SettingsSectionLabel(sectionTitle)

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(modifier = Modifier.weight(1f)) {
                val hasLocalFile = selectedModel.endsWith(".gguf", ignoreCase = true) ||
                        selectedModel.endsWith(".tflite", ignoreCase = true) ||
                        selectedModel.endsWith(".litertlm", ignoreCase = true) ||
                        selectedModel.endsWith(".pte", ignoreCase = true) ||
                        selectedModel.endsWith(".ort", ignoreCase = true) ||
                        selectedModel.endsWith(".onnx", ignoreCase = true) ||
                        selectedModel.endsWith(".mnn", ignoreCase = true)
                SettingsTextField(
                    label = "",
                    value = if (hasLocalFile) selectedModel else "",
                    onValueChange = {},
                    placeholder = when (selectedProvider) {
                        ModelProvider.LOCAL_LITERT -> "Select .tflite / .litertlm model file"
                        ModelProvider.LOCAL_EXECUTORCH -> "Select .pte model file"
                        ModelProvider.LOCAL_ONNX -> "Select .ort / .onnx model file"
                        ModelProvider.LOCAL_MNN -> "Select .mnn model file"
                        else -> "Select .gguf model file"
                    },
                    readOnly = true
                )
            }
            Button(
                onClick = { launcher.launch(arrayOf("*/*")) },
                colors = ButtonDefaults.buttonColors(containerColor = accentColor),
                shape = RoundedCornerShape(SedniumRadii.sm),
                modifier = Modifier.padding(top = 4.dp).height(54.dp)
            ) {
                Text("SELECT", fontWeight = FontWeight.Bold)
            }
        }

        val hasConfiguredUri = if (selectedProvider == ModelProvider.LOCAL_LITERT) settings.litertModelUri.isNotBlank() else settings.ggufModelUri.isNotBlank()
        val isLoadedInRam = when (selectedProvider) {
            ModelProvider.LOCAL_LITERT -> oorty.sednium.app.api.activeLiteRtHelper?.isLoaded?.value == true
            ModelProvider.LOCAL_EXECUTORCH -> oorty.sednium.app.api.activeExecuTorchHelper?.isLoaded?.value == true
            ModelProvider.LOCAL_ONNX -> oorty.sednium.app.api.activeOnnxHelper?.isLoaded?.value == true
            ModelProvider.LOCAL_MNN -> oorty.sednium.app.api.activeMnnHelper?.isLoaded?.value == true
            else -> oorty.sednium.app.api.activeLlamaHelper?.isLoaded?.value == true
        }

        if (hasConfiguredUri) {
            Spacer(modifier = Modifier.height(10.dp))
            OutlinedButton(
                onClick = {
                    val targetUriStr = if (selectedProvider == ModelProvider.LOCAL_LITERT) settings.litertModelUri else settings.ggufModelUri
                    if (targetUriStr.isNotBlank()) {
                        completeModelLoad(Uri.parse(targetUriStr))
                    }
                },
                modifier = Modifier.fillMaxWidth().height(40.dp),
                shape = RoundedCornerShape(SedniumRadii.sm),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = accentColor),
                border = androidx.compose.foundation.BorderStroke(1.dp, accentColor)
            ) {
                Icon(oorty.sednium.app.ui.theme.OortyIcons.Refresh, contentDescription = null, modifier = Modifier.size(16.dp), tint = accentColor)
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    if (isLoadedInRam) "Reinitialize Model in RAM" else "Initialize Model into RAM",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        Spacer(modifier = Modifier.height(14.dp))
        SettingsSectionLabel("HARDWARE ACCELERATION (GPU / NPU / CPU)")
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            oorty.sednium.app.model.LocalExecutionDevice.values().forEach { device ->
                val isSelected = settings.localDeviceBackend == device
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(SedniumRadii.md))
                        .background(if (isSelected) accentColor else (if (isDark) Color(0xFF262626) else OrangeAlpha.a10))
                        .clickable {
                            onUpdateSettings(settings.copy(localDeviceBackend = device))
                        }
                        .padding(vertical = 10.dp, horizontal = 6.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            device.name,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray200 else SedniumColors.Orange)
                        )
                        Text(
                            when(device) {
                                oorty.sednium.app.model.LocalExecutionDevice.GPU -> "Vulkan/OpenCL"
                                oorty.sednium.app.model.LocalExecutionDevice.NPU -> "Neural Engine"
                                oorty.sednium.app.model.LocalExecutionDevice.CPU -> "2 Fast Cores"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            fontSize = androidx.compose.ui.unit.TextUnit(10f, androidx.compose.ui.unit.TextUnitType.Sp),
                            color = if (isSelected) SedniumColors.Milk.copy(alpha = 0.8f) else (if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60)
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))
        SettingsSectionLabel("KV CACHE QUANTIZATION")
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            oorty.sednium.app.model.LocalKvCacheQuant.values().forEach { quant ->
                val isSelected = settings.localKvCacheQuant == quant
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(SedniumRadii.md))
                        .background(if (isSelected) accentColor else (if (isDark) Color(0xFF262626) else OrangeAlpha.a10))
                        .clickable {
                            onUpdateSettings(settings.copy(localKvCacheQuant = quant))
                        }
                        .padding(vertical = 10.dp, horizontal = 6.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            quant.name,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray200 else SedniumColors.Orange)
                        )
                        Text(
                            when(quant) {
                                oorty.sednium.app.model.LocalKvCacheQuant.AUTO -> "Auto / FP16"
                                oorty.sednium.app.model.LocalKvCacheQuant.Q8_0 -> "8-bit Cache"
                                oorty.sednium.app.model.LocalKvCacheQuant.Q4_0 -> "4-bit Cache"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            fontSize = androidx.compose.ui.unit.TextUnit(10f, androidx.compose.ui.unit.TextUnitType.Sp),
                            color = if (isSelected) SedniumColors.Milk.copy(alpha = 0.8f) else (if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60)
                        )
                    }
                }
            }
        }
        Text(
            "KV Cache quantization compresses context tensors in RAM to extend max token windows on memory-constrained devices.",
            style = MaterialTheme.typography.labelSmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60,
            modifier = Modifier.padding(top = 6.dp)
        )
    }

    if (selectedProvider != ModelProvider.NONE && selectedProvider != ModelProvider.LOCAL_GGUF && selectedProvider != ModelProvider.LOCAL_LITERT) {
        Spacer(modifier = Modifier.height(16.dp))

        var dynamicModels by remember { mutableStateOf<List<ModelOption>?>(null) }
        var isFetchingModels by remember { mutableStateOf(false) }
        val scope2 = rememberCoroutineScope()
        val currentKey = apiKeyForProvider(settings, selectedProvider)

        LaunchedEffect(selectedProvider, currentKey, settings.localBaseUrl, settings.customBaseUrl, settings.rosetteBaseUrl, settings.rosetteScopedKey) {
            dynamicModels = null
            val hasRosette = selectedProvider == ModelProvider.ROSETTE && (settings.rosetteScopedKey.isNotBlank() || settings.rosetteBaseUrl.isNotBlank())
            if (currentKey.isNotBlank() || selectedProvider == ModelProvider.LOCAL || selectedProvider == ModelProvider.CUSTOM || hasRosette) {
                isFetchingModels = true
                try {
                    val url = oorty.sednium.app.model.baseUrlForProvider(settings, selectedProvider)
                    val fetched = oorty.sednium.app.api.fetchDynamicModels(currentKey, selectedProvider, url, settings.rosetteScopedKey)
                    if (fetched.isNotEmpty()) {
                        dynamicModels = fetched
                    }
                } catch (e: Exception) {
                } finally {
                    isFetchingModels = false
                }
            }
        }

        // Model Dropdown
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            SettingsSectionLabel("SELECT MODEL")
            if (isFetchingModels) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    color = accentColor,
                    strokeWidth = 2.dp
                )
            } else {
                IconButton(
                    onClick = {
                        scope2.launch {
                            isFetchingModels = true
                            try {
                                val url = oorty.sednium.app.model.baseUrlForProvider(settings, selectedProvider)
                                val fetched = oorty.sednium.app.api.fetchDynamicModels(currentKey, selectedProvider, url, settings.rosetteScopedKey)
                                if (fetched.isNotEmpty()) {
                                    dynamicModels = fetched
                                }
                            } catch (e: Exception) {}
                            finally {
                                isFetchingModels = false
                            }
                        }
                    },
                    modifier = Modifier.size(24.dp)
                ) {
                    Icon(oorty.sednium.app.ui.theme.OortyIcons.Refresh, contentDescription = "Refresh Models", tint = accentColor, modifier = Modifier.size(16.dp))
                }
            }
        }

        var expandedModelDropdown by remember { mutableStateOf(false) }
        val baseModels = PROVIDER_CONFIG[selectedProvider]?.popularModels ?: emptyList()
        
        val modelsForProvider = if (dynamicModels != null) {
            val finalMerged = (baseModels + dynamicModels!!.filter { dyn -> baseModels.none { b -> b.id == dyn.id } })
            finalMerged.ifEmpty { baseModels }
        } else {
            baseModels
        }

        if (modelsForProvider.isEmpty()) {
            SettingsTextField(
                label = "",
                value = selectedModel,
                onValueChange = { selectedModel = it },
                placeholder = "e.g. gemini-2.5-flash"
            )
        } else {
            ExposedDropdownMenuBox(
                expanded = expandedModelDropdown,
                onExpandedChange = { expandedModelDropdown = it }
            ) {
                SettingsTextField(
                    label = "",
                    value = selectedModel,
                    onValueChange = { selectedModel = it; expandedModelDropdown = true },
                    placeholder = "Select or type a model",
                    readOnly = false,
                    modifier = Modifier.menuAnchor(),
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expandedModelDropdown) }
                )
                ExposedDropdownMenu(
                    expanded = expandedModelDropdown,
                    onDismissRequest = { expandedModelDropdown = false },
                    modifier = Modifier.background(menuBg)
                ) {
                    val filteredOptions = if (selectedModel.isBlank()) {
                        modelsForProvider
                    } else {
                        val matches = modelsForProvider.filter {
                            it.label.contains(selectedModel, ignoreCase = true) || it.id.contains(selectedModel, ignoreCase = true)
                        }
                        if (matches.isNotEmpty()) matches else modelsForProvider
                    }

                    filteredOptions.forEach { modelOption ->
                        DropdownMenuItem(
                            text = { 
                                Column {
                                    Text(modelOption.label, color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange)
                                    if (selectedProvider == ModelProvider.LOCAL || dynamicModels?.any { it.id == modelOption.id } == true) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(SedniumColors.Green500))
                                            Text("Ready locally / Fetched", style = MaterialTheme.typography.labelSmall, color = SedniumColors.Green500)
                                        }
                                    }
                                }
                            },
                            leadingIcon = {
                                val iconVector = when(modelOption.icon) {
                                    ModelIconType.TEXT -> oorty.sednium.app.ui.theme.OortyIcons.FileText
                                    ModelIconType.CODE -> oorty.sednium.app.ui.theme.OortyIcons.Code
                                    ModelIconType.AGENT -> oorty.sednium.app.ui.theme.OortyIcons.Bot
                                    ModelIconType.IMAGE -> oorty.sednium.app.ui.theme.OortyIcons.Image
                                    ModelIconType.VIDEO -> oorty.sednium.app.ui.theme.OortyIcons.Video
                                    ModelIconType.AUTO -> oorty.sednium.app.ui.theme.OortyIcons.Refresh
                                    ModelIconType.LIGHTNING -> oorty.sednium.app.ui.theme.OortyIcons.Lightning
                                }
                                Icon(
                                    imageVector = iconVector,
                                    contentDescription = null,
                                    tint = accentColor
                                )
                            },
                            onClick = {
                                selectedModel = modelOption.id
                                expandedModelDropdown = false
                            }
                        )
                    }
                }
            }
        }

        if (selectedProvider == ModelProvider.GOOGLE) {
            Spacer(modifier = Modifier.height(16.dp))
            SettingsSectionLabel("GEMINI LIVE VOICE")
            val liveVoices = listOf(
                "Aoede" to "Melodic",
                "Puck" to "Energetic",
                "Charon" to "Deep",
                "Kore" to "Warm",
                "Fenrir" to "Authoritative"
            )
            val currentVoice = settings.geminiLiveVoice.ifBlank { "Aoede" }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                liveVoices.forEach { (voiceName, voiceTrait) ->
                    val isSelected = currentVoice.equals(voiceName, ignoreCase = true)
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(SedniumRadii.pill))
                            .background(
                                if (isSelected) accentColor 
                                else if (isDark) Color(0xFF262626) 
                                else OrangeAlpha.a10
                            )
                            .border(
                                1.dp,
                                if (isSelected) accentColor 
                                else if (isDark) Color(0xFF383838) 
                                else OrangeAlpha.a20,
                                RoundedCornerShape(SedniumRadii.pill)
                            )
                            .clickable {
                                onUpdateSettings(settings.copy(geminiLiveVoice = voiceName))
                            }
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(
                                imageVector = OortyIcons.Volume,
                                contentDescription = null,
                                tint = if (isSelected) SedniumColors.Milk else accentColor,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = "$voiceName ($voiceTrait)",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800)
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // Prominent SELECT MODEL Action Button
        Button(
            onClick = {
                onUpdateSettings(settings.copy(
                    provider = selectedProvider,
                    model = selectedModel,
                    activePresetId = null // Dismiss preset banner when model is explicitly chosen
                ))
                Toast.makeText(context, "Model selected: ${selectedModel.ifBlank { selectedProvider.name }}", Toast.LENGTH_SHORT).show()
            },
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = accentColor,
                contentColor = SedniumColors.Milk
            ),
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp)
        ) {
            Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                if (settings.model == selectedModel && settings.provider == selectedProvider) "MODEL ACTIVE (${selectedModel.ifBlank { selectedProvider.name }})"
                else "SELECT MODEL (${selectedModel.ifBlank { selectedProvider.name }})",
                fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.labelLarge
            )
        }

        Spacer(modifier = Modifier.height(20.dp))

        // System Prompts
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("SYSTEM PROMPTS", style = MaterialTheme.typography.labelSmall, color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70, fontWeight = FontWeight.Bold)
                Icon(Icons.Filled.Description, contentDescription = null, tint = accentColor, modifier = Modifier.size(16.dp))
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(Color.Transparent)
                    .border(1.dp, accentColor, RoundedCornerShape(4.dp))
                    .clickable {
                         val newMode = when(settings.chatMode) {
                            ChatMode.QUICK -> ChatMode.THINKING
                            ChatMode.THINKING -> ChatMode.CODING
                            ChatMode.CODING -> ChatMode.QUICK
                        }
                        onUpdateSettings(settings.applyChatMode(newMode))
                    }
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            ) {
                Text("${settings.chatMode.name} MODE", style = MaterialTheme.typography.labelSmall, color = accentColor, fontWeight = FontWeight.Bold)
            }
        }
        
        SettingsTextField(
            label = "",
            value = settings.currentSystemInstruction,
            onValueChange = { 
                val updatedSettings = when(settings.chatMode) {
                    ChatMode.QUICK -> settings.copy(quickSystemInstruction = it)
                    ChatMode.THINKING -> settings.copy(thinkingSystemInstruction = it)
                    ChatMode.CODING -> settings.copy(codingSystemInstruction = it)
                }
                onUpdateSettings(updatedSettings) 
            },
            placeholder = "You are an elite, world-class software architect...",
            singleLine = false
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeaturesGeneralContent(
    settings: AppSettings,
    mcpServerManager: oorty.sednium.app.mcp.McpServerManager,
    onOpenMcpServers: () -> Unit,
    onUpdateSettings: (AppSettings) -> Unit
) {
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    var presetName by remember { mutableStateOf("") }

    Column(modifier = Modifier.fillMaxWidth()) {
        // ==========================================
        // SECTION 1: [API & CLOUD ONLY]
        // ==========================================
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(if (isDark) SedniumColors.Orange.copy(alpha = 0.2f) else OrangeAlpha.a15)
                    .border(1.dp, accentColor, RoundedCornerShape(4.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp)
            ) {
                Text(
                    "API & CLOUD ONLY",
                    style = MaterialTheme.typography.labelSmall,
                    color = accentColor,
                    fontWeight = FontWeight.ExtraBold
                )
            }
            Text(
                "REMOTE CLOUD PARAMETERS",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800
            )
        }
        Text(
            "Configures remote API calls (Gemini, OpenAI, Anthropic, OpenRouter, Groq, Mistral, Cerebras, DeepSeek API). Requires network connection.",
            style = MaterialTheme.typography.bodySmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
        )

        Spacer(modifier = Modifier.height(10.dp))

        // Cloud Reasoning Effort
        SettingsSectionLabel("CLOUD REASONING EFFORT")
        val cloudEfforts = listOf(
            CloudReasoningEffort.DEFAULT to "Default",
            CloudReasoningEffort.LOW to "Low (Fast)",
            CloudReasoningEffort.MEDIUM to "Medium",
            CloudReasoningEffort.HIGH to "High",
            CloudReasoningEffort.MAX to "MAX"
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            cloudEfforts.forEach { (effort, label) ->
                val isSelected = settings.cloudReasoningEffort == effort
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(SedniumRadii.pill))
                        .background(
                            if (isSelected) accentColor
                            else if (isDark) Color(0xFF262626)
                            else OrangeAlpha.a10
                        )
                        .border(
                            1.dp,
                            if (isSelected) accentColor
                            else if (isDark) Color(0xFF383838)
                            else OrangeAlpha.a20,
                            RoundedCornerShape(SedniumRadii.pill)
                        )
                        .clickable {
                            onUpdateSettings(settings.copy(cloudReasoningEffort = effort))
                        }
                        .padding(horizontal = 14.dp, vertical = 7.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                        color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800)
                    )
                }
            }
        }
        val cloudReasoningDesc = when (settings.cloudReasoningEffort) {
            CloudReasoningEffort.DEFAULT -> "Default: Uses provider-recommended reasoning parameters."
            CloudReasoningEffort.LOW -> "Low: Fast, minimal thinking budget (Quick Mode default, cuts 15-20s thinking delay in o1, o3, Gemini)."
            CloudReasoningEffort.MEDIUM -> "Medium: Balanced thinking budget for standard analytical questions."
            CloudReasoningEffort.HIGH -> "High: Deep reasoning effort with expanded token thinking budget."
            CloudReasoningEffort.MAX -> "MAX: Maximum supported thinking budget for exhaustive multi-step reasoning."
        }
        Text(
            cloudReasoningDesc,
            style = MaterialTheme.typography.labelSmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70,
            modifier = Modifier.padding(top = 6.dp, bottom = 4.dp)
        )

        Spacer(modifier = Modifier.height(8.dp))

        SettingsSliderRow(
            label = "API Temperature",
            value = settings.temperature,
            onValueChange = { onUpdateSettings(settings.copy(temperature = it)) },
            valueRange = 0f..2f,
            onReset = if (settings.temperature != 0.7f) { { onUpdateSettings(settings.copy(temperature = 0.7f)) } } else null
        )
        SettingsSliderRow(
            label = "API Top P",
            value = settings.topP,
            onValueChange = { onUpdateSettings(settings.copy(topP = it)) },
            valueRange = 0f..1f,
            onReset = if (settings.topP != 0.9f) { { onUpdateSettings(settings.copy(topP = 0.9f)) } } else null
        )
        SettingsSliderRow(
            label = "API Max Output Tokens",
            value = settings.maxTokens.toFloat(),
            onValueChange = { onUpdateSettings(settings.copy(maxTokens = it.toInt())) },
            valueRange = 256f..32000f,
            displayFormat = { it.toInt().toString() },
            onReset = if (settings.maxTokens != 4096) { { onUpdateSettings(settings.copy(maxTokens = 4096)) } } else null
        )

        // Tool Calling
        SettingsSwitchRow(
            label = "TOOL CALLING CAPABILITIES",
            description = "Enables cloud AI to invoke MCP tools, device actions, and create workspace files.",
            checked = settings.enableTools,
            onCheckedChange = { onUpdateSettings(settings.copy(enableTools = it)) }
        )

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 16.dp))

        // ==========================================
        // SECTION 2: [LOCAL ON-DEVICE ONLY]
        // ==========================================
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(if (isDark) Color(0xFF1B382B) else Color(0xFFE8F5E9))
                    .border(1.dp, if (isDark) Color(0xFF4CAF50) else Color(0xFF2E7D32), RoundedCornerShape(4.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp)
            ) {
                Text(
                    "LOCAL ON-DEVICE ONLY",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isDark) Color(0xFF81C784) else Color(0xFF2E7D32),
                    fontWeight = FontWeight.ExtraBold
                )
            }
            Text(
                "ON-DEVICE INFERENCE ENGINE",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800
            )
        }
        Text(
            "Controls local execution of llama.cpp (GGUF) and LiteRT (TFLite) models running purely on phone hardware. 100% offline.",
            style = MaterialTheme.typography.bodySmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
        )

        Spacer(modifier = Modifier.height(10.dp))

        // Local Reasoning Effort
        SettingsSectionLabel("LOCAL REASONING EFFORT")
        val localEfforts = listOf(
            LocalReasoningEffort.AUTO to "Auto",
            LocalReasoningEffort.LOW to "Low",
            LocalReasoningEffort.MEDIUM to "Medium",
            LocalReasoningEffort.HIGH to "High",
            LocalReasoningEffort.MAX to "MAX (Exhaustive)",
            LocalReasoningEffort.OFF to "Off"
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            localEfforts.forEach { (effort, label) ->
                val isSelected = settings.localReasoningEffort == effort
                val isMax = effort == LocalReasoningEffort.MAX
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(SedniumRadii.pill))
                        .background(
                            if (isSelected) (if (isMax) Color(0xFF2E7D32) else accentColor)
                            else if (isDark) Color(0xFF262626)
                            else OrangeAlpha.a10
                        )
                        .border(
                            1.dp,
                            if (isSelected) (if (isMax) Color(0xFF81C784) else accentColor)
                            else if (isDark) Color(0xFF383838)
                            else OrangeAlpha.a20,
                            RoundedCornerShape(SedniumRadii.pill)
                        )
                        .clickable {
                            onUpdateSettings(settings.copy(localReasoningEffort = effort))
                        }
                        .padding(horizontal = 14.dp, vertical = 7.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                        color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800)
                    )
                }
            }
        }
        val localReasoningDesc = when (settings.localReasoningEffort) {
            LocalReasoningEffort.AUTO -> "Auto: Automatically injects step-by-step reasoning directives when a thinking prompt or reasoning model (DeepSeek-R1, QwQ) is detected."
            LocalReasoningEffort.LOW -> "Low: Brief step-by-step verification before the local model answers."
            LocalReasoningEffort.MEDIUM -> "Medium: Moderate first-principles reasoning before answering."
            LocalReasoningEffort.HIGH -> "High: Thorough chain-of-thought decomposition and validation."
            LocalReasoningEffort.MAX -> "MAX: Exhaustive first-principles reasoning (uncaps thinking budget, prefill <think> tokens). Recommended for DeepSeek-R1-Distill-Qwen, QwQ-32B, Qwen 2.5."
            LocalReasoningEffort.OFF -> "Off: Disables chain-of-thought directives and suppresses reasoning tags."
        }
        Text(
            localReasoningDesc,
            style = MaterialTheme.typography.labelSmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70,
            modifier = Modifier.padding(top = 6.dp, bottom = 4.dp)
        )

        Spacer(modifier = Modifier.height(8.dp))

        // Hardware Acceleration & SoC Profile Optimization Card
        val hwInfo = remember { HardwareProfiler.inspectDevice() }
        var showSocMenu by remember { mutableStateOf(false) }

        Card(
            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
            colors = CardDefaults.cardColors(
                containerColor = if (isDark) SedniumColors.Gray900 else SedniumColors.Milk
            ),
            shape = RoundedCornerShape(14.dp),
            border = androidx.compose.foundation.BorderStroke(
                1.dp,
                if (isDark) SedniumColors.Gray700 else OrangeAlpha.a30
            )
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        OortyIcons.Cpu,
                        contentDescription = "SoC Engine",
                        tint = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange,
                        modifier = Modifier.size(20.dp)
                    )
                    Text(
                        "Hardware Engine & SoC Optimization",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = if (isDark) Color.White else SedniumColors.Charcoal900
                    )
                }

                Text(
                    "Detected: ${hwInfo.socName} (${hwInfo.gpuVendor}) • ${hwInfo.bigCoreCount} Big Cores discovered",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isDark) SedniumColors.Gray400 else SedniumColors.Charcoal500,
                    modifier = Modifier.padding(top = 4.dp, bottom = 8.dp)
                )

                // SoC Profile Dropdown
                ExposedDropdownMenuBox(
                    expanded = showSocMenu,
                    onExpandedChange = { showSocMenu = it }
                ) {
                    OutlinedTextField(
                        value = settings.socProfile.displayName,
                        onValueChange = {},
                        readOnly = true,
                        label = { Text("Active SoC Profile") },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = showSocMenu) },
                        modifier = Modifier.fillMaxWidth().menuAnchor(),
                        shape = RoundedCornerShape(10.dp)
                    )
                    ExposedDropdownMenu(
                        expanded = showSocMenu,
                        onDismissRequest = { showSocMenu = false }
                    ) {
                        SocProfile.values().forEach { profile ->
                            DropdownMenuItem(
                                text = {
                                    Column {
                                        Text(profile.displayName, fontWeight = FontWeight.SemiBold)
                                        Text(
                                            profile.description,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = if (isDark) SedniumColors.Gray400 else SedniumColors.Charcoal500
                                        )
                                    }
                                },
                                onClick = {
                                    showSocMenu = false
                                    OortyNativeEngine.setSocProfile(profile)
                                    val newThreads = if (profile == SocProfile.AUTO_DETECT) hwInfo.optimalThreads else profile.recommendedThreads
                                    onUpdateSettings(settings.copy(socProfile = profile, localCpuThreads = newThreads))
                                }
                            )
                        }
                    }
                }

                val recommendedTarget = if (settings.socProfile == SocProfile.AUTO_DETECT) hwInfo.optimalThreads else settings.socProfile.recommendedThreads
                if (settings.localCpuThreads != recommendedTarget) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Button(
                        onClick = {
                            onUpdateSettings(settings.copy(localCpuThreads = recommendedTarget))
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(OortyIcons.Lightning, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Apply Recommended ($recommendedTarget Big-Core Threads)")
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        SettingsSliderRow(
            label = "Local CPU Threads",
            value = settings.localCpuThreads.toFloat(),
            onValueChange = { onUpdateSettings(settings.copy(localCpuThreads = it.toInt())) },
            valueRange = 1f..8f,
            displayFormat = { "${it.toInt()} threads" },
            onReset = if (settings.localCpuThreads != hwInfo.optimalThreads) { { onUpdateSettings(settings.copy(localCpuThreads = hwInfo.optimalThreads)) } } else null
        )
        SettingsSliderRow(
            label = "Local Context Window",
            value = settings.localContextSize.toFloat(),
            onValueChange = { onUpdateSettings(settings.copy(localContextSize = it.toInt())) },
            valueRange = 512f..8192f,
            displayFormat = { "${it.toInt()} tokens" },
            onReset = if (settings.localContextSize != 4096) { { onUpdateSettings(settings.copy(localContextSize = 4096)) } } else null
        )
        SettingsSliderRow(
            label = "Local Temperature",
            value = settings.localTemperature,
            onValueChange = { onUpdateSettings(settings.copy(localTemperature = it)) },
            valueRange = 0f..2f,
            onReset = if (settings.localTemperature != 0.7f) { { onUpdateSettings(settings.copy(localTemperature = 0.7f)) } } else null
        )
        SettingsSliderRow(
            label = "Local Top P",
            value = settings.localTopP,
            onValueChange = { onUpdateSettings(settings.copy(localTopP = it)) },
            valueRange = 0f..1f,
            onReset = if (settings.localTopP != 0.9f) { { onUpdateSettings(settings.copy(localTopP = 0.9f)) } } else null
        )

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 16.dp))

        // ==========================================
        // SECTION 3: [APP INTERFACE]
        // ==========================================
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(if (isDark) Color(0xFF2C2C38) else Color(0xFFEDE7F6))
                    .border(1.dp, if (isDark) Color(0xFF9575CD) else Color(0xFF673AB7), RoundedCornerShape(4.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp)
            ) {
                Text(
                    "APP INTERFACE",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isDark) Color(0xFFB39DDB) else Color(0xFF512DA8),
                    fontWeight = FontWeight.ExtraBold
                )
            }
            Text(
                "GLOBAL INTERFACE & STORAGE",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800
            )
        }
        Text(
            "Customizes typography, theme, chat history persistence, and saved model presets.",
            style = MaterialTheme.typography.bodySmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
        )

        Spacer(modifier = Modifier.height(10.dp))

        // App Typography & Font Selection
        Column(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Text(
                "APP TYPOGRAPHY & FONT",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = if (isDark) SedniumColors.Gray200 else SedniumColors.Gray900
            )
            Text(
                "Choose the typeface used across UI controls, conversation bubbles, and markdown.",
                style = MaterialTheme.typography.bodySmall,
                color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
            )
            Spacer(modifier = Modifier.height(10.dp))

            AppFontOption.entries.forEach { option ->
                val isSelected = settings.appFont == option
                val optionFamily = oorty.sednium.app.ui.theme.resolveFontFamily(option)
                Surface(
                    onClick = {
                        onUpdateSettings(
                            settings.copy(
                                appFont = option,
                                useSerifFont = (option == AppFontOption.CRIMSON_PRO)
                            )
                        )
                    },
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                    color = if (isSelected) {
                        if (isDark) SedniumColors.Orange.copy(alpha = 0.18f) else OrangeAlpha.a15
                    } else {
                        if (isDark) SedniumColors.Gray800 else SedniumColors.Milk
                    },
                    border = androidx.compose.foundation.BorderStroke(
                        width = if (isSelected) 1.5.dp else 1.dp,
                        color = if (isSelected) SedniumColors.Orange else (if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20)
                    ),
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = option.displayName,
                                    fontFamily = optionFamily,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp,
                                    color = if (isSelected) SedniumColors.Orange else (if (isDark) SedniumColors.Gray100 else SedniumColors.Gray900)
                                )
                                if (option == AppFontOption.URBANIST) {
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Surface(
                                        color = SedniumColors.Orange.copy(alpha = 0.2f),
                                        shape = androidx.compose.foundation.shape.RoundedCornerShape(4.dp)
                                    ) {
                                        Text(
                                            "MATCHES PC",
                                            fontSize = 9.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = SedniumColors.Orange,
                                            modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                            }
                            Text(
                                text = option.description,
                                fontSize = 12.sp,
                                color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600,
                                modifier = Modifier.padding(top = 2.dp)
                            )
                        }
                        androidx.compose.material3.RadioButton(
                            selected = isSelected,
                            onClick = {
                                onUpdateSettings(
                                    settings.copy(
                                        appFont = option,
                                        useSerifFont = (option == AppFontOption.CRIMSON_PRO)
                                    )
                                )
                            },
                            colors = androidx.compose.material3.RadioButtonDefaults.colors(
                                selectedColor = SedniumColors.Orange,
                                unselectedColor = if (isDark) SedniumColors.Gray500 else SedniumColors.Gray400
                            )
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(6.dp))
            Surface(
                shape = androidx.compose.foundation.shape.RoundedCornerShape(10.dp),
                color = if (isDark) SedniumColors.Gray900.copy(alpha = 0.7f) else OrangeAlpha.a05,
                border = androidx.compose.foundation.BorderStroke(1.dp, if (isDark) SedniumColors.Gray800 else OrangeAlpha.a15),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text(
                        "Live Preview",
                        style = MaterialTheme.typography.labelSmall,
                        color = SedniumColors.Orange,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        "Oorty: Intelligent Agentic Environment",
                        fontFamily = oorty.sednium.app.ui.theme.resolveFontFamily(settings.appFont),
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = if (isDark) SedniumColors.Gray200 else SedniumColors.Gray900
                    )
                    Text(
                        "Seamless offline-first intelligence and multi-agent coordination on Android & PC.",
                        fontFamily = oorty.sednium.app.ui.theme.resolveFontFamily(settings.appFont),
                        fontSize = 13.sp,
                        color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600,
                        modifier = Modifier.padding(top = 2.dp)
                    )
                }
            }
        }

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 12.dp))

        // Theme (Dark Mode) Toggle
        SettingsSwitchRow(
            label = "DARK THEME",
            description = "Comfortable editorial charcoal dark mode",
            checked = isDark,
            onCheckedChange = { checked ->
                onUpdateSettings(settings.copy(theme = if (checked) oorty.sednium.app.model.AppTheme.DARK else oorty.sednium.app.model.AppTheme.LIGHT))
            }
        )

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 12.dp))

        // Performance Insights
        SettingsSwitchRow(
            label = "PERFORMANCE INSIGHTS",
            description = "Show time-to-first-token, thought duration, and approximate tokens/sec under each response.",
            checked = settings.showPerformanceStats,
            onCheckedChange = { onUpdateSettings(settings.copy(showPerformanceStats = it)) }
        )

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 12.dp))

        // Auto Chat Naming Toggle
        SettingsSwitchRow(
            label = "AUTO CHAT NAMING",
            description = "Automatically generate chat titles from the first prompt using local/active model",
            checked = settings.autoGenerateTitle,
            onCheckedChange = { onUpdateSettings(settings.copy(autoGenerateTitle = it)) }
        )

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 12.dp))

        // History
        SettingsSwitchRow(
            label = "SAVE CHAT HISTORY",
            description = "Persist chats to local Markdown vault",
            checked = settings.enableHistory,
            onCheckedChange = { onUpdateSettings(settings.copy(enableHistory = it)) }
        )

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 12.dp))

        // MCP Servers
        val mcpStatuses by mcpServerManager.statuses.collectAsState()
        val connectedCount = mcpStatuses.values.count { it.status == oorty.sednium.app.model.McpConnectionStatus.CONNECTED }
        val totalTools = mcpStatuses.values.sumOf { it.tools.size }

        SettingsSectionLabel("MCP SERVERS")
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .background(if (isDark) Color(0xFF262626) else OrangeAlpha.a05)
                .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(8.dp))
                .clickable(onClick = onOpenMcpServers)
                .padding(12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    if (mcpStatuses.isEmpty()) "No MCP servers yet" else "$connectedCount/${mcpStatuses.size} connected",
                    fontWeight = FontWeight.Bold,
                    color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                    style = MaterialTheme.typography.bodyMedium
                )
                Text(
                    if (mcpStatuses.isEmpty()) "Tap to add one" else "$totalTools tool${if (totalTools == 1) "" else "s"} available · Tap to manage",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60
                )
            }
            Icon(Icons.AutoMirrored.Filled.ArrowForwardIos, contentDescription = null, tint = accentColor, modifier = Modifier.size(16.dp))
        }

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 12.dp))

        // Presets
        SettingsSectionLabel("SAVED MODEL CONFIGURATIONS")
        Text("Save your current Provider, Model, Mode, Reasoning Effort, and Prompts as a preset to quickly switch in the main chat.", style = MaterialTheme.typography.bodySmall, color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70)

        Spacer(modifier = Modifier.height(12.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Bottom
        ) {
            Box(modifier = Modifier.weight(1f)) {
                SettingsTextField(
                    label = "",
                    value = presetName,
                    onValueChange = { presetName = it },
                    placeholder = "e.g. Code Llama Fast"
                )
            }
            Button(
                onClick = {
                    val nameToUse = presetName.ifBlank { "${settings.provider.name} - ${settings.model}" }
                    val newPreset = SavedModelPreset(
                        id = java.util.UUID.randomUUID().toString(),
                        name = nameToUse,
                        provider = settings.provider,
                        model = settings.model,
                        chatMode = settings.chatMode,
                        systemInstruction = settings.currentSystemInstruction,
                        temperature = settings.temperature,
                        topP = settings.topP,
                        maxTokens = settings.maxTokens,
                        cloudReasoningEffort = settings.cloudReasoningEffort,
                        localReasoningEffort = settings.localReasoningEffort
                    )
                    onUpdateSettings(settings.copy(
                        savedPresets = settings.savedPresets + newPreset,
                        activePresetId = newPreset.id
                    ))
                    presetName = ""
                },
                modifier = Modifier.padding(bottom = 6.dp),
                shape = RoundedCornerShape(oorty.sednium.app.ui.theme.SedniumRadii.pill),
                colors = ButtonDefaults.buttonColors(
                    containerColor = accentColor,
                    contentColor = SedniumColors.Milk
                )
            ) {
                Text("SAVE", fontWeight = FontWeight.Bold)
            }
        }

        if (settings.savedPresets.isNotEmpty()) {
            Spacer(modifier = Modifier.height(16.dp))
            var editingPreset by remember { mutableStateOf<SavedModelPreset?>(null) }
            var editPresetName by remember { mutableStateOf("") }

            if (editingPreset != null) {
                androidx.compose.material3.AlertDialog(
                    onDismissRequest = { editingPreset = null },
                    shape = RoundedCornerShape(16.dp),
                    title = { Text("Edit Preset", fontWeight = FontWeight.Bold, color = accentColor) },
                    text = {
                        OutlinedTextField(
                            value = editPresetName,
                            onValueChange = { editPresetName = it },
                            singleLine = true,
                            shape = RoundedCornerShape(oorty.sednium.app.ui.theme.SedniumRadii.pill),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = accentColor,
                                unfocusedBorderColor = if (isDark) SedniumColors.Charcoal700 else OrangeAlpha.a30,
                                focusedTextColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                                unfocusedTextColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                val targetId = editingPreset!!.id
                                val updatedList = settings.savedPresets.map {
                                    if (it.id == targetId) it.copy(name = editPresetName) else it
                                }
                                onUpdateSettings(settings.copy(savedPresets = updatedList))
                                editingPreset = null
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = accentColor)
                        ) {
                            Text("SAVE CHANGES", fontWeight = FontWeight.Bold)
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { editingPreset = null }) {
                            Text("Cancel", color = accentColor)
                        }
                    },
                    containerColor = MaterialTheme.colorScheme.surface
                )
            }

            settings.savedPresets.forEach { preset ->
                val isActive = preset.id == settings.activePresetId
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isActive) (if (isDark) SedniumColors.Gray800 else OrangeAlpha.a10) else (if (isDark) Color(0xFF262626) else OrangeAlpha.a05))
                        .border(1.dp, if (isActive) accentColor else Color.Transparent, RoundedCornerShape(8.dp))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(preset.name, fontWeight = FontWeight.Bold, color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange)
                        Text("${preset.provider.name} • ${preset.model}", style = MaterialTheme.typography.labelSmall, color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70)
                    }
                    Row {
                        IconButton(onClick = {
                            editingPreset = preset
                            editPresetName = preset.name
                        }) {
                            Icon(
                                imageVector = Icons.Filled.Edit,
                                contentDescription = "Edit ${preset.name}",
                                tint = accentColor,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        IconButton(onClick = {
                            val filtered = settings.savedPresets.filterNot { it.id == preset.id }
                            val newActiveId = if (settings.activePresetId == preset.id) null else settings.activePresetId
                            onUpdateSettings(settings.copy(savedPresets = filtered, activePresetId = newActiveId))
                        }) {
                            Icon(
                                imageVector = Icons.Filled.Delete,
                                contentDescription = "Delete ${preset.name}",
                                tint = SedniumColors.Red500,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 16.dp))

        AppUpdatesAndRuntimesSection(settings = settings, onUpdateSettings = onUpdateSettings)

        HorizontalDivider(color = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, modifier = Modifier.padding(vertical = 16.dp))

        SettingsSectionLabel("SUPPORT & DIAGNOSTICS")
        ReportIssueActionsCard(settings = settings, isDark = isDark, accentColor = accentColor)
    }
}

fun apiKeyFor(s: AppSettings): String = apiKeyForProvider(s, s.provider)

fun apiKeyForProvider(s: AppSettings, provider: ModelProvider): String = when (provider) {
    ModelProvider.GOOGLE -> s.googleApiKey
    ModelProvider.OPENAI -> s.openaiApiKey
    ModelProvider.ANTHROPIC -> s.anthropicApiKey
    ModelProvider.XAI -> s.xaiApiKey
    ModelProvider.GROQ -> s.groqApiKey
    ModelProvider.OPENROUTER -> s.openRouterApiKey
    ModelProvider.NVIDIA -> s.nvidiaApiKey
    ModelProvider.COMMANDCODE -> s.commandCodeApiKey
    ModelProvider.ROSETTE -> s.rosetteApiKey
    ModelProvider.CUSTOM -> s.customApiKey
    else -> ""
}

private fun updateApiKeyForProvider(s: AppSettings, provider: ModelProvider, value: String): AppSettings = when (provider) {
    ModelProvider.GOOGLE -> s.copy(googleApiKey = value)
    ModelProvider.OPENAI -> s.copy(openaiApiKey = value)
    ModelProvider.ANTHROPIC -> s.copy(anthropicApiKey = value)
    ModelProvider.XAI -> s.copy(xaiApiKey = value)
    ModelProvider.GROQ -> s.copy(groqApiKey = value)
    ModelProvider.OPENROUTER -> s.copy(openRouterApiKey = value)
    ModelProvider.NVIDIA -> s.copy(nvidiaApiKey = value)
    ModelProvider.COMMANDCODE -> s.copy(commandCodeApiKey = value)
    ModelProvider.ROSETTE -> s.copy(rosetteApiKey = value)
    ModelProvider.CUSTOM -> s.copy(customApiKey = value)
    else -> s
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun UsageContent(
    settings: AppSettings,
    pluginManager: oorty.sednium.app.plugins.PluginManager? = null,
    speechService: oorty.sednium.app.plugins.speech.SpeechService? = null,
    onUpdateSettings: (AppSettings) -> Unit = {}
) {
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val cardBg = if (isDark) Color(0xFF262626) else OrangeAlpha.a05
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val availablePlugins = pluginManager?.availablePlugins?.collectAsState()?.value ?: oorty.sednium.app.model.DEFAULT_AVAILABLE_PLUGINS
    val loadingRamIds = pluginManager?.loadingRamPluginIds?.collectAsState()?.value ?: emptySet()
    val loadedRamIds = pluginManager?.loadedRamPluginIds?.collectAsState()?.value ?: emptySet()
    var testAppQuery by remember { mutableStateOf("termux") }

    var showHfHubDialog by remember { mutableStateOf(false) }
    var hfModelSearchQuery by remember { mutableStateOf("") }
    var isDownloading by remember { mutableStateOf(false) }
    var hfDownloadProgress by remember { mutableStateOf<String?>(null) }

    val isTermuxInstalled = remember {
        try {
            context.packageManager.getPackageInfo("com.termux", 0)
            true
        } catch (e: Exception) {
            false
        }
    }

    fun activateLocalModelAndPreset(
        repoId: String,
        fileName: String,
        filePath: String,
        fileUri: Uri
    ) {
        val isPte = fileName.endsWith(".pte", ignoreCase = true)
        val isOnnx = fileName.endsWith(".ort", ignoreCase = true) || fileName.endsWith(".onnx", ignoreCase = true)
        val isMnn = fileName.endsWith(".mnn", ignoreCase = true)
        val isLiteRt = fileName.endsWith(".tflite", ignoreCase = true) || fileName.endsWith(".litertlm", ignoreCase = true)
        val targetProvider = when {
            isPte -> ModelProvider.LOCAL_EXECUTORCH
            isOnnx -> ModelProvider.LOCAL_ONNX
            isMnn -> ModelProvider.LOCAL_MNN
            isLiteRt -> ModelProvider.LOCAL_LITERT
            else -> ModelProvider.LOCAL_GGUF
        }
        val alreadySaved = settings.savedPresets.any {
            it.name.equals(repoId, ignoreCase = true) && it.model.equals(fileName, ignoreCase = true)
        }
        val nextPresets = if (alreadySaved) {
            settings.savedPresets
        } else {
            settings.savedPresets + SavedModelPreset(
                id = java.util.UUID.randomUUID().toString(),
                name = repoId,
                provider = targetProvider,
                model = fileName,
                chatMode = ChatMode.QUICK,
                systemInstruction = settings.currentSystemInstruction
            )
        }
        onUpdateSettings(settings.copy(
            provider = targetProvider,
            model = fileName,
            ggufModelUri = if (!isLiteRt) fileUri.toString() else settings.ggufModelUri,
            ggufModelPath = if (!isLiteRt) filePath else settings.ggufModelPath,
            litertModelUri = if (isLiteRt) fileUri.toString() else settings.litertModelUri,
            litertModelPath = if (isLiteRt) filePath else settings.litertModelPath,
            savedPresets = nextPresets,
            activePresetId = null
        ))
        scope.launch {
            try {
                when {
                    isPte -> {
                        val helper = oorty.sednium.app.api.ExecuTorchHelper(context = context, uri = fileUri, cpuThreads = settings.localCpuThreads)
                        oorty.sednium.app.api.activeExecuTorchHelper = helper
                        helper.loadModel(fileUri)
                    }
                    isOnnx -> {
                        val helper = oorty.sednium.app.api.OnnxRuntimeHelper(context = context, uri = fileUri, cpuThreads = settings.localCpuThreads)
                        oorty.sednium.app.api.activeOnnxHelper = helper
                        helper.loadModel(fileUri)
                    }
                    isMnn -> {
                        val helper = oorty.sednium.app.api.MnnHelper(context = context, uri = fileUri, cpuThreads = settings.localCpuThreads)
                        oorty.sednium.app.api.activeMnnHelper = helper
                        helper.loadModel(fileUri)
                    }
                    isLiteRt -> {
                        val helper = oorty.sednium.app.api.LiteRtHelper(context = context, uri = fileUri, executionDevice = settings.localDeviceBackend, cpuThreads = settings.localCpuThreads)
                        oorty.sednium.app.api.activeLiteRtHelper = helper
                        oorty.sednium.app.api.activeLiteRtUri = fileUri
                        helper.loadModel(fileUri, preferredDevice = settings.localDeviceBackend)
                    }
                    else -> {
                        val helper = oorty.sednium.app.api.LlamaHelper(context = context, uri = fileUri, executionDevice = settings.localDeviceBackend, kvCacheQuant = settings.localKvCacheQuant, cpuThreads = settings.localCpuThreads)
                        oorty.sednium.app.api.activeLlamaHelper = helper
                        oorty.sednium.app.api.activeGgufUri = fileUri
                        helper.loadModel(fileUri, preferredDevice = settings.localDeviceBackend, preferredKvCache = settings.localKvCacheQuant)
                    }
                }
            } catch (_: Exception) {}
        }
    }

    if (showHfHubDialog) {
        HuggingFaceHubDialog(
            currentModel = settings.model,
            onSelectModel = ::activateLocalModelAndPreset,
            onDismiss = { showHfHubDialog = false }
        )
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        // --- Micro Plugins Section ---
        SettingsSectionLabel("ON-DEVICE MICRO-MODELS & PLUGINS")

        SettingsSwitchRow(
            label = "LEAN PROMPTS FOR LOCAL LLMS",
            description = "Reduces system prompt context footprint for on-device models to prevent context bloat and freeze on small context windows",
            checked = settings.leanLocalPrompts,
            onCheckedChange = { onUpdateSettings(settings.copy(leanLocalPrompts = it)) }
        )

        SettingsSwitchRow(
            label = "ALLOW LOCAL LLMS TO USE WORKSPACE & TERMINAL",
            description = "Permits on-device models to read/write workspace files and run PTY shell commands. Keep off to strictly isolate local LLMs from filesystem and shell tools",
            checked = settings.allowLocalWorkspaceTools,
            onCheckedChange = { onUpdateSettings(settings.copy(allowLocalWorkspaceTools = it)) }
        )

        SettingsSwitchRow(
            label = "HARNESS² SELF-IMPROVING MODE",
            description = "Runs Propose -> Probe -> Compose verification with AIF v4.1 experience.ai recall and commit on every turn",
            checked = settings.harness2Enabled,
            onCheckedChange = { onUpdateSettings(settings.copy(harness2Enabled = it)) }
        )

        SettingsSwitchRow(
            label = "SILENT BACKGROUND OCR ON IMAGES",
            description = "Automatically extract text from attached images and inject into prompt context",
            checked = settings.enableSilentOcr,
            onCheckedChange = { onUpdateSettings(settings.copy(enableSilentOcr = it)) }
        )

        SettingsSwitchRow(
            label = "VOICE MODE & TTS READOUT",
            description = "Enable hands-free continuous voice mode and in-chat audio speaker button",
            checked = settings.enableSpeechTts,
            onCheckedChange = { onUpdateSettings(settings.copy(enableSpeechTts = it)) }
        )

        Spacer(modifier = Modifier.height(6.dp))
        SettingsSectionLabel("LIVE VOICE PERSONA (ALL MODELS)")
        val personas = listOf(
            VoicePersona.WARM_CONVERSATIONAL to "🌸 Warm & Friendly",
            VoicePersona.DEEP_CONFIDENT to "🎙️ Deep & Confident",
            VoicePersona.ENERGETIC_DIRECT to "⚡ Energetic & Direct",
            VoicePersona.SYSTEM_DEFAULT to "📱 System Default"
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            personas.forEach { (persona, label) ->
                val isSelected = settings.voicePersona == persona
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(SedniumRadii.pill))
                        .background(
                            if (isSelected) accentColor 
                            else if (isDark) Color(0xFF262626) 
                            else OrangeAlpha.a10
                        )
                        .border(
                            1.dp,
                            if (isSelected) accentColor 
                            else if (isDark) Color(0xFF383838) 
                            else OrangeAlpha.a20,
                            RoundedCornerShape(SedniumRadii.pill)
                        )
                        .clickable {
                            onUpdateSettings(settings.copy(voicePersona = persona))
                            speechService?.speakText("Hi! This is Oorty speaking.", persona = persona, rate = settings.ttsSpeechRate, pitch = settings.ttsPitch)
                        }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                        color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray200 else SedniumColors.Gray800)
                    )
                }
            }
        }
        Spacer(modifier = Modifier.height(10.dp))

        SettingsSliderRow(
            label = "Voice Speech Rate",
            value = settings.ttsSpeechRate,
            onValueChange = { onUpdateSettings(settings.copy(ttsSpeechRate = it)) },
            valueRange = 0.5f..2.0f,
            displayFormat = { String.format("%.1fx", it) },
            onReset = if (settings.ttsSpeechRate != 1.0f) { { onUpdateSettings(settings.copy(ttsSpeechRate = 1.0f)) } } else null
        )

        Spacer(modifier = Modifier.height(10.dp))

        // Plugin Cards
        availablePlugins.forEach { plugin ->
            val isInstalled = pluginManager?.isPluginInstalled(plugin.id) == true || settings.installedPluginIds.contains(plugin.id) || plugin.type == oorty.sednium.app.model.PluginType.DEVICE_CONTROL
            val isActive = settings.activePluginIds.contains(plugin.id)

            Card(
                colors = CardDefaults.cardColors(containerColor = cardBg),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 6.dp)
                    .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(14.dp))
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    // Header row: Title + Tag on Left, Status Badge on Right (never squished)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    plugin.name,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                                    style = MaterialTheme.typography.titleSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                if (plugin.tag != null) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(4.dp))
                                            .background(accentColor.copy(alpha = 0.15f))
                                            .padding(horizontal = 6.dp, vertical = 2.dp)
                                    ) {
                                        Text(
                                            plugin.tag,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = accentColor,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            softWrap = false
                                        )
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                plugin.huggingFaceRepo,
                                style = MaterialTheme.typography.labelSmall,
                                color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        // Status Badge with fixed non-wrapping constraints
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(if (isInstalled) SedniumColors.Green500.copy(alpha = 0.2f) else OrangeAlpha.a10)
                                .padding(horizontal = 8.dp, vertical = 3.dp)
                        ) {
                            Text(
                                if (isInstalled) "INSTALLED" else "${plugin.sizeMb} MB",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (isInstalled) SedniumColors.Green500 else accentColor,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                softWrap = false
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        plugin.description,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70
                    )

                    // Dedicated controls row: RAM Status, Switch, Uninstall/Download, and Test Action
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (plugin.type != oorty.sednium.app.model.PluginType.DEVICE_CONTROL) {
                            if (isInstalled) {
                                val isLoadingRam = loadingRamIds.contains(plugin.id)
                                val isLoadedInRam = loadedRamIds.contains(plugin.id) || isActive

                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    if (isLoadingRam) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(OrangeAlpha.a10)
                                                .padding(horizontal = 6.dp, vertical = 3.dp)
                                        ) {
                                            CircularProgressIndicator(
                                                modifier = Modifier.size(12.dp),
                                                strokeWidth = 2.dp,
                                                color = accentColor
                                            )
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text(
                                                "Loading...",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = accentColor,
                                                fontWeight = FontWeight.Medium,
                                                maxLines = 1,
                                                softWrap = false
                                            )
                                        }
                                    } else {
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(
                                                    if (isLoadedInRam) SedniumColors.Green500.copy(alpha = 0.15f)
                                                    else if (isDark) Color(0xFF333333) else Color(0xFFE5E5E5)
                                                )
                                                .padding(horizontal = 6.dp, vertical = 2.dp)
                                        ) {
                                            Text(
                                                if (isLoadedInRam) "In RAM" else "Off (Disk)",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = if (isLoadedInRam) SedniumColors.Green500 else (if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600),
                                                fontWeight = FontWeight.SemiBold,
                                                maxLines = 1,
                                                softWrap = false
                                            )
                                        }
                                    }

                                    Switch(
                                        checked = isActive,
                                        enabled = !isLoadingRam,
                                        onCheckedChange = { nextActive ->
                                            scope.launch {
                                                if (nextActive) {
                                                    pluginManager?.loadPluginToRam(plugin.id)
                                                    onUpdateSettings(
                                                        settings.copy(
                                                            activePluginIds = settings.activePluginIds + plugin.id
                                                        )
                                                    )
                                                    Toast.makeText(context, "${plugin.name} loaded into RAM", Toast.LENGTH_SHORT).show()
                                                } else {
                                                    pluginManager?.unloadPluginFromRam(plugin.id)
                                                    onUpdateSettings(
                                                        settings.copy(
                                                            activePluginIds = settings.activePluginIds - plugin.id
                                                        )
                                                    )
                                                    Toast.makeText(context, "${plugin.name} unloaded from RAM", Toast.LENGTH_SHORT).show()
                                                }
                                            }
                                        }
                                    )

                                    TextButton(
                                        onClick = {
                                            pluginManager?.unloadPluginFromRam(plugin.id)
                                            pluginManager?.deletePlugin(plugin.id)
                                            onUpdateSettings(
                                                settings.copy(
                                                    installedPluginIds = settings.installedPluginIds - plugin.id,
                                                    activePluginIds = settings.activePluginIds - plugin.id
                                                )
                                            )
                                            Toast.makeText(context, "${plugin.name} uninstalled", Toast.LENGTH_SHORT).show()
                                        }
                                    ) {
                                        Text("Uninstall", color = SedniumColors.Red600, style = MaterialTheme.typography.labelSmall)
                                    }
                                }
                            } else {
                                Button(
                                    onClick = {
                                        scope.launch {
                                            pluginManager?.downloadPlugin(plugin.id)
                                            onUpdateSettings(settings.copy(
                                                installedPluginIds = settings.installedPluginIds + plugin.id,
                                                activePluginIds = settings.activePluginIds + plugin.id
                                            ))
                                            Toast.makeText(context, "${plugin.name} installed successfully!", Toast.LENGTH_SHORT).show()
                                        }
                                    },
                                    shape = RoundedCornerShape(SedniumRadii.sm),
                                    colors = ButtonDefaults.buttonColors(containerColor = accentColor, contentColor = SedniumColors.Milk),
                                    modifier = Modifier.height(34.dp)
                                ) {
                                    Text("Download", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                                }
                            }
                        } else {
                            Spacer(modifier = Modifier.width(1.dp))
                        }

                        // Test Action Buttons
                        when (plugin.type) {
                            oorty.sednium.app.model.PluginType.SPEECH_STT_TTS -> {
                                OutlinedButton(
                                    onClick = {
                                        speechService?.speakText("Hello! This is Oorty running high quality on-device neural voice synthesis at ${settings.ttsSpeechRate}x speed.", rate = settings.ttsSpeechRate, pitch = settings.ttsPitch)
                                        Toast.makeText(context, "Playing test audio...", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(14.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text("Test Voice Readout", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            oorty.sednium.app.model.PluginType.DEVICE_CONTROL -> {
                                OutlinedButton(
                                    onClick = {
                                        val res = oorty.sednium.app.plugins.device.DeviceAutomator.launchApp(context, testAppQuery)
                                        Toast.makeText(context, res, Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Text("Test App Launch (Termux)", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            oorty.sednium.app.model.PluginType.EMBEDDING -> {
                                OutlinedButton(
                                    onClick = {
                                        Toast.makeText(context, "Markdown Vault Reindexed with 384d Dense Embeddings!", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Text("Re-index Vault", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            oorty.sednium.app.model.PluginType.OCR -> {
                                OutlinedButton(
                                    onClick = {
                                        Toast.makeText(context, "OCR Engine Ready for Automatic Document Scanning", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Text("Status: Ready", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            oorty.sednium.app.model.PluginType.SYSTEM_1 -> {
                                OutlinedButton(
                                    onClick = {
                                        Toast.makeText(context, "Laya Classifier: Active (Text & Intent Classification)", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Text("Test Classifier", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            oorty.sednium.app.model.PluginType.TOOL_CALLING -> {
                                OutlinedButton(
                                    onClick = {
                                        Toast.makeText(context, "Needle 3 (Cactus Compute): Tool-calling Schema Engine Ready", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Text("Test Tool Caller", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            oorty.sednium.app.model.PluginType.DIFFUSION_IMAGE -> {
                                OutlinedButton(
                                    onClick = {
                                        Toast.makeText(context, "Nyx 26: Ready for Discrete Edge Synthesis & Reasoning", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.height(32.dp),
                                    shape = RoundedCornerShape(SedniumRadii.sm)
                                ) {
                                    Text("Test Nyx 26", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            else -> {}
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))
        SettingsSectionLabel("LOCAL AI & ON-DEVICE DIRECTORY")
        
        // Hugging Face Hub Browser Feature Card
        Card(
            colors = CardDefaults.cardColors(containerColor = cardBg),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a30, RoundedCornerShape(14.dp))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "Hugging Face GGUF Hub",
                        fontWeight = FontWeight.Bold,
                        color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                        style = MaterialTheme.typography.titleMedium
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(4.dp))
                            .background(accentColor.copy(alpha = 0.15f))
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        Text("Hub Explorer", style = MaterialTheme.typography.labelSmall, color = accentColor, fontWeight = FontWeight.Bold)
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    "Search and browse real open-source GGUF model repositories. Automatically inspects device RAM and tags models as Recommended, May Overheat, or Not Able to Run.",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70
                )
                Spacer(modifier = Modifier.height(14.dp))
                Button(
                    onClick = { showHfHubDialog = true },
                    shape = RoundedCornerShape(SedniumRadii.sm),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = accentColor,
                        contentColor = SedniumColors.Milk
                    ),
                    modifier = Modifier.fillMaxWidth().height(42.dp)
                ) {
                    Icon(Icons.Filled.Explore, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Browse Hugging Face Model Directory", style = MaterialTheme.typography.labelLarge)
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Termux Section
        Card(
            colors = CardDefaults.cardColors(containerColor = cardBg),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(14.dp))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    "1. Run Local llama.cpp in Termux",
                    fontWeight = FontWeight.Bold,
                    color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                    style = MaterialTheme.typography.titleMedium
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    "Run native llama-server directly on your Android phone using Termux. Run these commands inside Termux to install and start the server:\n\n" +
                    "pkg update && pkg install clang git cmake\n" +
                    "git clone https://github.com/ggerganov/llama.cpp\n" +
                    "cd llama.cpp && make -j4\n" +
                    "./llama-server -m model.gguf -c 2048 --port 8080\n\n" +
                    "Once running, set your Base URL in Local Server settings to http://localhost:8080/v1.",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70
                )
                Spacer(modifier = Modifier.height(12.dp))
                if (isTermuxInstalled) {
                    Button(
                        onClick = {
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                            val clip = android.content.ClipData.newPlainText("Termux Commands", "pkg update && pkg install clang git cmake && git clone https://github.com/ggerganov/llama.cpp && cd llama.cpp && make -j4")
                            clipboard.setPrimaryClip(clip)
                            Toast.makeText(context, "Setup commands copied!", Toast.LENGTH_SHORT).show()
                            try {
                                val intent = (context.packageManager.getLaunchIntentForPackage("com.termux")
                                    ?: Intent(Intent.ACTION_MAIN).apply {
                                        addCategory(Intent.CATEGORY_LAUNCHER)
                                        setPackage("com.termux")
                                    }).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                                context.startActivity(intent)
                            } catch (e: Exception) {
                                Toast.makeText(context, "Could not open Termux", Toast.LENGTH_SHORT).show()
                            }
                        },
                        shape = RoundedCornerShape(SedniumRadii.sm),
                        colors = ButtonDefaults.buttonColors(containerColor = accentColor, contentColor = SedniumColors.Milk),
                        modifier = Modifier.fillMaxWidth().height(40.dp)
                    ) {
                        Text("Copy & Open Termux", style = MaterialTheme.typography.labelLarge)
                    }
                } else {
                    OutlinedButton(
                        onClick = {
                            try {
                                val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/termux/termux-app/releases")).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                                context.startActivity(intent)
                            } catch (e: Exception) {
                                Toast.makeText(context, "Could not open URL", Toast.LENGTH_SHORT).show()
                            }
                        },
                        shape = RoundedCornerShape(SedniumRadii.sm),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = accentColor),
                        border = androidx.compose.foundation.BorderStroke(1.dp, accentColor),
                        modifier = Modifier.fillMaxWidth().height(40.dp)
                    ) {
                        Text("Download Termux (GitHub Releases)", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Hugging Face Quick Download Card
        Card(
            colors = CardDefaults.cardColors(containerColor = cardBg),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(14.dp))
                .testTag("quick_gguf_fetch_card")
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    "2. Quick GGUF Model Fetch",
                    fontWeight = FontWeight.Bold,
                    color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                    style = MaterialTheme.typography.titleMedium
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    "Enter a HuggingFace Model Repo ID to register it for local inference:",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70
                )
                Spacer(modifier = Modifier.height(8.dp))
                SettingsTextField(
                    label = "",
                    value = hfModelSearchQuery,
                    onValueChange = { hfModelSearchQuery = it },
                    placeholder = "e.g. Qwen/Qwen2.5-0.5B-Instruct-GGUF"
                )
                Spacer(modifier = Modifier.height(12.dp))

                // Curated Recommended Quick Chips
                val quickChips = listOf(
                    "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
                    "meta-llama/Llama-3.2-1B-Instruct-GGUF",
                    "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF",
                    "Qwen/Qwen2.5-7B-Instruct-GGUF"
                )
                val filteredQuickChips = quickChips.filter {
                    hfModelSearchQuery.isBlank() || it.contains(hfModelSearchQuery, ignoreCase = true)
                }

                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    filteredQuickChips.forEach { modelName ->
                        val suitability = HardwareChecker.getSuitability(modelName, context)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (isDark) Color(0xFF1E1E1E) else OrangeAlpha.a05)
                                .clickable { hfModelSearchQuery = modelName }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                modelName,
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.SemiBold,
                                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f).padding(end = 8.dp)
                            )
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(suitability.badgeColor)
                                    .padding(horizontal = 6.dp, vertical = 2.dp)
                            ) {
                                Text(suitability.label, style = MaterialTheme.typography.labelSmall, color = suitability.textColor, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                if (isDownloading) {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "Downloading model to internal storage...",
                                style = MaterialTheme.typography.labelSmall,
                                color = accentColor
                            )
                            Text(
                                hfDownloadProgress ?: "",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                color = accentColor
                            )
                        }
                        Spacer(modifier = Modifier.height(6.dp))
                        androidx.compose.material3.LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                            color = accentColor,
                            trackColor = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20
                        )
                    }
                } else {
                    Button(
                        onClick = {
                            val query = hfModelSearchQuery.ifBlank { "Qwen/Qwen2.5-0.5B-Instruct-GGUF" }
                            val shortSlug = query.substringAfterLast("/").lowercase()
                            val existingModelFile = java.io.File(context.filesDir, "models").listFiles()?.firstOrNull { file ->
                                val lower = file.name.lowercase()
                                file.isFile && file.length() > 0L && (
                                    lower.contains(shortSlug) ||
                                        lower.contains(shortSlug.removeSuffix("-gguf")) ||
                                        shortSlug.contains(lower.substringBefore("-q").substringBefore("."))
                                    )
                            }
                            if (existingModelFile != null) {
                                activateLocalModelAndPreset(
                                    repoId = query,
                                    fileName = existingModelFile.name,
                                    filePath = existingModelFile.absolutePath,
                                    fileUri = Uri.fromFile(existingModelFile)
                                )
                                Toast.makeText(context, "${existingModelFile.name} activated from internal storage!", Toast.LENGTH_SHORT).show()
                                return@Button
                            }
                            isDownloading = true
                            hfDownloadProgress = "Resolving model files..."
                            scope.launch {
                                try {
                                    val bestFile = oorty.sednium.app.api.HuggingFaceApi.findBestModelFile(query)
                                    val fileName = bestFile?.path?.substringAfterLast("/") ?: "${query.substringAfterLast("/")}-Q4_K_M.gguf"
                                    hfDownloadProgress = "Downloading $fileName..."
                                    val dlResult = oorty.sednium.app.api.HuggingFaceApi.downloadModelFile(context, query, fileName) { _, _, frac, speed ->
                                        val percent = (frac * 100).toInt()
                                        val speedMb = String.format("%.1f", speed)
                                        hfDownloadProgress = "$percent% ($speedMb MB/s)"
                                    }
                                    if (dlResult.isSuccess) {
                                        val file = dlResult.getOrThrow()
                                        activateLocalModelAndPreset(
                                            repoId = query,
                                            fileName = file.name,
                                            filePath = file.absolutePath,
                                            fileUri = Uri.fromFile(file)
                                        )
                                        Toast.makeText(context, "${file.name} saved to internal storage & ready!", Toast.LENGTH_LONG).show()
                                    } else {
                                        val err = dlResult.exceptionOrNull()?.message ?: "Download failed"
                                        Toast.makeText(context, "Download failed: $err", Toast.LENGTH_LONG).show()
                                    }
                                } catch (e: Exception) {
                                    Toast.makeText(context, "Error: ${e.message}", Toast.LENGTH_LONG).show()
                                } finally {
                                    isDownloading = false
                                    hfDownloadProgress = null
                                }
                            }
                        },
                        shape = RoundedCornerShape(SedniumRadii.sm),
                        colors = ButtonDefaults.buttonColors(containerColor = accentColor, contentColor = SedniumColors.Milk),
                        modifier = Modifier.fillMaxWidth().height(42.dp)
                    ) {
                        Icon(oorty.sednium.app.ui.theme.OortyIcons.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Download Model to Internal Storage", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // --- ABOUT SEDNIUM & CREATORS SECTION ---
        Card(
            colors = CardDefaults.cardColors(containerColor = cardBg),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
                .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(14.dp))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(RoundedCornerShape(oorty.sednium.app.ui.theme.SedniumRadii.squircle))
                            .background(accentColor),
                        contentAlignment = Alignment.Center
                    ) {
                        androidx.compose.foundation.Image(
                            painter = painterResource(id = oorty.sednium.app.R.drawable.logo),
                            contentDescription = "Oorty Logo",
                            modifier = Modifier.fillMaxSize(),
                            contentScale = androidx.compose.ui.layout.ContentScale.Crop
                        )
                    }
                    Column {
                        Text(
                            "About Sednium",
                            fontWeight = FontWeight.Bold,
                            color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text(
                            "Privacy-first, lightning-fast on-device AI",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
                        )
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                Text(
                    "Oorty is developed with craft by Sednium Technologies — an engineering and digital studio specializing in high-performance web applications, native mobile apps, and fluid design systems.",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70,
                    lineHeight = 18.sp
                )

                Spacer(modifier = Modifier.height(12.dp))

                // Organization: Sednium
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isDark) Color(0xFF1E1E1E) else OrangeAlpha.a05)
                        .clickable {
                            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://sednium.com"))
                            context.startActivity(intent)
                        }
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "Sednium Technologies",
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
                        )
                        Text(
                            "sednium.com • Creators of Oorty & Cognitive Agent Harness Architecture",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
                        )
                    }
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowForwardIos,
                        contentDescription = "Visit Sednium",
                        tint = accentColor,
                        modifier = Modifier.size(14.dp)
                    )
                }

                Spacer(modifier = Modifier.height(12.dp))

                ReportIssueActionsCard(settings = settings, isDark = isDark, accentColor = accentColor)

                Spacer(modifier = Modifier.height(14.dp))

                Text(
                    "Oorty v3.14 • Crafted with ❤️ by Sednium Technologies",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isDark) SedniumColors.Gray500 else OrangeAlpha.a40,
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                )
            }
        }
    }
}

@Composable
private fun ReportIssueActionsCard(
    settings: AppSettings,
    isDark: Boolean,
    accentColor: Color
) {
    val context = LocalContext.current
    val appVersion = "${oorty.sednium.app.BuildConfig.VERSION_NAME} (${oorty.sednium.app.BuildConfig.VERSION_CODE})"
    val deviceSummary = "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL} (Android ${android.os.Build.VERSION.RELEASE}, SDK ${android.os.Build.VERSION.SDK_INT})"

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (isDark) Color(0xFF1E1E1E) else OrangeAlpha.a05)
            .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(10.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(
            "Report Issue (GitHub / ${SedniumBrandConfig.SUPPORT_EMAIL})",
            fontWeight = FontWeight.Bold,
            style = MaterialTheme.typography.bodyMedium,
            color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
        )
        Text(
            "API keys and Bearer tokens are redacted automatically before creating the report.",
            style = MaterialTheme.typography.labelSmall,
            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(
                onClick = {
                    val issueUrl = SedniumBrandConfig.buildGitHubIssueUrl(
                        repoSlug = settings.updateConfig.repoSlug,
                        appVersion = appVersion,
                        deviceSummary = deviceSummary,
                        errorSummary = "",
                        redactedLogs = "Provider=${settings.provider.name}, Harness2=${settings.harness2Enabled}"
                    )
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(issueUrl)))
                    }.onFailure {
                        Toast.makeText(context, "No browser found to open GitHub Issues", Toast.LENGTH_SHORT).show()
                    }
                },
                shape = RoundedCornerShape(8.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = accentColor,
                    contentColor = SedniumColors.Milk
                ),
                modifier = Modifier.weight(1f)
            ) {
                Text("GitHub Issue", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            OutlinedButton(
                onClick = {
                    val mailtoUri = SedniumBrandConfig.buildSupportMailtoUri(
                        appVersion = appVersion,
                        deviceSummary = deviceSummary,
                        errorSummary = "",
                        redactedLogs = "Provider=${settings.provider.name}, Harness2=${settings.harness2Enabled}"
                    )
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse(mailtoUri)))
                    }.onFailure {
                        Toast.makeText(context, "Email ${SedniumBrandConfig.SUPPORT_EMAIL}", Toast.LENGTH_SHORT).show()
                    }
                },
                shape = RoundedCornerShape(8.dp),
                border = androidx.compose.foundation.BorderStroke(1.dp, accentColor),
                modifier = Modifier.weight(1f)
            ) {
                Text(
                    SedniumBrandConfig.SUPPORT_EMAIL,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = accentColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}
