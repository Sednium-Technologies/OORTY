package oorty.sednium.app.ui.components

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material.icons.filled.OpenInBrowser
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.OrangeAlpha
import oorty.sednium.app.ui.theme.SedRedAlpha
import oorty.sednium.app.ui.theme.SedniumColors
import oorty.sednium.app.ui.theme.SedniumRadii
import oorty.sednium.app.util.HardwareChecker
import oorty.sednium.app.util.ModelSuitability
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL

data class HuggingFaceModelItem(
    val id: String,
    val author: String,
    val name: String,
    val downloads: Int = 0,
    val likes: Int = 0,
    val defaultQuant: String = "Q4_K_M",
    val estimatedSize: String = "2.1 GB",
    val format: oorty.sednium.app.api.HfModelFormat = oorty.sednium.app.api.HfModelFormat.GGUF
)

enum class HfModelFilter(val label: String) {
    ALL("All Models"),
    GGUF("GGUF (llama.cpp)"),
    LITERT("LiteRT (Google AI Edge)")
}

private val CURATED_MODELS = listOf(
    HuggingFaceModelItem("google/gemma-2-2b-it-litertlm", "Google", "Gemma 2 2B Instruct (LiteRT-LM)", 210000, 1850, "INT4", "1.4 GB", oorty.sednium.app.api.HfModelFormat.LITERT),
    HuggingFaceModelItem("google/gemma-2-2b-it-cpu-int4", "Google", "Gemma 2 2B (MediaPipe Task)", 180000, 1200, "INT4", "1.5 GB", oorty.sednium.app.api.HfModelFormat.TASK),
    HuggingFaceModelItem("LiquidAI/LFM3-1.7B-GGUF", "LiquidAI", "LFM3 1.7B", 180000, 1400, "Q4_K_M", "1.1 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("LiquidAI/LFM3-Omni-2B-GGUF", "LiquidAI", "LFM3 Omni 2B", 150000, 1250, "Q4_K_M", "1.5 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("LiquidAI/LFM2.5-1.2B-Instruct-GGUF", "LiquidAI", "LFM2.5 1.2B Instruct", 220000, 1600, "Q4_K_M", "750 MB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("unsloth/gemma-4-E2B-it-GGUF", "Google / unsloth", "Gemma 4 E2B Instruct", 320000, 2100, "Q4_0", "3.1 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("mradermacher/MiniCPM4-0.5B-GGUF", "OpenBMB / mradermacher", "MiniCPM4 0.5B", 140000, 950, "Q4_K_M", "400 MB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("openbmb/MiniCPM-V-4.7-1B-gguf", "OpenBMB", "MiniCPM-V 4.7 1B", 160000, 1100, "Q4_K_M", "850 MB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("openbmb/MiniCPM4.1-8B-GGUF", "OpenBMB", "MiniCPM4.1 8B", 290000, 1900, "Q4_K_M", "4.9 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("meta-llama/Llama-3.2-1B-Instruct-GGUF", "meta-llama", "Llama 3.2 1B Instruct", 510000, 2400, "Q4_K_M", "750 MB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("meta-llama/Llama-3.2-3B-Instruct-GGUF", "meta-llama", "Llama 3.2 3B Instruct", 620000, 3100, "Q4_K_M", "2.0 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF", "DeepSeek / bartowski", "DeepSeek R1 Distill Qwen 1.5B", 420000, 2900, "Q4_K_M", "1.1 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("microsoft/Phi-3.5-mini-instruct-gguf", "microsoft", "Phi-3.5 Mini 3.8B", 180000, 940, "Q4_K_M", "2.2 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("meta-llama/Llama-3.1-8B-Instruct-GGUF", "meta-llama", "Llama 3.1 8B Instruct", 1200000, 6500, "Q4_K_M", "4.9 GB", oorty.sednium.app.api.HfModelFormat.GGUF),
    HuggingFaceModelItem("bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF", "DeepSeek / bartowski", "DeepSeek R1 Distill Qwen 7B", 780000, 5200, "Q4_K_M", "4.8 GB", oorty.sednium.app.api.HfModelFormat.GGUF)
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HuggingFaceHubDialog(
    currentModel: String,
    onSelectModel: (repoId: String, fileName: String, filePath: String, uri: Uri) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val dialogBg = if (isDark) Color(0xFF1E1E1E) else SedniumColors.Milk
    val cardBg = if (isDark) Color(0xFF262626) else Color(0xFFFAF7F0)
    val textColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
    val totalRamMb = remember { HardwareChecker.getTotalRamMb(context) }
    val availRamMb = remember { HardwareChecker.getAvailableRamMb(context) }

    var searchQuery by remember { mutableStateOf("") }
    var onlyShowPlayable by remember { mutableStateOf(true) }
    var selectedFormatFilter by remember { mutableStateOf(HfModelFilter.ALL) }
    var isSearchingOnline by remember { mutableStateOf(false) }
    var modelList by remember { mutableStateOf(CURATED_MODELS) }
    val scope = rememberCoroutineScope()

    var downloadingItemId by remember { mutableStateOf<String?>(null) }
    var downloadProgressFraction by remember { mutableStateOf(0f) }
    var downloadSpeedInfo by remember { mutableStateOf("") }
    var downloadedFilesMap by remember { mutableStateOf(mapOf<String, java.io.File>()) }

    val internalModelsDir = remember { java.io.File(context.filesDir, "models").apply { mkdirs() } }

    fun refreshDownloadedFiles() {
        val map = mutableMapOf<String, java.io.File>()
        internalModelsDir.listFiles()?.forEach { file ->
            map[file.name.lowercase()] = file
        }
        downloadedFilesMap = map
    }

    fun searchHfOnline(query: String, filter: HfModelFilter = selectedFormatFilter) {
        scope.launch {
            isSearchingOnline = true
            try {
                val formatParam = when (filter) {
                    HfModelFilter.GGUF -> oorty.sednium.app.api.HfModelFormat.GGUF
                    HfModelFilter.LITERT -> oorty.sednium.app.api.HfModelFormat.LITERT
                    HfModelFilter.ALL -> null
                }
                val summaries = oorty.sednium.app.api.HuggingFaceApi.searchGgufModels(query, formatFilter = formatParam)
                if (summaries.isNotEmpty()) {
                    modelList = summaries.map { s ->
                        val isTask = s.id.contains("task", ignoreCase = true)
                        val isLite = isTask || s.id.contains("litert", ignoreCase = true) || s.id.contains("mediapipe", ignoreCase = true)
                        val resolvedFormat = when {
                            isTask -> oorty.sednium.app.api.HfModelFormat.TASK
                            isLite -> oorty.sednium.app.api.HfModelFormat.LITERT
                            else -> oorty.sednium.app.api.HfModelFormat.GGUF
                        }
                        HuggingFaceModelItem(
                            id = s.id,
                            author = s.author,
                            name = s.name,
                            downloads = s.downloads,
                            likes = s.likes,
                            defaultQuant = if (isLite) "INT4/INT8" else "Q4_K_M",
                            estimatedSize = "Direct Download",
                            format = resolvedFormat
                        )
                    }
                } else {
                    modelList = CURATED_MODELS.filter {
                        query.isBlank() || it.id.contains(query, ignoreCase = true) || it.name.contains(query, ignoreCase = true)
                    }
                }
            } catch (e: Exception) {
                modelList = CURATED_MODELS.filter {
                    query.isBlank() || it.id.contains(query, ignoreCase = true) || it.name.contains(query, ignoreCase = true)
                }
            } finally {
                isSearchingOnline = false
            }
        }
    }

    LaunchedEffect(Unit) {
        refreshDownloadedFiles()
        searchHfOnline("")
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.96f)
                .fillMaxHeight(0.88f)
                .clip(RoundedCornerShape(SedniumRadii.lg))
                .border(1.dp, if (isDark) SedniumColors.Gray700 else OrangeAlpha.a30, RoundedCornerShape(SedniumRadii.lg)),
            color = dialogBg
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                // Top header
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(
                            "HUGGING FACE MODEL HUB",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = accentColor
                        )
                        Text(
                            "Device RAM: ${totalRamMb / 1024} GB Total · ${availRamMb / 1024} GB Free",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
                        )
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(oorty.sednium.app.ui.theme.OortyIcons.Close, contentDescription = "Close", tint = accentColor)
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Search field
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = {
                        searchQuery = it
                        searchHfOnline(it)
                    },
                    placeholder = { Text("Search GGUF models (e.g. LFM3, Gemma 4, MiniCPM)...", color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a40, style = MaterialTheme.typography.bodySmall) },
                    leadingIcon = {
                        if (isSearchingOnline) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), color = accentColor, strokeWidth = 2.dp)
                        } else {
                            Icon(oorty.sednium.app.ui.theme.OortyIcons.Search, contentDescription = "Search", tint = accentColor)
                        }
                    },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { searchQuery = ""; modelList = CURATED_MODELS }) {
                                Icon(oorty.sednium.app.ui.theme.OortyIcons.Close, contentDescription = "Clear", tint = accentColor)
                            }
                        }
                    },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = accentColor,
                        unfocusedBorderColor = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a30,
                        focusedTextColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                        unfocusedTextColor = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(modifier = Modifier.height(8.dp))

                // Format filter chips (All, GGUF, LiteRT)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    HfModelFilter.values().forEach { filter ->
                        val isSelected = selectedFormatFilter == filter
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (isSelected) accentColor else (if (isDark) Color(0xFF262626) else OrangeAlpha.a10))
                                .clickable {
                                    selectedFormatFilter = filter
                                    searchHfOnline(searchQuery, filter)
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(
                                filter.label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                                color = if (isSelected) SedniumColors.Milk else (if (isDark) SedniumColors.Gray300 else SedniumColors.Orange)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(8.dp))

                // Filter toggle: Only show models able to run
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isDark) Color(0xFF262626) else OrangeAlpha.a05)
                        .clickable { onlyShowPlayable = !onlyShowPlayable }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(
                        checked = onlyShowPlayable,
                        onCheckedChange = { onlyShowPlayable = it },
                        colors = CheckboxDefaults.colors(
                            checkedColor = accentColor,
                            checkmarkColor = SedniumColors.Milk
                        )
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        "Only show models able to run on this device",
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Medium,
                        color = if (isDark) SedniumColors.Gray200 else SedniumColors.Orange
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Models List
                val displayedList = remember(modelList, onlyShowPlayable, selectedFormatFilter, context) {
                    modelList.filter { item ->
                        val matchesPlayable = !onlyShowPlayable || HardwareChecker.getSuitability(item.id, context) != ModelSuitability.NOT_ABLE_TO_RUN
                        val matchesFormat = when (selectedFormatFilter) {
                            HfModelFilter.ALL -> true
                            HfModelFilter.GGUF -> item.format == oorty.sednium.app.api.HfModelFormat.GGUF
                            HfModelFilter.LITERT -> item.format == oorty.sednium.app.api.HfModelFormat.LITERT
                        }
                        matchesPlayable && matchesFormat
                    }
                }

                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (displayedList.isEmpty()) {
                        item {
                            Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                                Text(
                                    "No models match your filter. Uncheck 'Only show models able to run' to view all.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a70
                                )
                            }
                        }
                    } else {
                        items(displayedList, key = { it.id }) { item ->
                            val suitability = HardwareChecker.getSuitability(item.id, context)
                            val isSelected = currentModel.contains(item.id.substringAfterLast("/"), ignoreCase = true)

                            Card(
                                colors = CardDefaults.cardColors(containerColor = cardBg),
                                shape = RoundedCornerShape(SedniumRadii.md),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .border(
                                        1.dp,
                                        if (isSelected) accentColor else (if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20),
                                        RoundedCornerShape(SedniumRadii.md)
                                    )
                            ) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                item.name,
                                                style = MaterialTheme.typography.titleMedium,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Orange,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                item.id,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = if (isDark) SedniumColors.Gray400 else OrangeAlpha.a60,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }

                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            // Format Engine Badge
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(if (item.format == oorty.sednium.app.api.HfModelFormat.LITERT) Color(0x2610B981) else Color(0x26F59E0B))
                                                    .padding(horizontal = 6.dp, vertical = 3.dp)
                                            ) {
                                                Text(
                                                    if (item.format == oorty.sednium.app.api.HfModelFormat.LITERT) "LiteRT" else "GGUF",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = if (item.format == oorty.sednium.app.api.HfModelFormat.LITERT) Color(0xFF10B981) else Color(0xFFF59E0B),
                                                    fontWeight = FontWeight.Bold
                                                )
                                            }

                                            // Suitability Tag Badge
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(suitability.badgeColor)
                                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                                            ) {
                                                Text(
                                                    suitability.label,
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = suitability.textColor,
                                                    fontWeight = FontWeight.Bold
                                                )
                                            }
                                        }
                                    }

                                    Spacer(modifier = Modifier.height(6.dp))

                                    Text(
                                        suitability.description,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (isDark) SedniumColors.Gray300 else OrangeAlpha.a70,
                                        fontSize = MaterialTheme.typography.labelSmall.fontSize
                                    )
                                     val shortName = item.id.substringAfterLast("/").lowercase()
                                     val localFile = downloadedFilesMap.values.firstOrNull { 
                                         it.name.lowercase().contains(shortName) || shortName.contains(it.name.substringBefore("-").lowercase())
                                     }
                                     val isDownloaded = localFile != null
                                     val isThisDownloading = downloadingItemId == item.id

                                     if (isThisDownloading) {
                                         Column(
                                             modifier = Modifier
                                                 .fillMaxWidth()
                                                 .padding(vertical = 4.dp)
                                         ) {
                                             Row(
                                                 modifier = Modifier.fillMaxWidth(),
                                                 horizontalArrangement = Arrangement.SpaceBetween,
                                                 verticalAlignment = Alignment.CenterVertically
                                             ) {
                                                 Text(
                                                     "Downloading to internal storage...",
                                                     style = MaterialTheme.typography.labelSmall,
                                                     color = accentColor
                                                 )
                                                 Text(
                                                     downloadSpeedInfo,
                                                     style = MaterialTheme.typography.labelSmall,
                                                     fontWeight = FontWeight.Bold,
                                                     color = accentColor
                                                 )
                                             }
                                             Spacer(modifier = Modifier.height(6.dp))
                                             androidx.compose.material3.LinearProgressIndicator(
                                                 progress = { downloadProgressFraction },
                                                 modifier = Modifier
                                                     .fillMaxWidth()
                                                     .height(6.dp)
                                                     .clip(RoundedCornerShape(3.dp)),
                                                 color = accentColor,
                                                 trackColor = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a20
                                             )
                                         }
                                     } else {
                                         // Action Buttons Row: Select Model, Copy Repo, Open in Browser
                                         Row(
                                             modifier = Modifier.fillMaxWidth(),
                                             horizontalArrangement = Arrangement.spacedBy(8.dp),
                                             verticalAlignment = Alignment.CenterVertically
                                         ) {
                                             if (isDownloaded && localFile != null) {
                                                 Button(
                                                     onClick = {
                                                         onSelectModel(item.id, localFile.name, localFile.absolutePath, Uri.fromFile(localFile))
                                                         Toast.makeText(context, "Activated ${localFile.name} for Local AI", Toast.LENGTH_SHORT).show()
                                                         onDismiss()
                                                     },
                                                     shape = RoundedCornerShape(SedniumRadii.sm),
                                                     colors = ButtonDefaults.buttonColors(
                                                         containerColor = if (isSelected) SedniumColors.Green500 else accentColor,
                                                         contentColor = SedniumColors.Milk
                                                     ),
                                                     modifier = Modifier.weight(1f).height(36.dp)
                                                 ) {
                                                     Icon(oorty.sednium.app.ui.theme.OortyIcons.Check, contentDescription = null, modifier = Modifier.size(14.dp))
                                                     Spacer(modifier = Modifier.width(4.dp))
                                                     Text(if (isSelected) "Active in RAM" else "Select Installed Model", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                                                 }
                                             } else {
                                                 Button(
                                                     onClick = {
                                                         downloadingItemId = item.id
                                                         downloadProgressFraction = 0.05f
                                                         downloadSpeedInfo = "Locating files..."
                                                         scope.launch {
                                                             try {
                                                                 val bestFile = oorty.sednium.app.api.HuggingFaceApi.findBestModelFile(item.id)
                                                                 val fileName = bestFile?.path?.substringAfterLast("/") ?: "${item.id.substringAfterLast("/")}-Q4_K_M.gguf"
                                                                 val dlResult = oorty.sednium.app.api.HuggingFaceApi.downloadModelFile(context, item.id, fileName) { bytesRead, totalBytes, frac, speed ->
                                                                     downloadProgressFraction = frac
                                                                     val mbRead = bytesRead / (1024 * 1024)
                                                                     val mbTotal = if (totalBytes > 0) "${totalBytes / (1024 * 1024)} MB" else "..."
                                                                     val pct = (frac * 100).toInt()
                                                                     downloadSpeedInfo = "$pct% ($mbRead MB / $mbTotal) · ${String.format("%.1f", speed)} MB/s"
                                                                 }
                                                                 if (dlResult.isSuccess) {
                                                                     val file = dlResult.getOrThrow()
                                                                     refreshDownloadedFiles()
                                                                     downloadingItemId = null
                                                                     onSelectModel(item.id, file.name, file.absolutePath, Uri.fromFile(file))
                                                                     Toast.makeText(context, "${file.name} saved in internal storage & ready!", Toast.LENGTH_LONG).show()
                                                                     onDismiss()
                                                                 } else {
                                                                     downloadingItemId = null
                                                                     val err = dlResult.exceptionOrNull()?.message ?: "Download failed"
                                                                     Toast.makeText(context, "Download failed: $err", Toast.LENGTH_LONG).show()
                                                                 }
                                                             } catch (e: Exception) {
                                                                 downloadingItemId = null
                                                                 Toast.makeText(context, "Error: ${e.message}", Toast.LENGTH_LONG).show()
                                                             }
                                                         }
                                                     },
                                                     shape = RoundedCornerShape(SedniumRadii.sm),
                                                     colors = ButtonDefaults.buttonColors(
                                                         containerColor = accentColor,
                                                         contentColor = SedniumColors.Milk
                                                     ),
                                                     modifier = Modifier.weight(1f).height(36.dp)
                                                 ) {
                                                     Icon(oorty.sednium.app.ui.theme.OortyIcons.Download, contentDescription = null, modifier = Modifier.size(14.dp))
                                                     Spacer(modifier = Modifier.width(4.dp))
                                                     Text("Download (${item.estimatedSize})", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                                                 }
                                             }

                                        IconButton(
                                            onClick = {
                                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                                val clip = ClipData.newPlainText("HF Repo", item.id)
                                                clipboard.setPrimaryClip(clip)
                                                Toast.makeText(context, "Repo ID copied!", Toast.LENGTH_SHORT).show()
                                            },
                                            modifier = Modifier
                                                .size(36.dp)
                                                .clip(RoundedCornerShape(SedniumRadii.sm))
                                                .background(if (isDark) Color(0xFF333333) else OrangeAlpha.a10)
                                        ) {
                                            Icon(oorty.sednium.app.ui.theme.OortyIcons.Copy, contentDescription = "Copy Repo", tint = accentColor, modifier = Modifier.size(16.dp))
                                        }

                                        IconButton(
                                            onClick = {
                                                val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://huggingface.co/${item.id}"))
                                                context.startActivity(intent)
                                            },
                                            modifier = Modifier
                                                .size(36.dp)
                                                .clip(RoundedCornerShape(SedniumRadii.sm))
                                                .background(if (isDark) Color(0xFF333333) else OrangeAlpha.a10)
                                        ) {
                                            Icon(oorty.sednium.app.ui.theme.OortyIcons.ExternalLink, contentDescription = "Open in HF", tint = accentColor, modifier = Modifier.size(16.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
}
