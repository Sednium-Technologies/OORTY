package oorty.sednium.app.brand

import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.ReleaseChannel
import oorty.sednium.app.model.ReleaseUpdateConfig
import oorty.sednium.app.model.RuntimeEngineKind
import oorty.sednium.app.model.RuntimeInstallReceipt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SedniumBrandConfigTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun constantsMatchSedniumConsolidationSpec() {
        assertEquals("oorty", SedniumBrandConfig.PRIMARY_SCHEME)
        assertEquals(setOf("oorty", "zcode"), SedniumBrandConfig.ACCEPTED_SCHEMES)
        assertEquals("Sednium-Technologies/OORTY", SedniumBrandConfig.DEFAULT_GITHUB_REPO)
        assertEquals("support@sednium.com", SedniumBrandConfig.SUPPORT_EMAIL)
        assertEquals("Oorty/3.5 (Android)", SedniumBrandConfig.USER_AGENT)
        assertEquals("https://rosette.sednium.com", SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL)
    }

    @Test
    fun parseOortyDeepLinkAcceptsPrimaryOortyScheme() {
        val parsed = SedniumBrandConfig.parseOortyDeepLink("oorty://pair/device?code=XYZ-789&host=192.168.1.5")
        assertNotNull(parsed)
        assertEquals("oorty", parsed!!.scheme)
        assertFalse(parsed.isLegacyScheme)
        assertEquals("pair", parsed.host)
        assertEquals("/device", parsed.path)
        assertEquals("XYZ-789", parsed.queryParams["code"])
        assertEquals("192.168.1.5", parsed.queryParams["host"])
    }

    @Test
    fun parseOortyDeepLinkSilentlyAcceptsLegacyZcodeScheme() {
        val parsed = SedniumBrandConfig.parseOortyDeepLink("ZCODE://open/chat?id=42&prompt=hello%20oorty")
        assertNotNull(parsed)
        assertEquals("zcode", parsed!!.scheme)
        assertTrue(parsed.isLegacyScheme)
        assertEquals("open", parsed.host)
        assertEquals("/chat", parsed.path)
        assertEquals("42", parsed.queryParams["id"])
        assertEquals("hello oorty", parsed.queryParams["prompt"])
    }

    @Test
    fun parseOortyDeepLinkRejectsUnsupportedOrBlankUrls() {
        assertNull(SedniumBrandConfig.parseOortyDeepLink(""))
        assertNull(SedniumBrandConfig.parseOortyDeepLink("   "))
        assertNull(SedniumBrandConfig.parseOortyDeepLink("https://sednium.com/app"))
        assertNull(SedniumBrandConfig.parseOortyDeepLink("javascript:alert(1)"))
        assertNull(SedniumBrandConfig.parseOortyDeepLink("not a valid uri"))
    }

    @Test
    fun buildGitHubIssueUrlRedactsSecretsBeforeEncoding() {
        val rawUrl = SedniumBrandConfig.buildGitHubIssueUrl(
            repoSlug = SedniumBrandConfig.DEFAULT_GITHUB_REPO,
            appVersion = "3.5.0 (350)",
            deviceSummary = "Pixel 9 (Android 15)",
            errorSummary = "Crash with sk-proj-supersecret998877 and Bearer eyJhbGciOiJIUzI1NiJ9.abc.def",
            redactedLogs = """
                Authorization: Bearer top_secret_jwt_token_value
                openai=sk-live-1234567890abcdef
                x-rocky-scoped-key: rsk_9988776655
                api_key=my_private_api_key_value
                google=AIzaSyDummySecretKeyValue1234567890
            """.trimIndent()
        )

        assertTrue(rawUrl.startsWith("https://github.com/Sednium-Technologies/OORTY/issues/new?title="))
        val decoded = URLDecoder.decode(rawUrl, StandardCharsets.UTF_8.name())

        assertFalse(decoded.contains("supersecret998877"))
        assertFalse(decoded.contains("eyJhbGciOiJIUzI1NiJ9"))
        assertFalse(decoded.contains("top_secret_jwt_token_value"))
        assertFalse(decoded.contains("1234567890abcdef"))
        assertFalse(decoded.contains("rsk_9988776655"))
        assertFalse(decoded.contains("my_private_api_key_value"))
        assertFalse(decoded.contains("AIzaSyDummySecretKeyValue1234567890"))

        assertTrue(decoded.contains("[REDACTED_KEY]"))
        assertTrue(decoded.contains("Bearer [REDACTED]"))
        assertTrue(decoded.contains("x-rocky-scoped-key:[REDACTED]"))
        assertTrue(decoded.contains("api_key=[REDACTED]"))
    }

    @Test
    fun buildGitHubIssueUrlSupportsValidCustomForkAndRejectsInvalidSlug() {
        val forkUrl = SedniumBrandConfig.buildGitHubIssueUrl(repoSlug = "custom-org/oorty-fork")
        assertTrue(forkUrl.startsWith("https://github.com/custom-org/oorty-fork/issues/new?"))

        val fallbackUrl = SedniumBrandConfig.buildGitHubIssueUrl(repoSlug = "https://evil.example/bad")
        assertTrue(fallbackUrl.startsWith("https://github.com/Sednium-Technologies/OORTY/issues/new?"))
    }

    @Test
    fun buildSupportMailtoUriTargetsSupportEmailAndRedactsSecrets() {
        val mailto = SedniumBrandConfig.buildSupportMailtoUri(
            appVersion = "3.5.0",
            deviceSummary = "TestDevice",
            errorSummary = "Token leak check sk-abc123456789",
            redactedLogs = "Authorization=Bearer secret_bearer_token_123"
        )

        assertTrue(mailto.startsWith("mailto:support@sednium.com?subject="))
        val decoded = URLDecoder.decode(mailto, StandardCharsets.UTF_8.name())
        assertFalse(decoded.contains("abc123456789"))
        assertFalse(decoded.contains("secret_bearer_token_123"))
        assertTrue(decoded.contains("[REDACTED_KEY]"))
        assertTrue(decoded.contains("Bearer [REDACTED]"))
    }

    @Test
    fun appSettingsDeserializesLegacyJsonWithBackwardCompatibleDefaults() {
        val legacyJson = """
            {
              "theme": "DARK",
              "provider": "OPENROUTER",
              "model": "deepseek-v4-flash",
              "temperature": 0.4,
              "leanLocalPrompts": false
            }
        """.trimIndent()

        val decoded = json.decodeFromString<AppSettings>(legacyJson)
        assertEquals(ModelProvider.OPENROUTER, decoded.provider)
        assertEquals("deepseek-v4-flash", decoded.model)
        assertFalse(decoded.leanLocalPrompts)
        assertFalse(decoded.harness2Enabled)
        assertFalse(decoded.allowLocalWorkspaceTools)
        assertEquals(
            ReleaseUpdateConfig(
                repoSlug = "Sednium-Technologies/OORTY",
                channel = ReleaseChannel.STABLE,
                autoCheck = true
            ),
            decoded.updateConfig
        )
        assertEquals("https://rosette.sednium.com", decoded.rosetteBaseUrl)
        assertEquals("", decoded.rosetteScopedKey)
        assertTrue(decoded.runtimeReceipts.isEmpty())

        val emptyDecoded = json.decodeFromString<AppSettings>("{}")
        assertEquals(AppSettings(), emptyDecoded)
    }

    @Test
    fun appSettingsRoundTripsPhase0DomainExtensions() {
        val receipt = RuntimeInstallReceipt(
            engine = RuntimeEngineKind.LLAMA_CPP,
            version = "b4123",
            sha256 = "deadbeefcafebabe",
            installedAtMs = 1700000000000L,
            sourcePackage = "oorty.sednium.runtime.llamacpp",
            active = true
        )
        val original = AppSettings(
            harness2Enabled = true,
            allowLocalWorkspaceTools = true,
            updateConfig = ReleaseUpdateConfig(
                repoSlug = "Sednium-Technologies/OORTY-preview",
                channel = ReleaseChannel.PRERELEASE,
                autoCheck = false
            ),
            rosetteBaseUrl = "https://rosette.sednium.com",
            rosetteScopedKey = "rk_scoped_test",
            runtimeReceipts = mapOf("llama_cpp" to receipt)
        )

        val encoded = json.encodeToString(original)
        val roundTripped = json.decodeFromString<AppSettings>(encoded)
        assertEquals(original, roundTripped)
    }
}
