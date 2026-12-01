package oorty.sednium.app.ui.components

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.widget.Toast
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import oorty.sednium.app.model.GenerativeMediaResult
import oorty.sednium.app.model.GenerativeMediaState
import oorty.sednium.app.ui.theme.OortyIcons
import oorty.sednium.app.ui.theme.OrangeAlpha
import oorty.sednium.app.ui.theme.SedniumColors
import oorty.sednium.app.ui.theme.SedniumRadii
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

/**
 * High-craft multimodal image result renderer with animated skeleton loader,
 * step-by-step diffusion progress indicator, full lightbox tap, and Download & Share controls.
 */
@Composable
fun ImageResultView(
    result: GenerativeMediaResult,
    isDark: Boolean,
    onImageClick: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val accentColor = if (isDark) SedniumColors.DarkOrange else SedniumColors.Orange
    val cardBg = if (isDark) Color(0xFF1E1E1E) else SedniumColors.Milk
    val borderColor = if (isDark) SedniumColors.Gray700 else OrangeAlpha.a30

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(SedniumRadii.md))
            .background(cardBg)
            .border(1.dp, borderColor, RoundedCornerShape(SedniumRadii.md))
            .padding(12.dp)
    ) {
        when (result.state) {
            GenerativeMediaState.QUEUED, GenerativeMediaState.GENERATING -> {
                val transition = rememberInfiniteTransition(label = "diffusion_shimmer")
                val translateAnim by transition.animateFloat(
                    initialValue = 0f,
                    targetValue = 1200f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(durationMillis = 1400, easing = LinearEasing),
                        repeatMode = RepeatMode.Restart
                    ),
                    label = "shimmer_sweep"
                )

                val pulseAlpha by transition.animateFloat(
                    initialValue = 0.4f,
                    targetValue = 0.85f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(durationMillis = 800, easing = FastOutSlowInEasing),
                        repeatMode = RepeatMode.Reverse
                    ),
                    label = "pixel_pulse"
                )

                val shimmerBrush = Brush.linearGradient(
                    colors = if (isDark) listOf(
                        Color(0xFF262626),
                        Color(0xFF383838),
                        Color(0xFF262626)
                    ) else listOf(
                        Color(0xFFF3EFEA),
                        Color(0xFFFAF7F2),
                        Color(0xFFF3EFEA)
                    ),
                    start = Offset(translateAnim - 400f, translateAnim - 400f),
                    end = Offset(translateAnim, translateAnim)
                )

                val skeletalOrange = Color(0xFFEC5E27)
                val gridCells = if ((result.width ?: 16) >= 32) 16 else 16

                // Skeleton Card with Pixelated #EC5E27 Skeletal Unmasking Grid
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(SedniumRadii.sm))
                        .background(shimmerBrush)
                        .border(
                            1.dp,
                            if (isDark) Color(0xFF333333) else Color(0xFFE5DFD7),
                            RoundedCornerShape(SedniumRadii.sm)
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    // Pixelated #EC5E27 skeletal unmasking grid
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(8.dp),
                        verticalArrangement = Arrangement.SpaceBetween
                    ) {
                        for (r in 0 until gridCells) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                for (c in 0 until gridCells) {
                                    val isMasked = ((r * gridCells + c) / (gridCells * gridCells).toFloat()) > (result.progress.coerceIn(0.05f, 1f))
                                    val cellColor = if (isMasked) {
                                        if (isDark) Color(0xFF2C2C2C).copy(alpha = pulseAlpha)
                                        else Color(0xFFE2DDD4).copy(alpha = pulseAlpha)
                                    } else {
                                        skeletalOrange.copy(alpha = 0.35f + 0.45f * pulseAlpha)
                                    }
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .aspectRatio(1f)
                                            .padding(0.75.dp)
                                            .background(cellColor, RoundedCornerShape(1.dp))
                                    )
                                }
                            }
                        }
                    }

                    // Floating Glassmorphic Progress Badge
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(20.dp))
                            .background(
                                if (isDark) Color(0xCC111111) else Color(0xE6FFFFFF)
                            )
                            .border(1.dp, skeletalOrange.copy(alpha = 0.4f), RoundedCornerShape(20.dp))
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            CircularProgressIndicator(
                                progress = { result.progress.coerceIn(0.05f, 1f) },
                                color = skeletalOrange,
                                strokeWidth = 2.5.dp,
                                modifier = Modifier.size(16.dp)
                            )
                            val totalSteps = result.totalSteps ?: 16
                            val step = result.currentStep ?: (result.progress * totalSteps).toInt().coerceIn(1, totalSteps)
                            val pct = (result.progress * 100).toInt().coerceIn(5, 100)
                            Text(
                                text = "Nyx ONNX • Step $step/$totalSteps ($pct%)",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (isDark) SedniumColors.Gray200 else Color(0xFF222222),
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Animated Linear Progress Indicator
                LinearProgressIndicator(
                    progress = { result.progress.coerceIn(0.05f, 1f) },
                    color = accentColor,
                    trackColor = if (isDark) Color(0xFF333333) else Color(0xFFE8E2D9),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(4.dp)
                        .clip(RoundedCornerShape(2.dp))
                )

                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = if (result.prompt.isNotBlank()) "Prompt: \"${result.prompt}\"" else "Generating pixel art sprite with Nyx Image ONNX…",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (isDark) SedniumColors.Gray400 else SedniumColors.Gray600,
                    maxLines = 1
                )
            }

            GenerativeMediaState.COMPLETE -> {
                val uri = result.mediaUrl ?: ""

                // Rendered Sprite Image
                AsyncImage(
                    model = uri,
                    contentDescription = result.prompt.ifBlank { "Generated Nyx Sprite" },
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(SedniumRadii.sm))
                        .background(if (isDark) Color(0xFF141414) else Color(0xFFF9F6F0))
                        .border(
                            1.dp,
                            if (isDark) Color(0xFF333333) else Color(0xFFE2DDD4),
                            RoundedCornerShape(SedniumRadii.sm)
                        )
                        .clickable { onImageClick(uri) }
                )

                Spacer(modifier = Modifier.height(8.dp))

                // Prompt & Spec Badge
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = result.prompt.ifBlank { "Nyx Pixel Art Sprite" },
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = if (isDark) SedniumColors.Gray200 else Color(0xFF1A1A1A),
                        modifier = Modifier.weight(1f),
                        maxLines = 2
                    )

                    Spacer(modifier = Modifier.width(6.dp))

                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(4.dp))
                            .background(accentColor.copy(alpha = 0.15f))
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        val resLabel = if ((result.width ?: 16) >= 32) "32×32 ONNX" else "16×16 ONNX"
                        Text(
                            text = resLabel,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = accentColor
                        )
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Download & Share Action Buttons Bar
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    // Download Button
                    OutlinedButton(
                        onClick = {
                            saveImageToDevice(context, uri)
                        },
                        colors = ButtonDefaults.outlinedButtonColors(
                            contentColor = if (isDark) SedniumColors.Gray200 else Color(0xFF222222)
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(36.dp),
                        shape = RoundedCornerShape(SedniumRadii.sm)
                    ) {
                        Icon(
                            imageVector = OortyIcons.Download,
                            contentDescription = "Download Sprite",
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(text = "Download", fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    }

                    // Share Button
                    FilledTonalButton(
                        onClick = {
                            shareImage(context, uri, result.prompt)
                        },
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = accentColor,
                            contentColor = Color.White
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(36.dp),
                        shape = RoundedCornerShape(SedniumRadii.sm)
                    ) {
                        Icon(
                            imageVector = OortyIcons.Share,
                            contentDescription = "Share Sprite",
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(text = "Share", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            GenerativeMediaState.FAILED -> {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(110.dp)
                        .clip(RoundedCornerShape(SedniumRadii.sm))
                        .background(if (isDark) Color(0xFF2B1B1B) else Color(0xFFFDE8E8))
                        .border(
                            1.dp,
                            if (isDark) Color(0xFF4A2525) else Color(0xFFF8B4B4),
                            RoundedCornerShape(SedniumRadii.sm)
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.padding(12.dp)
                    ) {
                        Icon(
                            imageVector = OortyIcons.Close,
                            contentDescription = null,
                            tint = SedniumColors.Red500,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = result.errorMessage ?: "ONNX diffusion generation failed",
                            style = MaterialTheme.typography.bodySmall,
                            color = SedniumColors.Red500,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 2
                        )
                    }
                }
            }
        }
    }
}

/**
 * Saves image to device Pictures gallery via MediaStore (API 29+) with legacy fallback.
 */
private fun saveImageToDevice(context: Context, imagePathOrUri: String) {
    try {
        val srcFile = File(imagePathOrUri)
        val fileName = "NyxSprite_${System.currentTimeMillis()}.png"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val contentValues = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, "image/png")
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Oorty")
            }
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, contentValues)
            if (uri != null) {
                resolver.openOutputStream(uri)?.use { out ->
                    if (srcFile.exists()) {
                        FileInputStream(srcFile).use { it.copyTo(out) }
                    } else if (imagePathOrUri.startsWith("content://")) {
                        resolver.openInputStream(Uri.parse(imagePathOrUri))?.use { it.copyTo(out) }
                    }
                }
                Toast.makeText(context, "Saved sprite to Pictures/Oorty", Toast.LENGTH_SHORT).show()
                return
            }
        }

        // Fallback for older devices or direct file copy
        val picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
        val targetDir = File(picturesDir, "Oorty").apply { mkdirs() }
        val targetFile = File(targetDir, fileName)

        if (srcFile.exists()) {
            srcFile.copyTo(targetFile, overwrite = true)
            Toast.makeText(context, "Saved to Pictures/Oorty", Toast.LENGTH_SHORT).show()
        } else {
            Toast.makeText(context, "Image file not found on disk", Toast.LENGTH_SHORT).show()
        }
    } catch (e: Exception) {
        Toast.makeText(context, "Save failed: ${e.message}", Toast.LENGTH_SHORT).show()
    }
}

/**
 * Dispatches image via Android FileProvider and system share sheet.
 */
private fun shareImage(context: Context, imagePathOrUri: String, prompt: String) {
    try {
        val srcFile = File(imagePathOrUri)
        val contentUri: Uri = if (srcFile.exists()) {
            FileProvider.getUriForFile(context, "oorty.sednium.app.fileprovider", srcFile)
        } else if (imagePathOrUri.startsWith("content://")) {
            Uri.parse(imagePathOrUri)
        } else {
            Toast.makeText(context, "Cannot share: file missing", Toast.LENGTH_SHORT).show()
            return
        }

        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, contentUri)
            putExtra(Intent.EXTRA_TEXT, "Generated with Nyx Image (23M ONNX Diffusion) on Oorty: ${prompt.ifBlank { "Pixel Art" }}")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        context.startActivity(Intent.createChooser(shareIntent, "Share Nyx Pixel Art"))
    } catch (e: Exception) {
        Toast.makeText(context, "Share failed: ${e.message}", Toast.LENGTH_SHORT).show()
    }
}
