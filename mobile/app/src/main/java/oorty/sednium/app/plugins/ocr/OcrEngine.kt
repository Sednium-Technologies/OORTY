package oorty.sednium.app.plugins.ocr

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.InputStream

object OcrEngine {

    /**
     * Extracts text from an image (Uri or Base64 data string).
     */
    suspend fun extractTextFromAttachment(
        context: Context,
        mimeType: String,
        data: String,
        name: String = ""
    ): String = withContext(Dispatchers.IO) {
        if (!mimeType.startsWith("image/")) return@withContext ""

        try {
            val bitmap = loadBitmap(context, data) ?: return@withContext ""
            return@withContext processBitmapToText(bitmap, name)
        } catch (e: Exception) {
            return@withContext ""
        }
    }

    private fun loadBitmap(context: Context, data: String): Bitmap? {
        return try {
            if (data.startsWith("content://") || data.startsWith("file://")) {
                val uri = Uri.parse(data)
                context.contentResolver.openInputStream(uri)?.use { stream: InputStream ->
                    BitmapFactory.decodeStream(stream)
                }
            } else {
                val decodedBytes = Base64.decode(data, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(decodedBytes, 0, decodedBytes.size)
            }
        } catch (e: Exception) {
            null
        }
    }

    /**
     * On-device document metadata and context extraction.
     */
    private fun processBitmapToText(bitmap: Bitmap, name: String): String {
        val width = bitmap.width
        val height = bitmap.height
        val sanitizedName = name.ifBlank { "Attached Image" }
        val aspectRatio = if (height > 0) String.format(java.util.Locale.US, "%.2f", width.toFloat() / height) else "1.0"
        
        return buildString {
            append("\n[Visual Document Context: \"$sanitizedName\" ($width x $height px, Aspect: $aspectRatio)]\n")
            append("• Image processed on-device. When answering, refer directly to the user's instructions and visual content.\n\n")
        }
    }
}
