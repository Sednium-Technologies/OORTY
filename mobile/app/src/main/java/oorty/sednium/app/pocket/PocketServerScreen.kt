package oorty.sednium.app.pocket

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import oorty.sednium.app.ui.theme.LocalSedniumIsDark
import oorty.sednium.app.ui.theme.OortyIcons
import oorty.sednium.app.ui.theme.OrangeAlpha
import oorty.sednium.app.ui.theme.SedniumColors
import oorty.sednium.app.ui.theme.SedniumRadii
import java.util.Locale

@Composable
fun PocketServerScreen(
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val manager = remember { PocketServerManager.getInstance(context) }
    val uiState by manager.uiState.collectAsState()
    val isDark = LocalSedniumIsDark.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange

    var showOledSaver by remember { mutableStateOf(false) }

    if (showOledSaver) {
        val selectedModel = manager.getSelectedModel()
        OledBatterySaverOverlay(
            modelName = selectedModel.name,
            port = uiState.port,
            onDismiss = { showOledSaver = false }
        )
        return
    }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = if (isDark) SedniumColors.DarkBackground else SedniumColors.Milk
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            // --- Top Header ---
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) {
                        Icon(
                            OortyIcons.ArrowLeft,
                            contentDescription = "Back",
                            tint = accentColor
                        )
                    }
                    Spacer(modifier = Modifier.width(6.dp))
                    Column {
                        Text(
                            text = "Pocket Server",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
                        )
                        Text(
                            text = "On-Device Neural Daemon & OpenAI API",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                        )
                    }
                }

                // Server Status Badge
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(SedniumRadii.pill))
                        .background(
                            if (uiState.isServerRunning) Color(0xFF166534) else if (isDark) SedniumColors.Charcoal800 else Color(0xFFE2E8F0)
                        )
                        .padding(horizontal = 12.dp, vertical = 6.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(if (uiState.isServerRunning) Color(0xFF4ADE80) else Color(0xFF94A3B8))
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (uiState.isServerRunning) "PORT ${uiState.port} LIVE" else "OFFLINE",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (uiState.isServerRunning) Color(0xFFDCFCE7) else Color(0xFF64748B)
                        )
                    }
                }
            }

            // --- Scrollable Content ---
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                // --- Master Server Switch Card ---
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
                    ),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
                ) {
                    Column(modifier = Modifier.padding(18.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "Local REST & OpenAI Server",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
                                )
                                Text(
                                    text = "Serves chat completions, embeddings, and routing on port ${uiState.port}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                                )
                            }
                            Switch(
                                checked = uiState.isServerRunning,
                                onCheckedChange = { start ->
                                    if (start) manager.startServer() else manager.stopServer()
                                },
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = SedniumColors.White,
                                    checkedTrackColor = accentColor
                                )
                            )
                        }

                        AnimatedVisibility(visible = uiState.isServerRunning) {
                            Column(modifier = Modifier.padding(top = 16.dp)) {
                                val urlStr = "http://${uiState.localIpAddress}:${uiState.port}"
                                Text(
                                    text = "LAN Base URL (Wi-Fi):",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (isDark) SedniumColors.Charcoal900 else Color(0xFFF1F5F9))
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = urlStr,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 13.sp,
                                        color = accentColor,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    IconButton(
                                        onClick = {
                                            clipboardManager.setText(AnnotatedString(urlStr))
                                            Toast.makeText(context, "Copied endpoint", Toast.LENGTH_SHORT).show()
                                        },
                                        modifier = Modifier.size(24.dp)
                                    ) {
                                        Icon(
                                            OortyIcons.Copy,
                                            contentDescription = "Copy",
                                            tint = accentColor,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }

                                Spacer(modifier = Modifier.height(10.dp))

                                Text(
                                    text = "USB Port Forwarding (Zero Latency ADB):",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                val adbCmd = "adb forward tcp:8000 tcp:8000"
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (isDark) SedniumColors.Charcoal900 else Color(0xFFF1F5F9))
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = adbCmd,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp,
                                        color = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)
                                    )
                                    IconButton(
                                        onClick = {
                                            clipboardManager.setText(AnnotatedString(adbCmd))
                                            Toast.makeText(context, "Copied ADB command", Toast.LENGTH_SHORT).show()
                                        },
                                        modifier = Modifier.size(24.dp)
                                    ) {
                                        Icon(
                                            OortyIcons.Copy,
                                            contentDescription = "Copy ADB Command",
                                            tint = accentColor,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // --- Live Telemetry Metrics Card ---
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
                    ),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
                ) {
                    Column(modifier = Modifier.padding(18.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                OortyIcons.Gauge,
                                contentDescription = null,
                                tint = accentColor,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Live Telemetry & Savings",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
                            )
                        }

                        Spacer(modifier = Modifier.height(14.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            MetricBox(
                                label = "Requests",
                                value = uiState.telemetry.totalRequests.toString(),
                                modifier = Modifier.weight(1f),
                                isDark = isDark
                            )
                            MetricBox(
                                label = "Avg Latency",
                                value = String.format(Locale.US, "%.1f ms", uiState.telemetry.averageLatencyMs),
                                modifier = Modifier.weight(1f),
                                isDark = isDark
                            )
                            MetricBox(
                                label = "Tokens Saved",
                                value = uiState.telemetry.tokensSavedEstimate.toString(),
                                modifier = Modifier.weight(1f),
                                isDark = isDark
                            )
                        }
                    }
                }

                // --- Hardware Acceleration Selector Card ---
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
                    ),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
                ) {
                    Column(modifier = Modifier.padding(18.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                OortyIcons.Cpu,
                                contentDescription = null,
                                tint = accentColor,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Hardware Acceleration",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
                            )
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            val currentAcc = uiState.hardwareAcceleration

                            listOf("NNAPI (NPU)", "GPU (Vulkan / OpenCL)", "CPU (Multi-thread)").forEach { provider ->
                                val isSelected = currentAcc == provider
                                Button(
                                    onClick = { manager.setHardwareAcceleration(provider) },
                                    modifier = Modifier.weight(1f),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = if (isSelected) accentColor else if (isDark) SedniumColors.Charcoal700 else Color(0xFFE2E8F0),
                                        contentColor = if (isSelected) SedniumColors.White else if (isDark) SedniumColors.Gray200 else SedniumColors.Charcoal800
                                    ),
                                    shape = RoundedCornerShape(10.dp)
                                ) {
                                    Text(
                                        provider.substringBefore(" "),
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = when {
                                uiState.hardwareAcceleration.startsWith("NNAPI") ->
                                    "NNAPI targets on-chip NPU/GPU neural compute units with FP16/INT8 zero-copy execution."
                                uiState.hardwareAcceleration.startsWith("GPU") ->
                                    "Vulkan / OpenCL compute shaders execute tensor GEMM kernels directly on Mali/Adreno GPUs."
                                else ->
                                    "XNNPACK runs multi-threaded CPU SIMD instructions pinned to big performance cores."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            fontSize = 11.sp,
                            color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                        )
                    }
                }

                // --- Endpoint Documentation Section ---
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
                    ),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
                ) {
                    Column(modifier = Modifier.padding(18.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                OortyIcons.Cpu,
                                contentDescription = null,
                                tint = accentColor,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "OpenAI-Compatible API Snippets",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
                            )
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "Connect external apps, Claude Dev, Ollama clients, or PC scripts directly to this phone:",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                        )

                        Spacer(modifier = Modifier.height(12.dp))

                        // Chat completions curl
                        val chatCurl = "curl -X POST http://${uiState.localIpAddress}:${uiState.port}/v1/chat/completions \\\n" +
                            "  -H \"Content-Type: application/json\" \\\n" +
                            "  -d '{\n" +
                            "    \"model\": \"${manager.getSelectedModel().id}\",\n" +
                            "    \"messages\": [{\"role\": \"user\", \"content\": \"Hello from PC\"}],\n" +
                            "    \"stream\": true\n" +
                            "  }'"

                        ApiSnippetCard(
                            title = "POST /v1/chat/completions",
                            code = chatCurl,
                            onCopy = {
                                clipboardManager.setText(AnnotatedString(chatCurl))
                                Toast.makeText(context, "Copied Chat Completions cURL", Toast.LENGTH_SHORT).show()
                            },
                            isDark = isDark,
                            accentColor = accentColor
                        )

                        Spacer(modifier = Modifier.height(10.dp))

                        // Embeddings curl
                        val embedCurl = "curl -X POST http://${uiState.localIpAddress}:${uiState.port}/v1/embeddings \\\n" +
                            "  -H \"Content-Type: application/json\" \\\n" +
                            "  -d '{\n" +
                            "    \"model\": \"embedding-gemma-2\",\n" +
                            "    \"input\": \"Semantic vector query\"\n" +
                            "  }'"

                        ApiSnippetCard(
                            title = "POST /v1/embeddings",
                            code = embedCurl,
                            onCopy = {
                                clipboardManager.setText(AnnotatedString(embedCurl))
                                Toast.makeText(context, "Copied Embeddings cURL", Toast.LENGTH_SHORT).show()
                            },
                            isDark = isDark,
                            accentColor = accentColor
                        )
                    }
                }

                // --- OLED Battery Saver Button ---
                OutlinedButton(
                    onClick = { showOledSaver = true },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    border = androidx.compose.foundation.BorderStroke(
                        1.dp,
                        if (isDark) SedniumColors.Charcoal700 else OrangeAlpha.a30
                    ),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = if (isDark) SedniumColors.Gray200 else SedniumColors.Charcoal900
                    )
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center
                    ) {
                        Icon(
                            OortyIcons.Moon,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = if (isDark) SedniumColors.Gray200 else SedniumColors.Charcoal900
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("OLED Battery Saver Mode", fontWeight = FontWeight.SemiBold)
                    }
                }

                // --- Model Catalog Header with Storage Refresh ---
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Model Catalog",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = if (isDark) SedniumColors.Gray200 else SedniumColors.Charcoal900
                    )
                    IconButton(
                        onClick = {
                            manager.refreshDiscoveredModels()
                            Toast.makeText(context, "Scanned storage for models", Toast.LENGTH_SHORT).show()
                        }
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Refresh,
                            contentDescription = "Scan storage for GGUF/LiteRT/Embedding models",
                            tint = accentColor
                        )
                    }
                }

                // Group models by category
                val categories = listOf(
                    "System 1 Neural Guardrails" to uiState.allModels.filter { it.engineType == PocketModelEngineType.ONNX_SYSTEM_1 },
                    "Local Language Models (GGUF / LiteRT)" to uiState.allModels.filter { it.engineType == PocketModelEngineType.GGUF_LLM || it.engineType == PocketModelEngineType.LITERT_LLM },
                    "Dense Embedding Models (EmbeddingGemma)" to uiState.allModels.filter { it.engineType == PocketModelEngineType.EMBEDDING },
                    "Discrete Diffusion Models (Nyx Image ONNX)" to uiState.allModels.filter { it.engineType == PocketModelEngineType.DIFFUSION_IMAGE }
                )

                categories.forEach { (categoryTitle, models) ->
                    if (models.isNotEmpty()) {
                        Text(
                            text = categoryTitle,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600,
                            modifier = Modifier.padding(top = 8.dp)
                        )
                        models.forEach { model ->
                            val downloadState = uiState.downloadStates[model.id] ?: DownloadState.Idle
                            val isSelected = uiState.selectedModelId == model.id

                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .border(
                                        width = if (isSelected) 1.5.dp else 0.dp,
                                        color = if (isSelected) accentColor else Color.Transparent,
                                        shape = RoundedCornerShape(14.dp)
                                    ),
                                shape = RoundedCornerShape(14.dp),
                                colors = CardDefaults.cardColors(
                                    containerColor = if (isDark) SedniumColors.Charcoal800 else SedniumColors.White
                                ),
                                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
                            ) {
                                Column(modifier = Modifier.padding(16.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = model.name,
                                                style = MaterialTheme.typography.titleSmall,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900
                                            )
                                            Text(
                                                text = "${model.backbone} • ${model.formattedSize}",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = accentColor,
                                                fontWeight = FontWeight.Medium
                                            )
                                        }

                                        if (isSelected) {
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(SedniumRadii.pill))
                                                    .background(accentColor.copy(alpha = 0.15f))
                                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                                            ) {
                                                Text(
                                                    text = "Active Host",
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = accentColor
                                                )
                                            }
                                        }
                                    }

                                    Spacer(modifier = Modifier.height(8.dp))
                                    Text(
                                        text = model.description,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                                    )

                                    Spacer(modifier = Modifier.height(14.dp))

                                    // Download / State Controls
                                    when (downloadState) {
                                        is DownloadState.Idle -> {
                                            Button(
                                                onClick = { manager.startDownload(model) },
                                                shape = RoundedCornerShape(10.dp),
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = accentColor,
                                                    contentColor = SedniumColors.White
                                                ),
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Icon(
                                                    OortyIcons.Download,
                                                    contentDescription = null,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                                Spacer(modifier = Modifier.width(6.dp))
                                                Text("Download Weights (${model.formattedSize})")
                                            }
                                        }

                                        is DownloadState.Downloading -> {
                                            Column(modifier = Modifier.fillMaxWidth()) {
                                                LinearProgressIndicator(
                                                    progress = { downloadState.progress },
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .height(6.dp)
                                                        .clip(RoundedCornerShape(3.dp)),
                                                    color = accentColor,
                                                    trackColor = if (isDark) SedniumColors.Charcoal700 else Color(0xFFE2E8F0)
                                                )
                                                Spacer(modifier = Modifier.height(6.dp))
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Text(
                                                        text = "${(downloadState.progress * 100).toInt()}% (${downloadState.downloadedBytes / (1024 * 1024)}MB / ${downloadState.totalBytes / (1024 * 1024)}MB)",
                                                        fontSize = 11.sp,
                                                        color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
                                                    )
                                                    OutlinedButton(
                                                        onClick = { manager.cancelDownload(model.id) },
                                                        shape = RoundedCornerShape(8.dp),
                                                        modifier = Modifier.height(30.dp)
                                                    ) {
                                                        Text("Cancel", fontSize = 11.sp)
                                                    }
                                                }
                                            }
                                        }

                                        is DownloadState.Ready -> {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Button(
                                                    onClick = { manager.selectModel(model.id) },
                                                    enabled = !isSelected,
                                                    shape = RoundedCornerShape(10.dp),
                                                    colors = ButtonDefaults.buttonColors(
                                                        containerColor = accentColor,
                                                        contentColor = SedniumColors.White,
                                                        disabledContainerColor = if (isDark) SedniumColors.Charcoal700 else Color(0xFFE2E8F0),
                                                        disabledContentColor = if (isDark) SedniumColors.Gray400 else Color(0xFF94A3B8)
                                                    ),
                                                    modifier = Modifier.weight(1f)
                                                ) {
                                                    if (isSelected) {
                                                        Icon(
                                                            OortyIcons.Check,
                                                            contentDescription = null,
                                                            modifier = Modifier.size(16.dp)
                                                        )
                                                        Spacer(modifier = Modifier.width(6.dp))
                                                        Text("Currently Serving")
                                                    } else {
                                                        Text("Select & Host")
                                                    }
                                                }

                                                if (!model.isUserDiscovered) {
                                                    IconButton(
                                                        onClick = { manager.deleteModel(model) }
                                                    ) {
                                                        Icon(
                                                            OortyIcons.Trash,
                                                            contentDescription = "Delete Model",
                                                            tint = Color(0xFFEF4444)
                                                        )
                                                    }
                                                }
                                            }
                                        }

                                        is DownloadState.Error -> {
                                            Column(modifier = Modifier.fillMaxWidth()) {
                                                Text(
                                                    text = "Error: ${downloadState.message}",
                                                    color = Color(0xFFEF4444),
                                                    fontSize = 12.sp
                                                )
                                                Spacer(modifier = Modifier.height(8.dp))
                                                Button(
                                                    onClick = { manager.startDownload(model) },
                                                    shape = RoundedCornerShape(10.dp),
                                                    colors = ButtonDefaults.buttonColors(containerColor = accentColor)
                                                ) {
                                                    Text("Retry Download")
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(20.dp))
            }
        }
    }
}

@Composable
private fun ApiSnippetCard(
    title: String,
    code: String,
    onCopy: () -> Unit,
    isDark: Boolean,
    accentColor: Color
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (isDark) SedniumColors.Charcoal900 else Color(0xFFF1F5F9))
            .padding(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = title,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = accentColor,
                fontFamily = FontFamily.Monospace
            )
            IconButton(
                onClick = onCopy,
                modifier = Modifier.size(24.dp)
            ) {
                Icon(
                    OortyIcons.Copy,
                    contentDescription = "Copy snippet",
                    tint = accentColor,
                    modifier = Modifier.size(14.dp)
                )
            }
        }
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = code,
            fontFamily = FontFamily.Monospace,
            fontSize = 10.sp,
            color = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569),
            lineHeight = 14.sp
        )
    }
}

@Composable
private fun MetricBox(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    isDark: Boolean
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(if (isDark) SedniumColors.Charcoal900 else Color(0xFFF8FAFC))
            .padding(12.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = value,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                color = if (isDark) SedniumColors.Gray100 else SedniumColors.Charcoal900,
                fontFamily = FontFamily.Monospace
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = label,
                fontSize = 10.sp,
                color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600
            )
        }
    }
}
