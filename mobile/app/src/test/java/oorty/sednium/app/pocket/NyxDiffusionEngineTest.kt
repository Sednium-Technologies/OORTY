package oorty.sednium.app.pocket

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import oorty.sednium.app.TestPathResolver
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import kotlin.math.abs

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE)
class NyxDiffusionEngineTest {

    private lateinit var context: Context
    private lateinit var engine: NyxDiffusionEngine

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        engine = NyxDiffusionEngine.getInstance(context)
        engine.unload()
    }

    @Test
    fun testPaletteIntegrity() {
        val palette = NyxDiffusionEngine.PALETTE_COLORS
        assertEquals(513, palette.size)
        assertEquals(0x00000000, palette[0])

        val maskColor = palette[512]
        assertEquals(255, (maskColor ushr 24) and 0xFF)
        assertEquals(128, (maskColor ushr 16) and 0xFF)
        assertEquals(128, (maskColor ushr 8) and 0xFF)
        assertEquals(128, maskColor and 0xFF)

        for (i in 1..511) {
            assertEquals("Palette color $i should have alpha 255", 255, (palette[i] ushr 24) and 0xFF)
        }
    }

    @Test
    fun testVariantAutoDetectionFromOnnxSignatures() {
        assertEquals(
            NyxModelVariant.NYX_23M,
            NyxDiffusionMath.detectVariant(
                setOf("pixel_tokens", "timesteps", "text_tokens", "text_pooled", "x0_self_cond", "drop_text_mask"),
                setOf("logits")
            )
        )
        assertEquals(
            NyxModelVariant.NYX_26M,
            NyxDiffusionMath.detectVariant(
                setOf("tokens", "timesteps", "text_tokens", "self_cond_probs", "drop_text_mask"),
                setOf("logits")
            )
        )
        assertEquals(
            NyxModelVariant.NYX_36M,
            NyxDiffusionMath.detectVariant(
                setOf("x", "t", "text_pool", "text_tokens", "text_mask"),
                setOf("v_pred")
            )
        )

        try {
            NyxDiffusionMath.detectVariant(setOf("unknown_input"), setOf("unknown_output"))
            fail("Expected IllegalStateException for unrecognized ONNX input signature")
        } catch (expected: IllegalStateException) {
            assertTrue(expected.message!!.contains("Unrecognized"))
        }
    }

    @Test
    fun testMissingArtifactsThrowCleanlyWithNoMockFallback() = runBlocking {
        try {
            engine.generateSprite(
                prompt = "healing potion bottle with pink sparkling liquid",
                steps = 16
            )
            fail("Expected NyxMissingArtifactException when ONNX model files are missing")
        } catch (expected: NyxMissingArtifactException) {
            assertTrue(expected.message!!.isNotBlank())
        }
    }

    @Test
    fun testClipBpeTokenizerEncodingAndLengths() {
        val refFile = TestPathResolver.resolveSiblingRepoFile("Nyx-Image/space/tokenizer.json")
        val tokenizer = if (refFile?.isFile == true) {
            ClipBpeTokenizer.fromJsonFile(refFile, maxLength = 24)
        } else {
            val minimalFixture = """
                {
                  "added_tokens": [
                    {"id": 49406, "content": "<|startoftext|>"},
                    {"id": 49407, "content": "<|endoftext|>"}
                  ],
                  "model": {
                    "type": "BPE",
                    "end_of_word_suffix": "</w>",
                    "vocab": {
                      "p": 1, "i": 2, "x": 3, "e": 4, "l</w>": 5,
                      "pi": 6, "xe": 7, "pixe": 8, "pixel</w>": 9,
                      "c": 10, "a": 11, "t</w>": 12, "ca": 13, "cat</w>": 14,
                      "<|startoftext|>": 49406, "<|endoftext|>": 49407
                    },
                    "merges": [
                      "p i", "x e", "pi xe", "pixe l</w>",
                      "c a", "ca t</w>"
                    ]
                  }
                }
            """.trimIndent()
            ClipBpeTokenizer.fromJsonString(minimalFixture, maxLength = 24)
        }

        val encoded = tokenizer.encode("pixel cat")
        assertEquals(24, encoded.inputIds.size)
        assertEquals(24, encoded.attentionMask.size)
        assertEquals(49406L, encoded.inputIds[0])
        assertEquals(1L, encoded.attentionMask[0])
        // Position 1..2 are content tokens, position 3 is EOS (49407), remainder padded with 49407
        assertEquals(49407L, encoded.inputIds[3])
        assertEquals(1L, encoded.attentionMask[3])
        for (i in 4 until 24) {
            assertEquals(49407L, encoded.inputIds[i])
            assertEquals(0L, encoded.attentionMask[i])
        }
        if (refFile?.isFile == true) {
            assertTrue(encoded.inputIds[1] in 0L until 49406L)
            assertTrue(encoded.inputIds[2] in 0L until 49406L)
        } else {
            assertEquals(9L, encoded.inputIds[1])
            assertEquals(14L, encoded.inputIds[2])
        }
    }

    @Test
    fun testSiglipTokenizerPromptWrapAndPadding() {
        assertEquals("pixel art icon of a cat", SiglipTokenizer.wrapPrompt("cat"))
        assertEquals("pixel art icon of a red dragon", SiglipTokenizer.wrapPrompt("pixel art icon of a red dragon"))
        assertEquals("", SiglipTokenizer.wrapPrompt("   "))

        val refFile = TestPathResolver.resolveSiblingRepoFile("Nyx-Image/space_36m/tokenizer.json")
        val tokenizer = if (refFile?.isFile == true) {
            SiglipTokenizer.fromJsonFile(refFile, padLength = 64, keepLength = 32)
        } else {
            val minimalFixture = """
                {
                  "added_tokens": [
                    {"id": 0, "content": "<pad>"},
                    {"id": 1, "content": "</s>"},
                    {"id": 2, "content": "<unk>"}
                  ],
                  "model": {
                    "type": "Unigram",
                    "unk_id": 2,
                    "byte_fallback": true,
                    "vocab": [
                      ["<pad>", 0.0],
                      ["</s>", 0.0],
                      ["<unk>", 0.0],
                      ["▁pixel", -2.0],
                      ["▁art", -2.1],
                      ["▁icon", -2.2],
                      ["▁of", -1.5],
                      ["▁a", -1.4],
                      ["▁cat", -2.5]
                    ]
                  }
                }
            """.trimIndent()
            SiglipTokenizer.fromJsonString(minimalFixture, padLength = 64, keepLength = 32)
        }

        val wrapped = tokenizer.encodeWrapped("cat")
        assertEquals(64, wrapped.inputIds.size)
        assertEquals(64, wrapped.attentionMask.size)
        val mask = tokenizer.textMaskFor(wrapped)
        assertEquals(32, mask.size)
        assertTrue(mask[0])
        assertFalse(mask[31])

        // Empty prompt must still force index 0 of text_mask to true (no NaN attention)
        val empty = tokenizer.encodeRaw("")
        assertEquals(1L, empty.inputIds[0])
        assertEquals(1L, empty.inputIds[63])
        val emptyMask = tokenizer.textMaskFor(empty)
        assertEquals(32, emptyMask.size)
        assertTrue(emptyMask[0])
        assertFalse(emptyMask[1])
    }

    @Test
    fun testCosineScheduleHeunOdeAndBinaryAlphaContract() {
        // Cosine schedule boundary checks
        val steps = 16
        assertTrue(NyxDiffusionMath.cosineRemainingMasked(0, steps) > 200)
        assertTrue(NyxDiffusionMath.cosineRemainingMasked(7, steps) in 100..200)
        assertEquals(0, NyxDiffusionMath.cosineRemainingMasked(steps - 1, steps))

        // CFG active window for 36M is strictly t in [0.0, 0.75] when cfg > 1.0
        assertFalse(NyxDiffusionMath.isCfgActiveFor36M(1.0f, 4.0f))
        assertFalse(NyxDiffusionMath.isCfgActiveFor36M(0.76f, 4.0f))
        assertTrue(NyxDiffusionMath.isCfgActiveFor36M(0.75f, 4.0f))
        assertTrue(NyxDiffusionMath.isCfgActiveFor36M(0.5f, 4.0f))
        assertTrue(NyxDiffusionMath.isCfgActiveFor36M(0.0f, 4.0f))
        assertFalse(NyxDiffusionMath.isCfgActiveFor36M(0.5f, 1.0f))

        // Exact Heun integration on constant velocity field v = eps - x0 = 1.0 - (-0.5) = 1.5
        val heunSteps = 30
        var x = floatArrayOf(1.0f) // at t=1.0
        val v = floatArrayOf(1.5f)
        for (s in 0 until heunSteps) {
            val tCurr = 1.0f - s.toFloat() / heunSteps
            val tNext = 1.0f - (s + 1).toFloat() / heunSteps
            val dt = tNext - tCurr
            x = if (tNext <= 1e-6f) {
                NyxDiffusionMath.heunAdvance(x, v, null, dt)
            } else {
                NyxDiffusionMath.heunAdvance(x, v, v, dt)
            }
        }
        assertTrue("Expected x(0) == -0.5f, got ${x[0]}", abs(x[0] - (-0.5f)) < 1e-4f)

        // Binary alpha contract: pixel 0 transparent (a = -0.1), pixel 1 opaque (a = +1.0, r = +1.0)
        val plane = 32 * 32
        val tensor = FloatArray(4 * plane)
        tensor[0 * plane + 0] = 0.8f
        tensor[3 * plane + 0] = -0.1f // < 0 -> alphaU8 < 128 -> zeroed RGBA
        tensor[0 * plane + 1] = 1.0f
        tensor[1 * plane + 1] = -1.0f
        tensor[2 * plane + 1] = 0.0f
        tensor[3 * plane + 1] = 1.0f  // opaque

        val rgba = NyxDiffusionMath.rgbaTensorToU8(tensor, isFinal = true, 32, 32)
        assertArrayEquals(byteArrayOf(0, 0, 0, 0), rgba.copyOfRange(0, 4))
        assertEquals(255, rgba[4].toInt() and 0xFF)
        assertEquals(0, rgba[5].toInt() and 0xFF)
        assertEquals(128, rgba[6].toInt() and 0xFF)
        assertEquals(255, rgba[7].toInt() and 0xFF)
    }

    @Test
    fun testTokensToBitmapRasterization() {
        val tokens = IntArray(256) { 0 }
        tokens[0] = 117
        tokens[15] = 117
        tokens[240] = 117
        tokens[255] = 117
        tokens[136] = 37

        val bitmap = engine.tokensToBitmap(tokens, upscale = 16)
        assertNotNull(bitmap)
        assertEquals(256, bitmap.width)
        assertEquals(256, bitmap.height)
        assertEquals(NyxDiffusionEngine.PALETTE_COLORS[37], bitmap.getPixel(8 * 16 + 8, 8 * 16 + 8))
    }
}
