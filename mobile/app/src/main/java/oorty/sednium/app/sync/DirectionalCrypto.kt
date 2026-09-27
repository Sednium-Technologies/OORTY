package oorty.sednium.app.sync

import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

private const val AES_KEY_BYTES = 32
private const val HKDF_HASH = "HmacSHA256"
private const val GCM_TAG_BITS = 128
private const val GCM_TRANSFORMATION = "AES/GCM/NoPadding"

/** 加密 chunk 的协议绑定上下文；任何字段改变都会使认证失败。 */
data class OortyChunkContext(
    val transferId: String,
    val direction: OortyDeviceMigrationDirection,
    val sectionId: OortyDeviceMigrationSectionId,
    val chunkIndex: Int,
    val chunkCount: Int,
    val manifestSha256: String
)

data class OortyEncryptedFrame(
    val context: OortyChunkContext,
    val nonce: ByteArray,
    val ciphertext: ByteArray
) {
    override fun equals(other: Any?): Boolean =
        other is OortyEncryptedFrame &&
            context == other.context &&
            nonce.contentEquals(other.nonce) &&
            ciphertext.contentEquals(other.ciphertext)

    override fun hashCode(): Int =
        31 * (31 * context.hashCode() + nonce.contentHashCode()) + ciphertext.contentHashCode()
}

