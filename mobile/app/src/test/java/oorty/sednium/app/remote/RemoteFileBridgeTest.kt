package oorty.sednium.app.remote

import java.io.ByteArrayInputStream
import java.nio.charset.StandardCharsets
import java.util.Base64
import kotlinx.coroutines.test.runTest
import oorty.sednium.app.aif.AifV4Store
import oorty.sednium.app.aif.DeviceAifKeyStore
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ChatSession
import oorty.sednium.app.sync.AndroidMigrationRepository
import oorty.sednium.app.sync.ApiKeyConsentStatus
import oorty.sednium.app.sync.CanonicalJson
import oorty.sednium.app.sync.MigrationLocalStore
import oorty.sednium.app.sync.OortyApiKeyConsent
import oorty.sednium.app.sync.OortyChunkContext
import oorty.sednium.app.sync.OortyDeviceMigrationConsent
import oorty.sednium.app.sync.OortyDeviceMigrationCrypto
import oorty.sednium.app.sync.OortyDeviceMigrationDirection
import oorty.sednium.app.sync.OortyDeviceMigrationSectionId
import oorty.sednium.app.sync.OortyMigrationContract
import oorty.sednium.app.sync.OortyMigrationContractException
import oorty.sednium.app.sync.OortyPortableSecretSection
import oorty.sednium.app.sync.RemoteSyncClient
import oorty.sednium.app.sync.SecretStore
import oorty.sednium.app.sync.SyncJson
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class RemoteFileBridgeTest {

    @Test
    fun sanitizeDownloadFilenameBlocksTraversalSeparatorsAndControlChars() {
        val traversal = sanitizeDownloadFilename("../../etc/passwd")
        assertFalse(traversal.contains(".."))
        assertFalse(traversal.contains("/"))
        assertFalse(traversal.contains("\\"))
        assertEquals("passwd", traversal)

        val windowsTraversal = sanitizeDownloadFilename("..\\..\\Windows\\System32\\cmd.exe")
        assertFalse(windowsTraversal.contains(".."))
        assertFalse(windowsTraversal.contains("\\"))
        assertEquals("cmd.exe", windowsTraversal)

        val controlled = sanitizeDownloadFilename("dir/\u0000bad\r\n..name.txt")
        assertFalse(controlled.contains('\u0000'))
        assertFalse(controlled.contains('\r'))
        assertFalse(controlled.contains('\n'))
        assertFalse(controlled.contains(".."))
        assertEquals("badname.txt", controlled)

        assertEquals("download.bin", sanitizeDownloadFilename("../.."))
        assertEquals("download.bin", sanitizeDownloadFilename("   /  \\  "))
        assertEquals("download.bin", sanitizeDownloadFilename(null))
        assertEquals("notes (final).md", sanitizeDownloadFilename("notes (final).md"))
    }

    @Test
    fun uploadStreamsToLoopbackRequiresSessionCookieAndStreamsPayload() {
        var capturedBody = ""
        var capturedPathAndQuery = ""
        var capturedHeaders: Map<String, String> = emptyMap()
        val proxy = AndroidRemoteLoopbackProxy(
            upstream = RemoteUpstreamTarget.InProcessHandler { req ->
                if (req.method.equals("POST", ignoreCase = true)) {
                    capturedBody = String(req.body, StandardCharsets.UTF_8)
                    capturedPathAndQuery = req.pathAndQuery
                    capturedHeaders = req.headers.entries.associate { (k, v) -> k.lowercase() to v }
                    UpstreamHttpResponse(
                        statusCode = 201,
                        body = """{"ok":true}""".toByteArray(StandardCharsets.UTF_8)
                    )
                } else {
                    UpstreamHttpResponse(
                        statusCode = 200,
                        body = "<html>Remote UI</html>".toByteArray(StandardCharsets.UTF_8)
                    )
                }
            }
        )
        proxy.use {
            val port = proxy.start()

            // Unauthenticated upload with forged cookie fails 401
            val unauth = RemoteFileBridge.uploadStreamsToLoopback(
                streams = listOf(
                    RemoteFileStream("note.txt", "text/plain", 5L) {
                        ByteArrayInputStream("hello".toByteArray(StandardCharsets.UTF_8))
                    }
                ),
                boundPort = port,
                sessionCookie = "forged"
            )
            assertEquals(401, unauth.statusCode)

            // Consume initial nonce to establish session cookie
            val conn = java.net.URL(proxy.initialEntryUrl()).openConnection() as java.net.HttpURLConnection
            assertEquals(200, conn.responseCode)
            val setCookie = conn.getHeaderField("Set-Cookie")!!
            val sessionCookie = setCookie.substringBefore(';')

            val authed = RemoteFileBridge.uploadStreamsToLoopback(
                streams = listOf(
                    RemoteFileStream("../evil/report.txt", "text/plain", 11L) {
                        ByteArrayInputStream("report-data".toByteArray(StandardCharsets.UTF_8))
                    }
                ),
                boundPort = port,
                sessionCookie = sessionCookie
            )
            assertEquals(201, authed.statusCode)
            assertEquals(1, authed.uploadedCount)
            assertEquals("/api/remote/files/upload?path=report.txt", capturedPathAndQuery)
            assertEquals("report.txt", capturedHeaders["x-oorty-file-path"])
            assertTrue(capturedBody.contains("report-data"))
            assertTrue(capturedBody.contains("filename=\"report.txt\""))
            assertFalse(capturedBody.contains(".."))

            // Multi-file upload uses clean multipart/form-data without single-file path header
            val multi = RemoteFileBridge.uploadStreamsToLoopback(
                streams = listOf(
                    RemoteFileStream("../a/one.txt", "text/plain", 3L) {
                        ByteArrayInputStream("one".toByteArray(StandardCharsets.UTF_8))
                    },
                    RemoteFileStream("two.txt", "text/plain", 3L) {
                        ByteArrayInputStream("two".toByteArray(StandardCharsets.UTF_8))
                    }
                ),
                boundPort = port,
                sessionCookie = sessionCookie
            )
            assertEquals(201, multi.statusCode)
            assertEquals(2, multi.uploadedCount)
            assertEquals("/api/remote/files/upload", capturedPathAndQuery)
            assertNull(capturedHeaders["x-oorty-file-path"])
            assertTrue(capturedBody.contains("filename=\"one.txt\""))
            assertTrue(capturedBody.contains("filename=\"two.txt\""))
        }
    }

    @Test
    fun aifDeviceKeySyncIsExcludedWithoutConsentAndEncryptedImportedWithConsent() = runTest {
        val desktopKeyHex = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        val sourceStore = InMemorySecretStore(mutableMapOf("aif_device.key" to desktopKeyHex))
        val targetStore = InMemorySecretStore(mutableMapOf("apiKey.google" to "keep-existing"))

        val sourceKeyStore = DeviceAifKeyStore(sourceStore)
        val targetKeyStore = DeviceAifKeyStore(targetStore)

        val sourceRepo = AndroidMigrationRepository(FakeMigrationStore(), sourceKeyStore)
        val targetRepo = AndroidMigrationRepository(FakeMigrationStore(), targetKeyStore)

        // 1. Export with consent=false excludes aif_device.key
        val excludedExport = sourceRepo.export(includeAifDeviceKey = false)
        assertNull(excludedExport.secrets.aifDeviceKeyHex)

        // Even if secrets payload carries aifDeviceKeyHex, import with consent=false must NOT import it
        val unconsentedImport = excludedExport.copy(
            secrets = OortyPortableSecretSection(aifDeviceKeyHex = desktopKeyHex)
        )
        val noConsentResult = targetRepo.import(
            sections = unconsentedImport,
            includeSecrets = false,
            includeAifDeviceKey = false
        )
        assertFalse(noConsentResult.importedAifDeviceKey)
        assertNull(targetKeyStore.getDeviceKeyOrNull())

        // 2. Export with consent=true includes aif_device.key and E2EE round-trips cleanly
        val consentedExport = sourceRepo.export(includeAifDeviceKey = true)
        assertEquals(desktopKeyHex, consentedExport.secrets.aifDeviceKeyHex)

        val gatedSecrets = RemoteSyncClient.filterSecretSectionForConsent(
            secrets = consentedExport.secrets,
            includeApiKeys = false,
            includeAifDeviceKey = true
        )
        val secretJson = SyncJson.encodeToString(gatedSecrets).toByteArray(StandardCharsets.UTF_8)
        val manifestSha = CanonicalJson.sha256(SyncJson.parseToJsonElement(String(secretJson, StandardCharsets.UTF_8)))
        val invitationSecret = ByteArray(32) { (it + 3).toByte() }
        val context = OortyChunkContext(
            transferId = "00000000-0000-4000-8000-000000000099",
            direction = OortyDeviceMigrationDirection.PC_TO_ANDROID,
            sectionId = OortyDeviceMigrationSectionId.SECRETS_API_KEYS,
            chunkIndex = 0,
            chunkCount = 1,
            manifestSha256 = manifestSha
        )
        val encrypted = OortyDeviceMigrationCrypto(invitationSecret).encrypt(secretJson, context)
        val decryptedBytes = OortyDeviceMigrationCrypto(invitationSecret).decrypt(encrypted, context)
        val decodedSecrets = SyncJson.decodeFromString<OortyPortableSecretSection>(
            String(decryptedBytes, StandardCharsets.UTF_8)
        )

        val consentResult = targetRepo.import(
            sections = consentedExport.copy(secrets = decodedSecrets),
            includeSecrets = false,
            includeAifDeviceKey = true
        )
        assertTrue(consentResult.importedAifDeviceKey)
        assertArrayEquals(AifV4Store.hexToBytes(desktopKeyHex), targetKeyStore.getDeviceKeyOrNull())
        assertEquals("keep-existing", targetStore.read()["apiKey.google"])
    }

    @Test
    fun migrationConsentValidatesAifDeviceKeyOptInInvariants() {
        val baseConsent = OortyDeviceMigrationConsent(
            transferId = "00000000-0000-4000-8000-000000000001",
            sourceDeviceId = "pc-1",
            targetDeviceId = "android-1",
            manifestSha256 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            selectedSectionIds = listOf(OortyDeviceMigrationSectionId.CHATS),
            apiKeys = OortyApiKeyConsent(
                status = ApiKeyConsentStatus.GRANTED,
                providerIds = emptyList(),
                grantedAt = "2026-11-26T10:00:00Z",
                includeAifDeviceKey = true
            ),
            grantedAt = "2026-11-26T10:00:00Z",
            expiresAt = "2026-11-26T10:02:00Z"
        )
        OortyMigrationContract.validateConsent(baseConsent)

        assertThrows(OortyMigrationContractException::class.java) {
            OortyMigrationContract.validateConsent(
                baseConsent.copy(
                    apiKeys = OortyApiKeyConsent(
                        status = ApiKeyConsentStatus.NOT_REQUESTED,
                        includeAifDeviceKey = true
                    )
                )
            )
        }
    }

    private class InMemorySecretStore(
        private val backing: MutableMap<String, String> = mutableMapOf()
    ) : SecretStore {
        override fun read(): Map<String, String> = backing.toMap()
        override fun write(values: Map<String, String>) {
            backing.clear()
            backing.putAll(values)
        }
    }

    private class FakeMigrationStore(
        var settings: AppSettings = AppSettings(),
        var chats: List<ChatSession> = emptyList()
    ) : MigrationLocalStore {
        override suspend fun readSettings(): AppSettings = settings
        override suspend fun readChats(): List<ChatSession> = chats
        override suspend fun writeSettings(settings: AppSettings) {
            this.settings = settings
        }

        override suspend fun writeChats(chats: List<ChatSession>) {
            this.chats = chats
        }
    }
}
