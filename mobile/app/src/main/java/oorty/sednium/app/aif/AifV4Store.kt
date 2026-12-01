package oorty.sednium.app.aif

import android.content.Context
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import oorty.sednium.app.sync.AndroidKeystoreSecretStore
import oorty.sednium.app.sync.SecretStore
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.TreeMap
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

sealed class AifException(message: String, cause: Throwable? = null) : Exception(message, cause)
class AifIntegrityException(message: String, cause: Throwable? = null) : AifException(message, cause)
class AifFormatException(message: String, cause: Throwable? = null) : AifException(message, cause)
class AifNotFoundException(message: String, cause: Throwable? = null) : AifException(message, cause)

data class AifDerivedKeys(
    val encKey: ByteArray,
    val macKey: ByteArray
) {
    init {
        require(encKey.size == 32) { "encKey must be 32 bytes" }
        require(macKey.size == 32) { "macKey must be 32 bytes" }
    }
}

/**
 * Pure-Kotlin AIF v4.1 binary codec & Orbital Ring store with exact byte parity
 * against `/run/media/bhoid/StorageVault/WEbs/AIF/src/{orbital,crypto}.rs`.
 */
object AifV4Store {

    val MAGIC_V3: ByteArray = byteArrayOf('A'.code.toByte(), 'I'.code.toByte(), 'F'.code.toByte(), 0x03)
    val MAGIC_V4: ByteArray = byteArrayOf('A'.code.toByte(), 'I'.code.toByte(), 'F'.code.toByte(), 0x04)

    private const val FIXED_PREAMBLE_BYTES = 40 // 4B magic + 4B header_len + 32B header_mac
    private const val MAX_HEADER_BYTES = 64 * 1024 * 1024 // 64 MiB safety cap

    private val secureRandom = SecureRandom()

    private val STOP_WORDS = setOf(
        "the", "a", "an", "and", "or", "but", "is", "are", "was", "were",
        "to", "of", "in", "on", "at", "for"
    )

