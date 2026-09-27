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
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.FlashlightOff
import androidx.compose.material.icons.filled.FlashlightOn
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import oorty.sednium.app.sync.OortyMigrationContract
import oorty.sednium.app.sync.OortyPairingPayload
import oorty.sednium.app.sync.SyncJson
import oorty.sednium.app.ui.theme.SedniumColors

@Composable
fun RemoteControlScreen(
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
