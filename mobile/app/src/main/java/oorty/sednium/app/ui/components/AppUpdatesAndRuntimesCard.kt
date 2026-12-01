package oorty.sednium.app.ui.components

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import oorty.sednium.app.BuildConfig
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ReleaseChannel
import oorty.sednium.app.model.RuntimeEngineKind
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.OrangeAlpha
import oorty.sednium.app.ui.theme.SedniumColors
import oorty.sednium.app.ui.theme.SedniumRadii
import oorty.sednium.app.update.AndroidAppUpdater
import oorty.sednium.app.update.AndroidRuntimeManager
import oorty.sednium.app.update.RuntimeAvailabilitySource
import oorty.sednium.app.update.RuntimeStatus
import oorty.sednium.app.update.SelectedReleaseArtifact
import oorty.sednium.app.update.UpdateCheckOutcome

@Composable
fun AppUpdatesAndRuntimesSection(
    settings: AppSettings,
    onUpdateSettings: (AppSettings) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val cardBg = if (isDark) Color(0xFF1A1A1A) else SedniumColors.Milk

    var isChecking by remember { mutableStateOf(false) }
    var isInstalling by remember { mutableStateOf(false) }
    var downloadProgress by remember { mutableStateOf<Float?>(null) }
    var updateStatusText by remember { mutableStateOf<String?>(null) }
    var availableArtifact by remember { mutableStateOf<SelectedReleaseArtifact?>(null) }

    var runtimeStatuses by remember { mutableStateOf<List<RuntimeStatus>>(emptyList()) }
    var termuxBridgeReady by remember { mutableStateOf(false) }
    var installingEngine by remember { mutableStateOf<RuntimeEngineKind?>(null) }

    fun refreshRuntimes() {
        val signerPin = settings.updateConfig.trustedSignerSha256.ifBlank {
            SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256
        }
        runtimeStatuses = AndroidRuntimeManager.inspectAllRuntimes(context, signerPin)
        termuxBridgeReady = AndroidRuntimeManager.isTermuxBridgeAvailable(context)
    }

    LaunchedEffect(settings.updateConfig.trustedSignerSha256) {
        refreshRuntimes()
    }

    SettingsSectionLabel("APP UPDATES (GITHUB RELEASES)")
    Card(
        colors = CardDefaults.cardColors(containerColor = cardBg),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp)
            .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(14.dp))
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            SettingsTextField(
                label = "GITHUB REPOSITORY (OWNER/REPO)",
                value = settings.updateConfig.repoSlug,
                onValueChange = { raw ->
                    onUpdateSettings(
                        settings.copy(
                            updateConfig = settings.updateConfig.copy(repoSlug = raw)
                        )
                    )
                },
                placeholder = SedniumBrandConfig.DEFAULT_GITHUB_REPO
            )

            Text(
                "RELEASE CHANNEL",
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.Bold,
                color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ReleaseChannel.entries.forEach { channel ->
                    val selected = settings.updateConfig.channel == channel
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(SedniumRadii.sm))
                            .background(if (selected) accentColor else if (isDark) Color(0xFF262626) else OrangeAlpha.a10)
                            .border(
                                1.dp,
                                if (selected) accentColor else if (isDark) Color(0xFF383838) else OrangeAlpha.a20,
                                RoundedCornerShape(SedniumRadii.sm)
                            )
                            .clickable {
                                onUpdateSettings(
                                    settings.copy(
                                        updateConfig = settings.updateConfig.copy(channel = channel)
                                    )
                                )
                            }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (channel == ReleaseChannel.STABLE) "Stable" else "Prerelease",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (selected) SedniumColors.Milk else if (isDark) SedniumColors.Gray200 else SedniumColors.Orange
                        )
                    }
                }
            }

            SettingsSwitchRow(
                label = "AUTO-CHECK FOR UPDATES",
                description = "Query GitHub Releases (${settings.updateConfig.channel.wireValue}) on startup",
                checked = settings.updateConfig.autoCheck,
                onCheckedChange = { enabled ->
                    onUpdateSettings(
                        settings.copy(
                            updateConfig = settings.updateConfig.copy(autoCheck = enabled)
                        )
                    )
                }
            )

            val prog = downloadProgress
            if (prog != null) {
                LinearProgressIndicator(
                    progress = { prog },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                    color = accentColor,
                    trackColor = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20
                )
            }

            updateStatusText?.let { status ->
                Text(
                    text = status,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70
                )
            }

            availableArtifact?.let { pending ->
                val shaName = pending.sha256Asset?.name
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isDark) SedniumColors.DarkBackground else OrangeAlpha.a05)
                        .border(
                            1.dp,
                            if (isDark) SedniumColors.Charcoal700 else OrangeAlpha.a20,
                            RoundedCornerShape(8.dp)
                        )
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = if (shaName != null) "SHA-256 asset: $shaName" else "Missing .sha256 verification asset",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = if (shaName != null) SedniumColors.Green500 else SedniumColors.Red500
                    )
                    if (pending.release.body.isNotBlank()) {
                        Text(
                            text = pending.release.body.trim(),
                            style = MaterialTheme.typography.bodySmall,
                            color = if (isDark) SedniumColors.Gray200 else SedniumColors.Charcoal900,
                            maxLines = 6,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    enabled = !isChecking && !isInstalling,
                    onClick = {
                        isChecking = true
                        updateStatusText = "Checking ${settings.updateConfig.repoSlug} (${settings.updateConfig.channel.wireValue})..."
                        scope.launch {
                            when (val outcome = AndroidAppUpdater.checkForUpdate(settings.updateConfig, BuildConfig.VERSION_NAME)) {
                                is UpdateCheckOutcome.Available -> {
                                    availableArtifact = outcome.artifact
                                    updateStatusText = "Update available: ${outcome.artifact.release.tagName} (${outcome.artifact.apkAsset.name})"
                                }
                                is UpdateCheckOutcome.UpToDate -> {
                                    availableArtifact = null
                                    val latest = outcome.latestTag?.let { " (latest: $it)" }.orEmpty()
                                    updateStatusText = "Up to date on v${outcome.currentVersion}$latest"
                                }
                                is UpdateCheckOutcome.Error -> {
                                    availableArtifact = null
                                    updateStatusText = "Update check failed: ${outcome.message}"
                                }
                            }
                            isChecking = false
                        }
                    },
                    shape = RoundedCornerShape(SedniumRadii.sm),
                    colors = ButtonDefaults.buttonColors(containerColor = accentColor, contentColor = SedniumColors.Milk),
                    modifier = Modifier.weight(1f)
                ) {
                    if (isChecking) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = SedniumColors.Milk)
                        Spacer(modifier = Modifier.width(6.dp))
                    }
                    Text("Check Updates", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                }

                val pendingArtifact = availableArtifact
                if (pendingArtifact != null) {
                    OutlinedButton(
                        enabled = !isInstalling,
                        onClick = {
                            isInstalling = true
                            downloadProgress = 0f
                            updateStatusText = "Downloading & verifying ${pendingArtifact.apkAsset.name}..."
                            scope.launch {
                                val res = AndroidAppUpdater.downloadVerifyAndInstall(
                                    context = context,
                                    artifact = pendingArtifact,
                                    config = settings.updateConfig,
                                    onProgress = { downloadProgress = it }
                                )
                                isInstalling = false
                                downloadProgress = null
                                res.onSuccess { sessionId ->
                                    updateStatusText = "Verified & staged update in PackageInstaller (session #$sessionId)."
                                }.onFailure { err ->
                                    updateStatusText = "Verification/install failed: ${err.message}"
                                    Toast.makeText(context, err.message ?: "Update failed", Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        shape = RoundedCornerShape(SedniumRadii.sm),
                        border = BorderStroke(1.dp, accentColor),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            "Install ${pendingArtifact.release.tagName}",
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
    }

    SettingsSectionLabel("RUNTIME PLUGIN MANAGER (W^X COMPLIANT)")
    Card(
        colors = CardDefaults.cardColors(containerColor = cardBg),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp)
            .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20, RoundedCornerShape(14.dp))
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "Signed Plugin APKs & Termux Bridge",
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Bold,
                        color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
                    )
                    Text(
                        "Termux bridge: ${if (termuxBridgeReady) "Ready (com.termux)" else "Unavailable"}",
                        style = MaterialTheme.typography.labelSmall,
                        color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
                    )
                }
                OutlinedButton(
                    onClick = { refreshRuntimes() },
                    shape = RoundedCornerShape(SedniumRadii.sm),
                    border = BorderStroke(1.dp, accentColor)
                ) {
                    Text("Refresh", style = MaterialTheme.typography.labelSmall, color = accentColor, fontWeight = FontWeight.Bold)
                }
            }

            runtimeStatuses.forEach { status ->
                val badgeText = when (status.source) {
                    RuntimeAvailabilitySource.SIGNED_PLUGIN_APK -> "Signed APK"
                    RuntimeAvailabilitySource.BUNDLED_AAR -> "Bundled"
                    RuntimeAvailabilitySource.TERMUX_BRIDGE -> "Termux"
                    RuntimeAvailabilitySource.MISSING -> "Missing"
                }
                val badgeColor = when (status.source) {
                    RuntimeAvailabilitySource.SIGNED_PLUGIN_APK,
                    RuntimeAvailabilitySource.BUNDLED_AAR -> SedniumColors.Green500
                    RuntimeAvailabilitySource.TERMUX_BRIDGE -> accentColor
                    RuntimeAvailabilitySource.MISSING -> SedniumColors.Red500
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isDark) Color(0xFF242424) else OrangeAlpha.a05)
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                        Text(
                            status.engine.name,
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Bold,
                            color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
                        )
                        Text(
                            status.packageName ?: AndroidRuntimeManager.PLUGIN_PACKAGE_BY_ENGINE[status.engine].orEmpty(),
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(badgeColor.copy(alpha = 0.16f))
                                .padding(horizontal = 7.dp, vertical = 3.dp)
                        ) {
                            Text(
                                badgeText,
                                style = MaterialTheme.typography.labelSmall,
                                color = badgeColor,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        if (!status.installed) {
                            OutlinedButton(
                                enabled = installingEngine == null,
                                onClick = {
                                    installingEngine = status.engine
                                    scope.launch {
                                        val res = AndroidRuntimeManager.installRuntimePlugin(
                                            context = context,
                                            engine = status.engine,
                                            config = settings.updateConfig
                                        )
                                        installingEngine = null
                                        res.onSuccess { sid ->
                                            Toast.makeText(context, "Staged ${status.engine.name} plugin (session #$sid)", Toast.LENGTH_SHORT).show()
                                            refreshRuntimes()
                                        }.onFailure { err ->
                                            Toast.makeText(context, err.message ?: "Plugin install failed", Toast.LENGTH_LONG).show()
                                        }
                                    }
                                },
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, accentColor),
                                modifier = Modifier.height(30.dp)
                            ) {
                                Text("Install", style = MaterialTheme.typography.labelSmall, color = accentColor)
                            }
                        }
                    }
                }
            }
        }
    }
}