    @OptIn(ExperimentalSerializationApi::class)
    internal val aifJson = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }

    // -------------------------------------------------------------------------
    // Key derivation, HMAC, Gzip, ChaCha20 (counter = 0), V3 stream cipher
    // -------------------------------------------------------------------------

    fun deriveKeys(masterKey: ByteArray): AifDerivedKeys {
        require(masterKey.size == 32) { "masterKey must be exactly 32 bytes, got ${masterKey.size}" }
        val encKey = sha256(masterKey, "encryption_key".toByteArray(Charsets.UTF_8))
        val macKey = sha256(masterKey, "mac_key".toByteArray(Charsets.UTF_8))
        return AifDerivedKeys(encKey = encKey, macKey = macKey)
    }

    fun deriveBlockKey(encKey: ByteArray, salt: ByteArray): ByteArray {
        require(encKey.size == 32) { "encKey must be 32 bytes" }
        require(salt.size == 16) { "salt must be 16 bytes" }
        return sha256(encKey, salt)
    }

    fun computeHmac(macKey: ByteArray, vararg parts: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(macKey, "HmacSHA256"))
        for (part in parts) {
            mac.update(part)
        }
        return mac.doFinal()
    }

    fun constantTimeEquals(a: ByteArray, b: ByteArray): Boolean = MessageDigest.isEqual(a, b)

    fun compressGzip(data: ByteArray): ByteArray {
        val bos = ByteArrayOutputStream()
        GZIPOutputStream(bos).use { gzip ->
            gzip.write(data)
        }
        return bos.toByteArray()
    }

    fun decompressGzip(data: ByteArray): ByteArray {
        return GZIPInputStream(ByteArrayInputStream(data)).use { gzip ->
            gzip.readBytes()
        }
    }

    /**
     * Pure-Kotlin RFC 8439 ChaCha20 stream cipher matching `AIF/src/crypto.rs`.
     * Uses initial block counter = 0 and 12-byte nonce (`salt[0..12)`).
     */
    class ChaCha20Cipher(
        private val key: ByteArray,
        private val nonce: ByteArray
    ) {
        init {
            require(key.size == 32) { "ChaCha20 key must be 32 bytes" }
            require(nonce.size == 12) { "ChaCha20 nonce must be 12 bytes" }
        }

        fun encryptDecrypt(data: ByteArray): ByteArray {
            if (data.isEmpty()) return ByteArray(0)

            val out = ByteArray(data.size)
            val keyWords = IntArray(8) { i -> leBytesToInt(key, i * 4) }
            val nonceWords = IntArray(3) { i -> leBytesToInt(nonce, i * 4) }

            val state = IntArray(16)
            val initial = IntArray(16)
            val keyStream = ByteArray(64)

            var counter = 0
            var offset = 0

            while (offset < data.size) {
                initial[0] = 0x61707865
                initial[1] = 0x3320646e
                initial[2] = 0x79622d32
                initial[3] = 0x6b206574
                for (i in 0 until 8) initial[4 + i] = keyWords[i]
                initial[12] = counter
                initial[13] = nonceWords[0]
                initial[14] = nonceWords[1]
                initial[15] = nonceWords[2]

                System.arraycopy(initial, 0, state, 0, 16)

                repeat(10) {
                    quarterRound(state, 0, 4, 8, 12)
                    quarterRound(state, 1, 5, 9, 13)
                    quarterRound(state, 2, 6, 10, 14)
                    quarterRound(state, 3, 7, 11, 15)

                    quarterRound(state, 0, 5, 10, 15)
                    quarterRound(state, 1, 6, 11, 12)
                    quarterRound(state, 2, 7, 8, 13)
                    quarterRound(state, 3, 4, 9, 14)
                }

                for (i in 0 until 16) {
                    val word = state[i] + initial[i]
                    intToLeBytes(word, keyStream, i * 4)
                }

                val chunkLen = minOf(64, data.size - offset)
                for (i in 0 until chunkLen) {
                    out[offset + i] = (data[offset + i].toInt() xor keyStream[i].toInt()).toByte()
                }

                offset += chunkLen
                counter += 1
            }

            return out
        }

        private fun quarterRound(state: IntArray, a: Int, b: Int, c: Int, d: Int) {
            state[a] = state[a] + state[b]
            state[d] = Integer.rotateLeft(state[d] xor state[a], 16)
            state[c] = state[c] + state[d]
            state[b] = Integer.rotateLeft(state[b] xor state[c], 12)
            state[a] = state[a] + state[b]
            state[d] = Integer.rotateLeft(state[d] xor state[a], 8)
            state[c] = state[c] + state[d]
            state[b] = Integer.rotateLeft(state[b] xor state[c], 7)
        }
    }

    /**
     * Legacy AIF V3 RC4-style stream cipher for backwards read compatibility.
     */
    class V3StreamCipher(key: ByteArray) {
        private val initialState = ByteArray(256) { it.toByte() }

        init {
            val h = MessageDigest.getInstance("SHA-256").digest(key)
            var j = 0
            for (i in 0 until 256) {
                j = (j + (initialState[i].toInt() and 0xFF) + (h[i % h.size].toInt() and 0xFF)) % 256
                val tmp = initialState[i]
                initialState[i] = initialState[j]
                initialState[j] = tmp
            }
        }

        fun encryptDecrypt(data: ByteArray): ByteArray {
            val state = initialState.copyOf()
            var i = 0
            var j = 0
            val out = ByteArray(data.size)
            for (idx in data.indices) {
                i = (i + 1) % 256
                j = (j + (state[i].toInt() and 0xFF)) % 256
                val tmp = state[i]
                state[i] = state[j]
                state[j] = tmp
                val t = ((state[i].toInt() and 0xFF) + (state[j].toInt() and 0xFF)) % 256
                val k = state[t]
                out[idx] = (data[idx].toInt() xor k.toInt()).toByte()
            }
            return out
        }
    }

    fun encryptBlockV4(encKey: ByteArray, plaintext: ByteArray, salt: ByteArray = randomSalt16()): Pair<ByteArray, ByteArray> {
        require(salt.size == 16) { "salt must be 16 bytes" }
        val blockKey = deriveBlockKey(encKey, salt)
        val nonce = salt.copyOfRange(0, 12)
        val cipher = ChaCha20Cipher(blockKey, nonce)
        val compressed = compressGzip(plaintext)
        val ciphertext = cipher.encryptDecrypt(compressed)
        return ciphertext to salt
    }

    fun decryptBlockV4(encKey: ByteArray, salt: ByteArray, ciphertext: ByteArray): ByteArray {
        require(salt.size == 16) { "salt must be 16 bytes" }
        val blockKey = deriveBlockKey(encKey, salt)
        val nonce = salt.copyOfRange(0, 12)
        val cipher = ChaCha20Cipher(blockKey, nonce)
        val decrypted = cipher.encryptDecrypt(ciphertext)
        return decompressGzip(decrypted)
    }

    fun decryptBlockV3(encKey: ByteArray, salt: ByteArray, ciphertext: ByteArray): ByteArray {
        require(salt.size == 16) { "salt must be 16 bytes" }
        val blockKey = deriveBlockKey(encKey, salt)
        val cipher = V3StreamCipher(blockKey)
        val decrypted = cipher.encryptDecrypt(ciphertext)
        return decompressGzip(decrypted)
    }

    // -------------------------------------------------------------------------
    // Orbital Ring Content Transformations
    // -------------------------------------------------------------------------

    fun pruneHelperWords(text: String): String {
        val words = text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        return words.filter { word ->
            val clean = word.filter { it.isLetterOrDigit() }
            val lower = clean.lowercase()
            !STOP_WORDS.contains(lower) || clean.all { it.isDigit() }
        }.joinToString(" ")
    }

    fun deepSummary(text: String): String {
        val trimmed = text.trim()
        val utf8 = trimmed.toByteArray(Charsets.UTF_8)
        if (utf8.size <= 50) {
            return "[INT2 Deep Summary]: $trimmed"
        }
        var end = 50
        while (end > 0 && (utf8[end].toInt() and 0xC0) == 0x80) {
            end--
        }
        val prefix = String(utf8, 0, end, Charsets.UTF_8)
        return "[INT2 Deep Summary]: $prefix..."
    }

    // -------------------------------------------------------------------------
    // Binary Envelope Reading / Verification / Atomic Writing
    // -------------------------------------------------------------------------

    private data class ParsedEnvelopeHeader(
        val isV4: Boolean,
        val headerLen: Int,
        val header: AifHeader
    )

    private fun readAndVerifyEnvelopeHeader(raf: RandomAccessFile, keys: AifDerivedKeys): ParsedEnvelopeHeader {
        if (raf.length() < FIXED_PREAMBLE_BYTES) {
            throw AifFormatException("File too short to be an AIF binary (${raf.length()} bytes)")
        }
        raf.seek(0L)
        val magic = ByteArray(4)
        raf.readFully(magic)
        val isV4 = magic.contentEquals(MAGIC_V4)
        val isV3 = magic.contentEquals(MAGIC_V3)
        if (!isV4 && !isV3) {
            throw AifFormatException("Unsupported AIF magic: ${magic.joinToString("") { "%02x".format(it) }}")
        }

        val lenBytes = ByteArray(4)
        raf.readFully(lenBytes)
        val headerLenLong = ByteBuffer.wrap(lenBytes).order(ByteOrder.BIG_ENDIAN).int.toLong() and 0xFFFFFFFFL
        if (headerLenLong <= 0L || headerLenLong > MAX_HEADER_BYTES || FIXED_PREAMBLE_BYTES + headerLenLong > raf.length()) {
            throw AifFormatException("Invalid AIF header length: $headerLenLong")
        }
        val headerLen = headerLenLong.toInt()

        val headerMac = ByteArray(32)
        raf.readFully(headerMac)

        val headerJsonBytes = ByteArray(headerLen)
        raf.readFully(headerJsonBytes)

        val computedHeaderMac = computeHmac(keys.macKey, headerJsonBytes)
        if (!constantTimeEquals(computedHeaderMac, headerMac)) {
            throw AifIntegrityException("Header HMAC verification failed: tampered header or invalid key")
        }

        val header = try {
            aifJson.decodeFromString<AifHeader>(headerJsonBytes.toString(Charsets.UTF_8))
        } catch (e: Exception) {
            throw AifFormatException("Invalid AIF header JSON: ${e.message}", e)
        }

        return ParsedEnvelopeHeader(isV4 = isV4, headerLen = headerLen, header = header)
    }

    private fun readAndVerifyBlockFromRaf(
        raf: RandomAccessFile,
        envelope: ParsedEnvelopeHeader,
        blockId: String,
        entry: AifBlockEntry,
        keys: AifDerivedKeys
    ): JsonElement {
        if (entry.offset < 0 || entry.size < 0 || entry.size > Int.MAX_VALUE) {
            throw AifFormatException("Invalid block bounds for '$blockId': offset=${entry.offset}, size=${entry.size}")
        }
        val payloadStart = FIXED_PREAMBLE_BYTES.toLong() + envelope.headerLen.toLong()
        val blockStart = payloadStart + entry.offset
        if (blockStart + entry.size > raf.length()) {
            throw AifFormatException("Block '$blockId' exceeds file bounds")
        }

        raf.seek(blockStart)
        val ciphertext = ByteArray(entry.size.toInt())
        raf.readFully(ciphertext)

        val saltBytes = try {
            hexToBytes(entry.salt)
        } catch (e: IllegalArgumentException) {
            throw AifIntegrityException("Invalid salt hex for block '$blockId'", e)
        }
        if (saltBytes.size != 16) {
            throw AifIntegrityException("Invalid salt size for block '$blockId': ${saltBytes.size}")
        }

        val expectedMac = try {
            hexToBytes(entry.macTag)
        } catch (e: IllegalArgumentException) {
            throw AifIntegrityException("Invalid mac_tag hex for block '$blockId'", e)
        }

        val computedMac = computeHmac(keys.macKey, saltBytes, ciphertext)
        if (!constantTimeEquals(computedMac, expectedMac)) {
            throw AifIntegrityException("Block '$blockId' HMAC validation failed: tampered ciphertext or wrong key")
        }

        val plaintext = try {
            if (envelope.isV4) {
                decryptBlockV4(keys.encKey, saltBytes, ciphertext)
            } else {
                decryptBlockV3(keys.encKey, saltBytes, ciphertext)
            }
        } catch (e: Exception) {
            throw AifFormatException("Failed to decrypt/decompress block '$blockId': ${e.message}", e)
        }

        return try {
            aifJson.parseToJsonElement(plaintext.toString(Charsets.UTF_8))
        } catch (e: Exception) {
            throw AifFormatException("Invalid JSON payload in block '$blockId': ${e.message}", e)
        }
    }

    fun readHeader(file: File, keys: AifDerivedKeys): AifHeader {
        RandomAccessFile(file, "r").use { raf ->
            return readAndVerifyEnvelopeHeader(raf, keys).header
        }
    }

    fun readBlock(file: File, blockId: String, keys: AifDerivedKeys): Pair<JsonElement, AifBlockEntry> {
        RandomAccessFile(file, "r").use { raf ->
            val envelope = readAndVerifyEnvelopeHeader(raf, keys)
            val entry = envelope.header.blockIndexMap[blockId]
                ?: throw AifNotFoundException("Block '$blockId' not found in ${file.name}")
            val payload = readAndVerifyBlockFromRaf(raf, envelope, blockId, entry, keys)
            return payload to entry
        }
    }

    fun readAllBlocks(
        file: File,
        keys: AifDerivedKeys
    ): Pair<AifHeader, LinkedHashMap<String, Pair<JsonElement, AifBlockEntry>>> {
        RandomAccessFile(file, "r").use { raf ->
            val envelope = readAndVerifyEnvelopeHeader(raf, keys)
            val result = LinkedHashMap<String, Pair<JsonElement, AifBlockEntry>>()
            for ((blockId, entry) in envelope.header.blockIndexMap.toSortedMap()) {
                val payload = readAndVerifyBlockFromRaf(raf, envelope, blockId, entry, keys)
                result[blockId] = payload to entry
            }
            return envelope.header to result
        }
    }

    fun readAllDecryptedBlocks(file: File, keys: AifDerivedKeys): Pair<AifHeader, List<AifDecryptedBlock>> {
        val (header, blockMap) = readAllBlocks(file, keys)
        val items = blockMap.map { (id, pair) ->
            val (payload, entry) = pair
            AifDecryptedBlock(
                blockId = id,
                entry = entry,
                payload = payload,
                textPreview = extractBlockText(payload, entry)
            )
        }.sortedByDescending { it.entry.timestamp }
        return header to items
    }

    /**
     * Atomically serializes and writes a complete AIF v4.1 file via `<file>.tmp` + rename.
     */
    fun writeFileV4(
        file: File,
        header: AifHeader,
        blocks: Map<String, Pair<JsonElement, AifBlockEntry>>,
        keys: AifDerivedKeys
    ): Int {
        val payloadStream = ByteArrayOutputStream()
        val newBlockMap = TreeMap<String, AifBlockEntry>()

        for ((blockId, pair) in blocks.toSortedMap()) {
            val (payload, entry) = pair
            val valBytes = aifJson.encodeToString(payload).toByteArray(Charsets.UTF_8)
            val (ciphertext, salt) = encryptBlockV4(keys.encKey, valBytes)
            val blockMac = computeHmac(keys.macKey, salt, ciphertext)

            val offset = payloadStream.size().toLong()
            payloadStream.write(ciphertext)

            newBlockMap[blockId] = entry.copy(
                offset = offset,
                size = ciphertext.size.toLong(),
                salt = bytesToHex(salt),
                macTag = bytesToHex(blockMac)
            )
        }

        val updatedHeader = header.copy(
            formatVersion = "AIF_V4",
            blockIndexMap = newBlockMap
        )
        val headerJsonBytes = aifJson.encodeToString(updatedHeader).toByteArray(Charsets.UTF_8)
        val headerMac = computeHmac(keys.macKey, headerJsonBytes)
        val headerLenBytes = ByteBuffer.allocate(4)
            .order(ByteOrder.BIG_ENDIAN)
            .putInt(headerJsonBytes.size)
            .array()

        val payloadBytes = payloadStream.toByteArray()
        val totalLen = FIXED_PREAMBLE_BYTES + headerJsonBytes.size + payloadBytes.size

        val parent = file.absoluteFile.parentFile
        if (parent != null && !parent.exists()) {
            parent.mkdirs()
        }
        val tmpFile = File(parent, ".${file.name}.${System.nanoTime()}.tmp")
        try {
            tmpFile.outputStream().use { out ->
                out.write(MAGIC_V4)
                out.write(headerLenBytes)
                out.write(headerMac)
                out.write(headerJsonBytes)
                out.write(payloadBytes)
                out.fd.sync()
            }
            moveAtomically(tmpFile, file)
        } catch (e: Exception) {
            tmpFile.delete()
            throw e
        }

        return totalLen
    }

    /**
     * Appends a new note block (creating the `.ai` file if missing) and commits atomically.
     */
    fun appendNote(
        file: File,
        text: String,
        importance: Double,
        keys: AifDerivedKeys,
        projectId: String = file.nameWithoutExtension.ifBlank { "oorty_mobile" },
        modelId: String = "oorty-android",
        topicTags: List<String> = emptyList(),
        summary: String? = null,
        applyRingCompression: Boolean = true
    ): AifBlockEntry {
        val clampedImportance = importance.coerceIn(0.0, 1.0)
        val ring = OrbitalRing.fromImportance(clampedImportance)
        val nowMillis = System.currentTimeMillis()
        val nowEpochSeconds = nowMillis / 1000L

        val (header, blocks) = if (file.exists() && file.length() > 0L) {
            readAllBlocks(file, keys)
        } else {
            val createdMeta = buildJsonObject {
                put("created_at", JsonPrimitive(Instant.now().toString()))
            }
            AifHeader(
                formatVersion = "AIF_V4",
                projectId = projectId,
                modelId = modelId,
                globalMetadata = createdMeta
            ) to LinkedHashMap()
        }

        val blockIndex = blocks.size
        val blockId = "note_${nowMillis}_$blockIndex"

        val storedText = if (applyRingCompression) {
            when (ring) {
                OrbitalRing.INT16_CORE -> text
                OrbitalRing.INT8_RING -> pruneHelperWords(text)
                OrbitalRing.INT2_CRUST -> deepSummary(text)
            }
        } else {
            text
        }

        val summaryText = summary?.takeIf { it.isNotBlank() } ?: text.trim().take(120)
        val entryMeta = buildJsonObject {
            put("summary", JsonPrimitive(summaryText))
        }
        val payload = buildJsonObject {
            put("text", JsonPrimitive(storedText))
            put("timestamp", JsonPrimitive(nowEpochSeconds))
        }
        val entry = AifBlockEntry(
            ring = ring,
            offset = 0L,
            size = 0L,
            salt = "",
            macTag = "",
            importance = clampedImportance,
            timestamp = nowEpochSeconds,
            topicTags = topicTags.filter { it.isNotBlank() },
            metadata = entryMeta
        )

        blocks[blockId] = payload to entry
        writeFileV4(file, header, blocks, keys)
        return readHeader(file, keys).blockIndexMap[blockId] ?: entry
    }

    fun reweightBlock(
        file: File,
        blockId: String,
        newImportance: Double,
        keys: AifDerivedKeys
    ) {
        val (header, blocks) = readAllBlocks(file, keys)
        val existing = blocks[blockId]
            ?: throw AifNotFoundException("Block '$blockId' not found")
        val clamped = newImportance.coerceIn(0.0, 1.0)
        val newRing = OrbitalRing.fromImportance(clamped)

        var payload = existing.first
        val existingText = extractPlainTextOnly(payload)
        if (existingText != null) {
            val transformed = when (newRing) {
                OrbitalRing.INT16_CORE -> existingText
                OrbitalRing.INT8_RING -> pruneHelperWords(existingText)
                OrbitalRing.INT2_CRUST -> deepSummary(existingText)
            }
            payload = buildJsonObject {
                payload.jsonObject.forEach { (k, v) ->
                    if (k != "text") put(k, v)
                }
                put("text", JsonPrimitive(transformed))
            }
        }

        val updatedEntry = existing.second.copy(
            importance = clamped,
            ring = newRing
        )
        blocks[blockId] = payload to updatedEntry
        writeFileV4(file, header, blocks, keys)
    }

    fun optimizeFile(
        file: File,
        keys: AifDerivedKeys,
        delta: Double,
        activeKeywords: List<String>
    ): Boolean {
        val (header, blocks) = readAllBlocks(file, keys)
        var anyChanged = false
        val lowerKeywords = activeKeywords.map { it.lowercase() }.filter { it.isNotBlank() }

        for ((blockId, pair) in blocks.entries.toList()) {
            var payload = pair.first
            var entry = pair.second
            val text = extractPlainTextOnly(payload).orEmpty()
            val textLower = text.lowercase()

            val matches = lowerKeywords.count { textLower.contains(it) }
            val oldScore = entry.importance
            val newScore = if (matches > 0) {
                (oldScore + 0.25 * matches).coerceAtMost(1.0)
            } else {
                (oldScore - delta).coerceAtLeast(0.0)
            }

            val oldRing = entry.ring
            val newRing = OrbitalRing.fromImportance(newScore)

            if (kotlin.math.abs(oldScore - newScore) > 0.001 || oldRing != newRing) {
                anyChanged = true
                val transformed = when (newRing) {
                    OrbitalRing.INT16_CORE -> text
                    OrbitalRing.INT8_RING -> pruneHelperWords(text)
                    OrbitalRing.INT2_CRUST -> deepSummary(text)
                }
                payload = buildJsonObject {
                    (payload as? JsonObject)?.forEach { (k, v) ->
                        if (k != "text") put(k, v)
                    }
                    put("text", JsonPrimitive(transformed))
                }
                entry = entry.copy(importance = newScore, ring = newRing)
                blocks[blockId] = payload to entry
            }
        }

        val links = header.graphLinks.toMutableList()
        val ids = blocks.keys.toList()
        for (i in 1 until ids.size) {
            val src = ids[i]
            val tgt = ids[i - 1]
            if (links.none { it.source == src && it.target == tgt }) {
                links.add(AifGraphLink(source = src, target = tgt, relationship = "temporal_predecessor"))
                anyChanged = true
            }
        }

        writeFileV4(file, header.copy(graphLinks = links), blocks, keys)
        return anyChanged
    }

    fun inspectFile(file: File, keys: AifDerivedKeys): AifInspectionSummary {
        return try {
            val header = readHeader(file, keys)
            val entries = header.blockIndexMap.values
            AifInspectionSummary(
                filePath = file.absolutePath,
                fileName = file.name,
                fileSizeBytes = file.length(),
                formatVersion = header.formatVersion,
                projectId = header.projectId,
                modelId = header.modelId,
                totalBlocks = entries.size,
                coreCount = entries.count { it.ring == OrbitalRing.INT16_CORE },
                ringCount = entries.count { it.ring == OrbitalRing.INT8_RING },
                crustCount = entries.count { it.ring == OrbitalRing.INT2_CRUST },
                graphLinkCount = header.graphLinks.size,
                verified = true,
                header = header
            )
        } catch (e: Exception) {
            AifInspectionSummary(
                filePath = file.absolutePath,
                fileName = file.name,
                fileSizeBytes = file.length(),
                verified = false,
                errorMessage = e.message ?: e::class.java.simpleName
            )
        }
    }

    fun search(files: List<File>, query: String, keys: AifDerivedKeys, limit: Int = 25): List<AifSearchHit> {
        val terms = query.lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }
        val hits = mutableListOf<AifSearchHit>()
        for (file in files) {
            if (!file.isFile) continue
            val (_, blocks) = runCatching { readAllBlocks(file, keys) }.getOrNull() ?: continue
            for ((blockId, pair) in blocks) {
                val (payload, entry) = pair
                val summary = (entry.metadata as? JsonObject)?.get("summary")?.jsonPrimitive?.contentOrNull.orEmpty()
                val text = extractBlockText(payload, entry)
                val haystack = "$blockId $summary $text ${entry.topicTags.joinToString(" ")}".lowercase()
                val matchCount = if (terms.isEmpty()) 1 else terms.count { haystack.contains(it) }
                if (matchCount > 0) {
                    val ringBoost = when (entry.ring) {
                        OrbitalRing.INT16_CORE -> 0.4
                        OrbitalRing.INT8_RING -> 0.2
                        OrbitalRing.INT2_CRUST -> 0.05
                    }
                    val score = matchCount.toDouble() + entry.importance + ringBoost
                    hits.add(
                        AifSearchHit(
                            filePath = file.absolutePath,
                            blockId = blockId,
                            ring = entry.ring,
                            importance = entry.importance,
                            timestamp = entry.timestamp,
                            topicTags = entry.topicTags,
                            summary = summary,
                            text = text,
                            score = score
                        )
                    )
                }
            }
        }
        return hits.sortedWith(compareByDescending<AifSearchHit> { it.score }.thenByDescending { it.timestamp }).take(limit)
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    fun extractBlockText(payload: JsonElement, entry: AifBlockEntry): String {
        val obj = payload as? JsonObject
        val text = obj?.get("text")?.jsonPrimitive?.contentOrNull
        if (!text.isNullOrBlank()) return text
        val summary = (entry.metadata as? JsonObject)?.get("summary")?.jsonPrimitive?.contentOrNull
        if (!summary.isNullOrBlank()) return summary
        return payload.toString()
    }

    private fun extractPlainTextOnly(payload: JsonElement): String? {
        return (payload as? JsonObject)?.get("text")?.jsonPrimitive?.contentOrNull
    }

    private fun sha256(first: ByteArray, second: ByteArray): ByteArray {
        val digest = MessageDigest.getInstance("SHA-256")
        digest.update(first)
        digest.update(second)
        return digest.digest()
    }

    private fun randomSalt16(): ByteArray = ByteArray(16).also { secureRandom.nextBytes(it) }

    private fun leBytesToInt(bytes: ByteArray, offset: Int): Int {
        return (bytes[offset].toInt() and 0xFF) or
            ((bytes[offset + 1].toInt() and 0xFF) shl 8) or
            ((bytes[offset + 2].toInt() and 0xFF) shl 16) or
            ((bytes[offset + 3].toInt() and 0xFF) shl 24)
    }

    private fun intToLeBytes(value: Int, out: ByteArray, offset: Int) {
        out[offset] = (value and 0xFF).toByte()
        out[offset + 1] = ((value ushr 8) and 0xFF).toByte()
        out[offset + 2] = ((value ushr 16) and 0xFF).toByte()
        out[offset + 3] = ((value ushr 24) and 0xFF).toByte()
    }

    private fun moveAtomically(tmpFile: File, targetFile: File) {
        try {
            Files.move(
                tmpFile.toPath(),
                targetFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
                StandardCopyOption.ATOMIC_MOVE
            )
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(
                tmpFile.toPath(),
                targetFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING
            )
        }
    }

    fun hexToBytes(hex: String): ByteArray {
        val clean = hex.trim()
        require(clean.length % 2 == 0) { "Hex string must have even length" }
        return ByteArray(clean.length / 2) { idx ->
            val hi = Character.digit(clean[idx * 2], 16)
            val lo = Character.digit(clean[idx * 2 + 1], 16)
            require(hi >= 0 && lo >= 0) { "Invalid hex character in '$clean'" }
            ((hi shl 4) or lo).toByte()
        }
    }

    fun bytesToHex(bytes: ByteArray): String {
        val hexChars = "0123456789abcdef"
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            val v = b.toInt() and 0xFF
            sb.append(hexChars[v ushr 4])
            sb.append(hexChars[v and 0x0F])
        }
        return sb.toString()
    }
}

