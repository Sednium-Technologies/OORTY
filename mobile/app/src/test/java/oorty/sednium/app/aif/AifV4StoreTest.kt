package oorty.sednium.app.aif

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import oorty.sednium.app.sync.SecretStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Base64

class AifV4StoreTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    companion object {
        private const val KEY_HEX = "a87239a66fe6cfe8d8326c148635316d624aaf9c6d9a05fd0b8c26ada3ed5b6b"
        private const val AI_B64 =
            "QUlGBAAAAyXcWuYZ6ukZDYLF4DND/x2M7mU52ujIEhn6NR9OF4Cvr3siZm9ybWF0X3ZlcnNpb24iOiJBSUZfVjQiLCJwcm9qZWN0X2lkIjoiZ29sZGVuX3Byb2oiLCJtb2RlbF9pZCI6ImdvbGRlbl9tb2RlbCIsImdsb2JhbF9tZXRhZGF0YSI6eyJjcmVhdGVkX2F0IjoiMjAyNi0xMS0yNVQxMDozODoxNS4yNjM2ODc4MjUrMDA6MDAifSwiYmxvY2tfaW5kZXhfbWFwIjp7Im5vdGVfMTc5NTYwMzA5NTI3MF8wIjp7InJpbmciOiJJTlQxNl9DT1JFIiwib2Zmc2V0IjowLCJzaXplIjo5NCwic2FsdCI6Ijc3YzgyYTBkZDM5NDNjZGE0M2JiZTlkMmFkMGRlMGYxIiwibWFjX3RhZyI6IjAzYTliODQ3YTAyNTg2NGU5YzRjZWZiMzQxMTllZDkzMjkzODY2OTBjMzllYzBmY2Q4ZTIzMWU3NzY0NGE0YTUiLCJpbXBvcnRhbmNlIjowLjksInRpbWVzdGFtcCI6MTc5NTYwMzA5NSwidG9waWNfdGFncyI6WyJhcmNoIiwiZ29sZGVuIl0sIm1ldGFkYXRhIjp7InN1bW1hcnkiOiJDb3JlIGludmFyaWFudCBnb2xkZW4gYmxvY2sifX0sIm5vdGVfMTc5NTYwMzA5NTI3Nl8xIjp7InJpbmciOiJJTlQ4X1JJTkciLCJvZmZzZXQiOjk0LCJzaXplIjo5Nywic2FsdCI6ImM0YjZmZGM4ODY5NmQ1MjYxZWZmZTQyODEzY2Y4YTU2IiwibWFjX3RhZyI6IjBjZjEyMGZmMWY1YTFkNmY1MTA2NDQ2ZTE0Yzc3YzdmN2UzOGYwNTFjYjI4NDY5YzE3NTViYjEyNmJmZDBkMDkiLCJpbXBvcnRhbmNlIjowLjQ1LCJ0aW1lc3RhbXAiOjE3OTU2MDMwOTUsInRvcGljX3RhZ3MiOlsiaW1wbCJdLCJtZXRhZGF0YSI6eyJzdW1tYXJ5IjoiVGhlIHF1aWNrIGJyb3duIGZveCBpcyBpbiB0aGUgcmluZyJ9fX0sImdyYXBoX2xpbmtzIjpbXX2O0teNXWXBdSnSqVe4zU4LSaNw8uO7rCYP1zij/C9XTrzowzVMjwryNcNB/sPZBuJHWup5JGxhR6I1K0baYnPKtj+cWZXcl4/a7PSIa7XuZPOtR5kiKlWU9Q8g30x2AMy1eF7iE8BdTk1wwKIECxG/5HxSe8kTyLTxvAeHAZtnZrmnfxMn8yqNcw/zzhnu4AyL/ng8zDnGTc3h/grgvCn3OqG5oDfBHo1DuuHl+H5ndIuajWjgo1iYddAH8qEI8w=="
    }

    private fun writeGoldenFile(name: String = "golden.ai"): File {
        val file = tempFolder.newFile(name)
        file.writeBytes(Base64.getDecoder().decode(AI_B64))
        return file
    }

    private fun goldenDerivedKeys(): AifDerivedKeys {
        return AifV4Store.deriveKeys(AifV4Store.hexToBytes(KEY_HEX))
    }

    @Test
    fun decodesRealCliGoldenVectorHeaderAndBothBlocks() {
        val file = writeGoldenFile()
        val keys = goldenDerivedKeys()

        val summary = AifV4Store.inspectFile(file, keys)
        assertTrue("Expected verified golden file, got error: ${summary.errorMessage}", summary.verified)
        assertEquals("AIF_V4", summary.formatVersion)
        assertEquals("golden_proj", summary.projectId)
        assertEquals("golden_model", summary.modelId)
        assertEquals(2, summary.totalBlocks)
        assertEquals(1, summary.coreCount)
        assertEquals(1, summary.ringCount)
        assertEquals(0, summary.crustCount)

        val (header, blocks) = AifV4Store.readAllBlocks(file, keys)
        assertEquals(2, header.blockIndexMap.size)
        assertEquals(2, blocks.size)

        val (corePayload, coreEntry) = blocks.getValue("note_1795603095270_0")
        assertEquals(OrbitalRing.INT16_CORE, coreEntry.ring)
        assertEquals(0.9, coreEntry.importance, 0.0001)
        assertEquals(listOf("arch", "golden"), coreEntry.topicTags)
        val coreText = corePayload.jsonObject["text"]?.jsonPrimitive?.contentOrNull
        assertEquals("Core invariant golden block", coreText)

        val (ringPayload, ringEntry) = blocks.getValue("note_1795603095276_1")
        assertEquals(OrbitalRing.INT8_RING, ringEntry.ring)
        assertEquals(0.45, ringEntry.importance, 0.0001)
        assertEquals(listOf("impl"), ringEntry.topicTags)
        val ringSummary = ringEntry.metadata.jsonObject["summary"]?.jsonPrimitive?.contentOrNull
        assertEquals("The quick brown fox is in the ring", ringSummary)
        val ringText = ringPayload.jsonObject["text"]?.jsonPrimitive?.contentOrNull
        assertEquals("quick brown fox ring", ringText)

        // Verify direct single-block seek matches readAllBlocks
        val (seekPayload, seekEntry) = AifV4Store.readBlock(file, "note_1795603095276_1", keys)
        assertEquals(ringEntry, seekEntry)
        assertEquals(ringPayload, seekPayload)
    }

    @Test
    fun detectsHeaderMacTamperingAndWrongKey() {
        val file = writeGoldenFile("tamper_header.ai")
        val bytes = file.readBytes()
        // Flip a byte inside the header JSON region (offset >= 40)
        bytes[45] = (bytes[45].toInt() xor 0x01).toByte()
        file.writeBytes(bytes)

        val keys = goldenDerivedKeys()
        try {
            AifV4Store.readHeader(file, keys)
            fail("Expected AifIntegrityException on tampered header")
        } catch (_: AifIntegrityException) {
            // expected
        }

        val untouched = writeGoldenFile("untouched.ai")
        val wrongKey = AifV4Store.deriveKeys(ByteArray(32) { 0x42 })
        try {
            AifV4Store.readHeader(untouched, wrongKey)
            fail("Expected AifIntegrityException on wrong key")
        } catch (_: AifIntegrityException) {
            // expected
        }
    }

    @Test
    fun detectsBlockCiphertextMacTampering() {
        val file = writeGoldenFile("tamper_block.ai")
        val keys = goldenDerivedKeys()
        val bytes = file.readBytes()
        val headerLen = ByteBuffer.wrap(bytes, 4, 4).order(ByteOrder.BIG_ENDIAN).int
        val payloadOffset = 40 + headerLen
        // Flip a byte in the first block's ciphertext
        bytes[payloadOffset + 10] = (bytes[payloadOffset + 10].toInt() xor 0xFF).toByte()
        file.writeBytes(bytes)

        // Header should still verify
        val header = AifV4Store.readHeader(file, keys)
        assertEquals(2, header.blockIndexMap.size)

        // Reading the tampered block must fail HMAC check
        try {
            AifV4Store.readBlock(file, "note_1795603095270_0", keys)
            fail("Expected AifIntegrityException on tampered block ciphertext")
        } catch (_: AifIntegrityException) {
            // expected
        }
    }

    @Test
    fun writeReadRoundTripReweightOptimizeAndSearch() {
        val file = File(tempFolder.root, "nested/roundtrip.ai")
        val keys = goldenDerivedKeys()

        val coreEntry = AifV4Store.appendNote(
            file = file,
            text = "Keep all PTY sessions jailed inside filesDir/workspace",
            importance = 0.92,
            keys = keys,
            projectId = "oorty_mobile",
            modelId = "gemma-4",
            topicTags = listOf("pty", "security")
        )
        assertEquals(OrbitalRing.INT16_CORE, coreEntry.ring)

        val ringEntry = AifV4Store.appendNote(
            file = file,
            text = "The quick brown fox is in the ring for testing",
            importance = 0.50,
            keys = keys,
            topicTags = listOf("test")
        )
        assertEquals(OrbitalRing.INT8_RING, ringEntry.ring)

        val summary = AifV4Store.inspectFile(file, keys)
        assertTrue(summary.verified)
        assertEquals(2, summary.totalBlocks)
        assertEquals(1, summary.coreCount)
        assertEquals(1, summary.ringCount)

        val (header, blocks) = AifV4Store.readAllBlocks(file, keys)
        val secondId = blocks.keys.last()
        // Reweight second block down to INT2_CRUST -> should apply deepSummary
        AifV4Store.reweightBlock(file, secondId, 0.15, keys)
        val (crustPayload, updatedEntry) = AifV4Store.readBlock(file, secondId, keys)
        assertEquals(OrbitalRing.INT2_CRUST, updatedEntry.ring)
        val crustText = crustPayload.jsonObject["text"]?.jsonPrimitive?.contentOrNull.orEmpty()
        assertTrue(crustText.startsWith("[INT2 Deep Summary]: "))

        // Optimize adds temporal_predecessor link and decays non-matching blocks
        val changed = AifV4Store.optimizeFile(file, keys, delta = 0.05, activeKeywords = listOf("pty"))
        assertTrue(changed)
        val postOptHeader = AifV4Store.readHeader(file, keys)
        assertEquals(1, postOptHeader.graphLinks.size)
        assertEquals("temporal_predecessor", postOptHeader.graphLinks.single().relationship)
        assertEquals(header.projectId, postOptHeader.projectId)

        // Search finds the PTY core block first
        val hits = AifV4Store.search(listOf(file), "PTY jailed", keys)
        assertTrue(hits.isNotEmpty())
        assertEquals(OrbitalRing.INT16_CORE, hits.first().ring)
    }

    @Test
    fun pruneHelperWordsAndDeepSummaryMatchRustParity() {
        assertEquals(
            "quick brown fox ring",
            AifV4Store.pruneHelperWords("The quick brown fox is in the ring")
        )
        val short = "Short summary"
        assertEquals("[INT2 Deep Summary]: Short summary", AifV4Store.deepSummary(short))

        val longText = "01234567890123456789012345678901234567890123456789EXTRA"
        assertEquals(
            "[INT2 Deep Summary]: 01234567890123456789012345678901234567890123456789...",
            AifV4Store.deepSummary(longText)
        )
    }

    @Test
    fun readsLegacyV3BlocksCorrectly() {
        val file = tempFolder.newFile("legacy_v3.ai")
        val keys = goldenDerivedKeys()
        val salt = ByteArray(16) { (it + 1).toByte() }
        val blockKey = AifV4Store.deriveBlockKey(keys.encKey, salt)
        val compressed = AifV4Store.compressGzip("""{"text":"legacy v3 payload"}""".toByteArray(Charsets.UTF_8))
        val ciphertext = AifV4Store.V3StreamCipher(blockKey).encryptDecrypt(compressed)
        val blockMac = AifV4Store.computeHmac(keys.macKey, salt, ciphertext)

        val header = AifHeader(
            formatVersion = "AIF_V3",
            projectId = "legacy_proj",
            modelId = "legacy_model",
            blockIndexMap = mapOf(
                "v3_0" to AifBlockEntry(
                    ring = OrbitalRing.INT16_CORE,
                    offset = 0L,
                    size = ciphertext.size.toLong(),
                    salt = AifV4Store.bytesToHex(salt),
                    macTag = AifV4Store.bytesToHex(blockMac),
                    importance = 0.85,
                    timestamp = 1700000000L
                )
            )
        )
        val headerJson = AifV4Store.aifJson.encodeToString(AifHeader.serializer(), header).toByteArray(Charsets.UTF_8)
        val headerMac = AifV4Store.computeHmac(keys.macKey, headerJson)
        val lenBytes = ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putInt(headerJson.size).array()

        val out = ByteArrayOutputStream()
        out.write(AifV4Store.MAGIC_V3)
        out.write(lenBytes)
        out.write(headerMac)
        out.write(headerJson)
        out.write(ciphertext)
        file.writeBytes(out.toByteArray())

        val (payload, entry) = AifV4Store.readBlock(file, "v3_0", keys)
        assertEquals(OrbitalRing.INT16_CORE, entry.ring)
        assertEquals("legacy v3 payload", payload.jsonObject["text"]?.jsonPrimitive?.contentOrNull)
    }

    @Test
    fun deviceKeyStoreGeneratesImportsAndExportsHexSafely() {
        val backing = mutableMapOf("apiKey.google" to "preserve-me")
        val fakeSecretStore = object : SecretStore {
            override fun read(): Map<String, String> = backing.toMap()
            override fun write(values: Map<String, String>) {
                backing.clear()
                backing.putAll(values)
            }
        }
        val keyStore = DeviceAifKeyStore(fakeSecretStore)

        val created = keyStore.loadOrCreateDeviceKey()
        assertEquals(32, created.size)
        assertEquals(64, keyStore.exportKeyHex().length)
        assertEquals("preserve-me", backing["apiKey.google"])

        val imported = keyStore.importKeyHex(KEY_HEX)
        assertEquals(KEY_HEX, AifV4Store.bytesToHex(imported))
        assertEquals(KEY_HEX, keyStore.exportKeyHex())
        assertEquals("preserve-me", backing["apiKey.google"])

        try {
            keyStore.importKeyHex("deadbeef")
            fail("Expected IllegalArgumentException for short hex key")
        } catch (_: IllegalArgumentException) {
            // expected
        }
    }
}