class OortyDeviceMigrationCrypto(
    invitationSecret: ByteArray,
    private val secureRandom: SecureRandom = SecureRandom()
) {
    private val secret = invitationSecret.copyOf()

    init {
        require(secret.size == AES_KEY_BYTES) { "invitation secret must be 256 bits" }
    }

    fun encrypt(
        plaintext: ByteArray,
        context: OortyChunkContext,
        nonce: ByteArray = ByteArray(OORTY_DEVICE_MIGRATION_LIMITS.nonceBytes).also(secureRandom::nextBytes)
    ): OortyEncryptedFrame {
        validateChunkInput(plaintext, context, nonce)
        val key = deriveDirectionalKey(secret, context.direction, context.transferId)
        val cipher = Cipher.getInstance(GCM_TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(GCM_TAG_BITS, nonce))
        cipher.updateAAD(associatedData(context))
        val ciphertext = cipher.doFinal(plaintext)
        if (ciphertext.size > OORTY_DEVICE_MIGRATION_LIMITS.maxFrameCiphertextBytes) {
            throw IllegalArgumentException("encrypted frame exceeds v1 bound")
        }
        key.fill(0)
        return OortyEncryptedFrame(context, nonce.copyOf(), ciphertext)
    }

    fun decrypt(frame: OortyEncryptedFrame, expectedContext: OortyChunkContext): ByteArray {
        validateChunkInput(frame.ciphertext, expectedContext, frame.nonce, encrypted = true)
        if (frame.context != expectedContext) {
            throw java.security.GeneralSecurityException("frame context does not match")
        }
        val key = deriveDirectionalKey(secret, expectedContext.direction, expectedContext.transferId)
        return try {
            val cipher = Cipher.getInstance(GCM_TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(GCM_TAG_BITS, frame.nonce))
            cipher.updateAAD(associatedData(expectedContext))
            cipher.doFinal(frame.ciphertext)
        } catch (error: GeneralSecurityException) {
            throw error
        } finally {
            key.fill(0)
        }
    }

    fun deriveDirectionalKey(direction: OortyDeviceMigrationDirection, transferId: String): ByteArray =
        deriveDirectionalKey(secret, direction, transferId)

    private fun validateChunkInput(
        bytes: ByteArray,
        context: OortyChunkContext,
        nonce: ByteArray,
        encrypted: Boolean = false
    ) {
        if (context.chunkCount !in 1..OORTY_DEVICE_MIGRATION_LIMITS.maxChunkCount) {
            throw IllegalArgumentException("chunk count is out of bounds")
        }
        if (context.chunkIndex !in 0 until context.chunkCount) {
            throw IllegalArgumentException("chunk index is out of bounds")
        }
        if (nonce.size != OORTY_DEVICE_MIGRATION_LIMITS.nonceBytes) {
            throw IllegalArgumentException("GCM nonce must be 96 bits")
        }
        val max = if (encrypted) OORTY_DEVICE_MIGRATION_LIMITS.maxFrameCiphertextBytes else OORTY_DEVICE_MIGRATION_LIMITS.maxFramePlaintextBytes
        if (bytes.size > max || (encrypted && bytes.size < OORTY_DEVICE_MIGRATION_LIMITS.gcmTagBytes)) {
            throw IllegalArgumentException("frame bytes are out of bounds")
        }
        if (context.manifestSha256.length != 64 || !context.manifestSha256.all { it in "0123456789abcdef" }) {
            throw IllegalArgumentException("manifest hash must be lowercase SHA-256 hex")
        }
        if (context.transferId.isBlank()) throw IllegalArgumentException("transfer id is required")
        if (context.sectionId == OortyDeviceMigrationSectionId.BLOBS || context.sectionId == OortyDeviceMigrationSectionId.MANIFEST) {
            throw IllegalArgumentException("manifest and blobs are not transferable chunk sections")
        }
    }

    private fun associatedData(context: OortyChunkContext): ByteArray {
        val fields = listOf(
            OORTY_DEVICE_MIGRATION_PROTOCOL,
            OORTY_DEVICE_MIGRATION_PROTOCOL_VERSION.toString(),
            "encrypted-section-chunk",
            context.transferId,
            context.direction.wireValue,
            context.sectionId.wireValue,
            context.chunkIndex.toString(),
            context.chunkCount.toString(),
            context.manifestSha256
        )
        return fields.joinToString(separator = "\u0000", postfix = "\u0000").toByteArray(StandardCharsets.UTF_8)
    }

    companion object {
        fun deriveDirectionalKey(
            secret: ByteArray,
            direction: OortyDeviceMigrationDirection,
            transferId: String
        ): ByteArray {
            require(secret.size == AES_KEY_BYTES) { "invitation secret must be 256 bits" }
            require(transferId.isNotBlank()) { "transfer id is required for key derivation" }
            val salt = "oorty-device-migration-v1".toByteArray(StandardCharsets.UTF_8)
            val info = "${direction.wireValue}:$transferId".toByteArray(StandardCharsets.UTF_8)
            val prk = hmac(salt, secret)
            val output = ByteArray(32)
            var previous = ByteArray(0)
            var offset = 0
            var counter = 1
            while (offset < output.size) {
                val input = previous + info + counter.toByte()
                previous = hmac(prk, input)
                val copyLength = minOf(previous.size, output.size - offset)
                previous.copyInto(output, offset, 0, copyLength)
                offset += copyLength
                counter++
            }
            prk.fill(0)
            return output
        }

        fun frameToDto(frame: OortyEncryptedFrame): OortyEncryptedSectionChunk = OortyEncryptedSectionChunk(
            transferId = frame.context.transferId,
            direction = frame.context.direction,
            sectionId = frame.context.sectionId,
            chunkIndex = frame.context.chunkIndex,
            chunkCount = frame.context.chunkCount,
            nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(frame.nonce),
            ciphertext = Base64.getUrlEncoder().withoutPadding().encodeToString(frame.ciphertext)
        )

        fun contextFromDto(dto: OortyEncryptedSectionChunk, manifestSha256: String): OortyChunkContext = OortyChunkContext(
            transferId = dto.transferId,
            direction = dto.direction,
            sectionId = dto.sectionId,
            chunkIndex = dto.chunkIndex,
            chunkCount = dto.chunkCount,
            manifestSha256 = manifestSha256
        )

        private fun hmac(key: ByteArray, data: ByteArray): ByteArray {
            val mac = Mac.getInstance(HKDF_HASH)
            mac.init(SecretKeySpec(key, HKDF_HASH))
            return mac.doFinal(data)
        }
    }
}