/**
 * Hardware-backed Android Keystore manager for the 32-byte `aif_device.key` master key.
 * Uses a dedicated SharedPreferences namespace (`oorty_aif_secrets`) by default so
 * settings/API-key writes never overwrite the AIF device key.
 */
class DeviceAifKeyStore(
    private val secretStore: SecretStore,
    private val storageKey: String = DEFAULT_STORAGE_KEY
) {
    constructor(context: Context) : this(
        secretStore = AndroidKeystoreSecretStore(context.applicationContext, prefsName = AIF_SECRET_PREFS_NAME)
    )

    fun getDeviceKeyOrNull(): ByteArray? {
        val hex = secretStore.read()[storageKey] ?: return null
        val bytes = runCatching { AifV4Store.hexToBytes(hex) }.getOrNull() ?: return null
        return bytes.takeIf { it.size == 32 }
    }

    @Synchronized
    fun loadOrCreateDeviceKey(): ByteArray {
        getDeviceKeyOrNull()?.let { return it }
        val generated = ByteArray(32).also { SecureRandom().nextBytes(it) }
        persistKey(generated)
        return generated
    }

    @Synchronized
    fun importKeyHex(hex: String): ByteArray {
        val bytes = AifV4Store.hexToBytes(hex)
        require(bytes.size == 32) { "AIF device key must be 32 bytes (64 hex chars), got ${bytes.size} bytes" }
        persistKey(bytes)
        return bytes
    }

    fun exportKeyHex(): String = AifV4Store.bytesToHex(loadOrCreateDeviceKey())

    fun loadDerivedKeys(): AifDerivedKeys = AifV4Store.deriveKeys(loadOrCreateDeviceKey())

    private fun persistKey(keyBytes: ByteArray) {
        val current = runCatching { secretStore.read().toMutableMap() }.getOrElse { mutableMapOf() }
        current[storageKey] = AifV4Store.bytesToHex(keyBytes)
        secretStore.write(current)
    }

    companion object {
        const val AIF_SECRET_PREFS_NAME = "oorty_aif_secrets"
        const val DEFAULT_STORAGE_KEY = "aif_device.key"
    }
}
