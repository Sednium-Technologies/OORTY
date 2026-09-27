package oorty.sednium.app.ui.components

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ChatSession
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.OrangeAlpha
import oorty.sednium.app.ui.theme.SedniumColors

/**
 * Per-session generation config. Unlike the global Settings screen, every
 * value here is nullable on the underlying ChatSession — null means "follow
 * whatever the global AppSettings default currently is." Hitting the reset
 * (↺) icon on a row clears that one override back to null/inherited; nothing
 * here ever touches AppSettings itself.
 */
@Composable
fun SessionConfigDialog(
    session: ChatSession,
    globalSettings: AppSettings,
    onDismiss: () -> Unit,
    onSave: (ChatSession) -> Unit
) {
    val isDark = LocalSedniumIsDark.current
    val dialogBg = if (isDark) Color(0xFF1E1E1E) else SedniumColors.Milk
    val titleColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val subtextColor = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60
    val borderColor = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a30
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange

    var temperature by remember(session.id) { mutableStateOf(session.temperatureOverride ?: globalSettings.temperature) }
    var topP by remember(session.id) { mutableStateOf(session.topPOverride ?: globalSettings.topP) }
    var topK by remember(session.id) { mutableStateOf((session.topKOverride ?: globalSettings.topK).toFloat()) }
    var maxTokens by remember(session.id) { mutableStateOf((session.maxTokensOverride ?: globalSettings.maxTokens).toFloat()) }
    var systemInstruction by remember(session.id) { mutableStateOf(session.systemInstructionOverride ?: "") }
    var useCustomSystemInstruction by remember(session.id) { mutableStateOf(session.systemInstructionOverride != null) }

    // Which fields are currently overridden vs. just previewing the global
    // default — only overridden ones get written back as non-null.
    var temperatureOverridden by remember(session.id) { mutableStateOf(session.temperatureOverride != null) }
    var topPOverridden by remember(session.id) { mutableStateOf(session.topPOverride != null) }
    var topKOverridden by remember(session.id) { mutableStateOf(session.topKOverride != null) }
    var maxTokensOverridden by remember(session.id) { mutableStateOf(session.maxTokensOverride != null) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .padding(16.dp)
                .heightIn(max = 580.dp)
                .border(1.dp, borderColor, RoundedCornerShape(16.dp)),
            shape = RoundedCornerShape(16.dp),
            color = dialogBg
        ) {
            Column(modifier = Modifier.padding(20.dp)) {
                Text(
                    "Session settings",
                    color = titleColor,
                    fontWeight = FontWeight.Bold,
                    style = MaterialTheme.typography.titleMedium
                )
                Text(
                    "These only apply to \"${session.title}\" — your global defaults in Settings are untouched.",
                    color = subtextColor,
                    style = MaterialTheme.typography.labelSmall,
                    modifier = Modifier.padding(top = 4.dp, bottom = 12.dp)
                )

                Column(modifier = Modifier.verticalScroll(rememberScrollState()).weight(1f, fill = false)) {
                    SettingsSliderRow(
                        label = "Temperature" + if (!temperatureOverridden) " (global)" else "",
                        value = temperature,
                        onValueChange = { temperature = it; temperatureOverridden = true },
                        valueRange = 0f..2f,
                        steps = 19,
                        onReset = if (temperatureOverridden) {
                            { temperature = globalSettings.temperature; temperatureOverridden = false }
                        } else null
                    )
                    SettingsSliderRow(
                        label = "Top P" + if (!topPOverridden) " (global)" else "",
                        value = topP,
                        onValueChange = { topP = it; topPOverridden = true },
                        valueRange = 0f..1f,
                        steps = 19,
                        onReset = if (topPOverridden) {
                            { topP = globalSettings.topP; topPOverridden = false }
                        } else null
                    )
                    SettingsSliderRow(
                        label = "Top K" + if (!topKOverridden) " (global)" else "",
                        value = topK,
                        onValueChange = { topK = it; topKOverridden = true },
                        valueRange = 1f..100f,
                        steps = 98,
                        displayFormat = { it.toInt().toString() },
                        onReset = if (topKOverridden) {
                            { topK = globalSettings.topK.toFloat(); topKOverridden = false }
                        } else null
                    )
                    SettingsSliderRow(
                        label = "Max Output Tokens" + if (!maxTokensOverridden) " (global)" else "",
                        value = maxTokens,
                        onValueChange = { maxTokens = it; maxTokensOverridden = true },
                        valueRange = 256f..8192f,
                        steps = 30,
                        displayFormat = { it.toInt().toString() },
                        onReset = if (maxTokensOverridden) {
                            { maxTokens = globalSettings.maxTokens.toFloat(); maxTokensOverridden = false }
                        } else null
                    )

                    SettingsSwitchRow(
                        label = "Custom system prompt",
                        description = "Override the global system instruction for this chat only",
                        checked = useCustomSystemInstruction,
                        onCheckedChange = { useCustomSystemInstruction = it }
                    )
                    if (useCustomSystemInstruction) {
                        SettingsTextField(
                            label = "System instruction",
                            value = systemInstruction,
                            onValueChange = { systemInstruction = it },
                            placeholder = "Leave blank to use the global default text",
                            singleLine = false
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
                    horizontalArrangement = Arrangement.End
                ) {
                    TextButton(onClick = onDismiss) {
                        Text("Cancel", color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70)
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    TextButton(onClick = {
                        onSave(
                            session.copy(
                                temperatureOverride = if (temperatureOverridden) temperature else null,
                                topPOverride = if (topPOverridden) topP else null,
                                topKOverride = if (topKOverridden) topK.toInt() else null,
                                maxTokensOverride = if (maxTokensOverridden) maxTokens.toInt() else null,
                                systemInstructionOverride = if (useCustomSystemInstruction) systemInstruction else null
                            )
                        )
                    }) {
                        Text("Save", color = accentColor, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
