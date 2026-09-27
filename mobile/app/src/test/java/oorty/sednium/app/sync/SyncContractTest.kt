package oorty.sednium.app.sync

import java.security.MessageDigest
import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.SerializationException
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncContractTest {
    private val json = SyncJson

    private val validManifest = OortyDeviceMigrationManifest(
        protocol = OORTY_DEVICE_MIGRATION_PROTOCOL,
        protocolVersion = 1,
        transferId = "00000000-0000-4000-8000-000000000001",
        direction = OortyDeviceMigrationDirection.PC_TO_ANDROID,
        source = OortyDeviceMigrationDevice("pc-test-device", "1.0.0"),
        target = OortyDeviceMigrationDevice("android-test-device", "1.0.0"),
        createdAt = "2026-09-24T10:00:00.000Z",
        sections = listOf(
            OortyDeviceMigrationSectionDescriptor(
                sectionId = OortyDeviceMigrationSectionId.CHATS,
                recordCount = 1,
                plaintextBytes = 128,
                sha256 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
            )
        ),
        exclusions = OortyDeviceMigrationExclusions(),
        conflictPolicy = OortyDeviceMigrationConflictPolicy()
    )

    @Test
    fun canonicalJsonSortsKeysAndHashesUtf8() {
        val value = json.parseToJsonElement(
            """{"z":"值","nested":{"b":2,"a":1},"arr":[true,null,"é"],"a":1}"""
        )
        assertEquals(
            "{\"a\":1,\"arr\":[true,null,\"é\"],\"nested\":{\"a\":1,\"b\":2},\"z\":\"值\"}",
            CanonicalJson.canonicalize(value)
        )
        assertEquals(
            "21c2000e44be920c9eb6dbe2b4ffb674fe9d60bd4a5552fb06e424745474eec5",
            CanonicalJson.sha256(value)
        )
    }

    @Test
    fun strictJsonRejectsUnknownFieldsAndUnknownVersion() {
        val encoded = json.instance.encodeToString(OortyDeviceMigrationManifest.serializer(), validManifest)
        assertThrows(SerializationException::class.java) {
            json.instance.decodeFromString(
                OortyDeviceMigrationManifest.serializer(),
                encoded.replaceFirst("{", "{\"transportToken\":\"must-not-be-accepted\":")
            )
        }
        val wrongVersion = json.instance.decodeFromString(
            OortyDeviceMigrationManifest.serializer(),
            encoded.replace("\"protocolVersion\":1", "\"protocolVersion\":2")
        )
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateManifest(wrongVersion)
        }
    }

    @Test
    fun portableChatAndSettingsAreStrictAllowlists() {
        val chat = OortyPortableChatProjection(
            conversationId = "00000000-0000-4000-8000-000000000002",
            title = "Portable",
            createdAt = "2026-09-24T10:00:00.000Z",
            updatedAt = "2026-09-24T10:01:00.000Z",
            messages = listOf(
                OortyPortableChatMessage(
                    messageId = "00000000-0000-4000-8000-000000000003",
                    conversationId = "00000000-0000-4000-8000-000000000002",
                    sequence = 0,
                    role = OortyPortableRole.USER,
                    text = "héllo 😀",
                    createdAt = "2026-09-24T10:00:00.000Z"
                )
            )
        )
        OortyMigrationContract.validateChat(chat)
        val withRuntimeField = json.instance.encodeToString(OortyPortableChatMessage.serializer(), chat.messages.first())
            .replaceFirst("{", "{\"toolCalls\":[],\"runtimeState\":\"busy\":")
        assertThrows(SerializationException::class.java) {
            json.instance.decodeFromString(OortyPortableChatMessage.serializer(), withRuntimeField)
        }
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateChat(
                chat.copy(messages = listOf(chat.messages.first().copy(sequence = -1)))
            )
        }
    }

    @Test
    fun consentConflictAndReceiptRecordsKeepV1Invariants() {
        val consent = OortyDeviceMigrationConsent(
            protocol = OORTY_DEVICE_MIGRATION_PROTOCOL,
            protocolVersion = 1,
            transferId = validManifest.transferId,
            sourceDeviceId = validManifest.source.deviceId,
            targetDeviceId = validManifest.target.deviceId,
            manifestSha256 = validManifest.sections.first().sha256,
            selectedSectionIds = listOf(OortyDeviceMigrationSectionId.CHATS),
            apiKeys = OortyApiKeyConsent(
                status = ApiKeyConsentStatus.NOT_REQUESTED,
                providerIds = emptyList()
            ),
            grantedAt = "2026-09-24T10:02:00.000Z",
            expiresAt = "2026-09-24T10:04:00.000Z"
        )
        OortyMigrationContract.validateConsent(consent)
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateConsent(consent.copy(selectedSectionIds = listOf(OortyDeviceMigrationSectionId.CHATS, OortyDeviceMigrationSectionId.CHATS)))
        }

        val conflict = OortyDeviceMigrationConflictRecord(
            conflictId = "00000000-0000-4000-8000-000000000005",
            originDeviceId = validManifest.source.deviceId,
            transferId = validManifest.transferId,
            sectionId = OortyDeviceMigrationSectionId.CHATS,
            recordId = chatRecordId(),
            existingContentHash = hashA(),
            incomingContentHash = hashB(),
            detectedAt = "2026-09-24T10:03:00.000Z",
            resolution = OortyConflictResolution(OortyConflictResolutionStatus.PENDING)
        )
        OortyMigrationContract.validateConflict(conflict)
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateConflict(conflict.copy(incomingContentHash = conflict.existingContentHash))
        }

        val receipt = OortyDeviceMigrationReceiptRecord(
            originDeviceId = validManifest.source.deviceId,
            transferId = validManifest.transferId,
            sectionId = OortyDeviceMigrationSectionId.CHATS,
            recordId = chatRecordId(),
            contentHash = hashB(),
            outcome = OortyReceiptOutcome.CONFLICT_COPY,
            committedAt = "2026-09-24T10:03:01.000Z",
            conflictId = conflict.conflictId
        )
        OortyMigrationContract.validateReceipt(receipt)
    }

    @Test
    fun providerProjectionRejectsCredentialsAndUnsafeEndpoints() {
        val provider = OortyPortableProviderProjection(
            providerId = "openai-compatible",
            displayName = "Example Provider",
            endpointUrl = "https://api.example.test/v1",
            enabled = true,
            models = listOf(OortyPortableProviderModel("example-model", "Example", 128000))
        )
        OortyMigrationContract.validateProvider(provider)
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateProvider(provider.copy(endpointUrl = "https://user:secret@example.test/v1"))
        }
        assertThrows(SerializationException::class.java) {
            json.instance.decodeFromString(
                OortyPortableProviderProjection.serializer(),
                json.instance.encodeToString(OortyPortableProviderProjection.serializer(), provider)
                    .replaceFirst("{", "{\"apiKey\":\"secret\",")
            )
        }
    }

    @Test
    fun cryptoRoundTripAuthenticatesChunkContext() {
        val secret = ByteArray(32) { it.toByte() }
        val context = OortyChunkContext(
            transferId = validManifest.transferId,
            direction = OortyDeviceMigrationDirection.PC_TO_ANDROID,
            sectionId = OortyDeviceMigrationSectionId.CHATS,
            chunkIndex = 0,
            chunkCount = 1,
            manifestSha256 = hashA()
        )
        val nonce = ByteArray(12) { (it + 1).toByte() }
        val sender = OortyDeviceMigrationCrypto(secret)
        val frame = sender.encrypt("portable payload".toByteArray(), context, nonce)
        val receiver = OortyDeviceMigrationCrypto(secret)
        assertArrayEquals("portable payload".toByteArray(), receiver.decrypt(frame, context))

        val tampered = frame.copy(ciphertext = frame.ciphertext.copyOf().also { it[0] = (it[0].toInt() xor 1).toByte() })
        assertThrows(java.security.GeneralSecurityException::class.java) {
            receiver.decrypt(tampered, context)
        }
        assertThrows(java.security.GeneralSecurityException::class.java) {
            receiver.decrypt(frame, context.copy(manifestSha256 = hashB()))
        }
    }

    @Test
    fun cryptoSeparatesDirectionsAndRejectsInvalidFrameBounds() {
        val secret = ByteArray(32) { 7 }
        val nonce = ByteArray(12)
        val pcContext = OortyChunkContext(
            transferId = validManifest.transferId,
            direction = OortyDeviceMigrationDirection.PC_TO_ANDROID,
            sectionId = OortyDeviceMigrationSectionId.CHATS,
            chunkIndex = 0,
            chunkCount = 1,
            manifestSha256 = hashA()
        )
        val androidContext = pcContext.copy(direction = OortyDeviceMigrationDirection.ANDROID_TO_PC)
        val pcFrame = OortyDeviceMigrationCrypto(secret).encrypt(byteArrayOf(1, 2, 3), pcContext, nonce)
        val androidFrame = OortyDeviceMigrationCrypto(secret).encrypt(byteArrayOf(1, 2, 3), androidContext, nonce)
        assertFalse(MessageDigest.isEqual(pcFrame.ciphertext, androidFrame.ciphertext))
        assertThrows(java.security.GeneralSecurityException::class.java) {
            OortyDeviceMigrationCrypto(secret).decrypt(pcFrame, pcContext.copy(direction = OortyDeviceMigrationDirection.ANDROID_TO_PC))
        }
        assertThrows(IllegalArgumentException::class.java) {
            OortyDeviceMigrationCrypto(secret).encrypt(byteArrayOf(1), pcContext.copy(chunkIndex = 1), nonce)
        }
        assertThrows(IllegalArgumentException::class.java) {
            OortyDeviceMigrationCrypto(secret).encrypt(byteArrayOf(1), pcContext, ByteArray(11))
        }
        assertThrows(IllegalArgumentException::class.java) {
            val malformed = OortyDeviceMigrationCrypto.frameToDto(pcFrame)
                .copy(nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(13)))
            OortyMigrationContract.validateFrame(malformed)
        }
    }

    @Test
    fun sectionBoundsAndReservedBlobSectionAreRejected() {
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateManifest(
                validManifest.copy(
                    sections = List(OORTY_DEVICE_MIGRATION_LIMITS.maxTransferableSections + 1) { validManifest.sections.first() }
                )
            )
        }
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateManifest(
                validManifest.copy(
                    sections = listOf(validManifest.sections.first().copy(sectionId = OortyDeviceMigrationSectionId.BLOBS))
                )
            )
        }
        assertThrows(IllegalArgumentException::class.java) {
            OortyMigrationContract.validateManifest(
                validManifest.copy(sections = listOf(validManifest.sections.first().copy(recordCount = OORTY_DEVICE_MIGRATION_LIMITS.maxRecordsPerSection + 1)))
            )
        }
    }

    private fun hashA() = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    private fun hashB() = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    private fun chatRecordId() = "00000000-0000-4000-8000-000000000006"
}
