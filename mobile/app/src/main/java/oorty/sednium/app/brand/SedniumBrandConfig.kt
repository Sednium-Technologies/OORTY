package oorty.sednium.app.brand

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

data class OortyDeepLink(
    val scheme: String,
    val host: String,
    val path: String,
    val queryParams: Map<String, String>,
    val originalUrl: String
) {
    val isLegacyScheme: Boolean get() = scheme != SedniumBrandConfig.PRIMARY_SCHEME
}

object SedniumBrandConfig {
    const val PRIMARY_SCHEME = "oorty"
    val ACCEPTED_SCHEMES = setOf("oorty", "zcode")
    const val DEFAULT_GITHUB_REPO = "Sednium-Technologies/OORTY"
    const val DEFAULT_RELEASE_SIGNER_SHA256 = "76565b8bc7dcdc6676802a5a7f67f57a061ab85eef9043c89745f176028c8b69"
    const val GITHUB_REPO_URL = "https://github.com/$DEFAULT_GITHUB_REPO"
    const val APP_DISPLAY_NAME = "Oorty Android"
    const val SUPPORT_EMAIL = "support@sednium.com"
    const val USER_AGENT = "Oorty/3.5 (Android)"
    const val ROSETTE_DEFAULT_BASE_URL = "https://rosette.sednium.com"

    private val REPO_SLUG_REGEX = Regex("^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$")

    fun isValidRepoSlug(repoSlug: String): Boolean = REPO_SLUG_REGEX.matches(repoSlug.trim())

    fun normalizeRepoSlug(repoSlug: String): String =
        repoSlug.trim().takeIf { REPO_SLUG_REGEX.matches(it) } ?: DEFAULT_GITHUB_REPO
    private val BEARER_REGEX = Regex("(?i)\\bBearer\\s+[A-Za-z0-9._\\-+/=]{6,}")
    private val SK_KEY_REGEX = Regex("\\bsk-[A-Za-z0-9._-]{6,}")
    private val PROVIDER_TOKEN_REGEX = Regex(
        "\\b(?:AIza[0-9A-Za-z_-]{16,}|gsk_[A-Za-z0-9_-]{10,}|xai-[A-Za-z0-9_-]{10,}|nvapi-[A-Za-z0-9_-]{10,}|gh[po]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})"
    )
    private val KV_SECRET_REGEX = Regex(
        "(?i)\\b(api[_-]?key|x-api-key|x-rocky-scoped-key|x-rocky-keys|authorization|auth[_-]?token|access[_-]?token|refresh[_-]?token|secret|password)\\s*([:=])\\s*[\"']?([^\\s\"',;\\n]+)[\"']?"
    )

    private const val MAX_LOG_CHARS = 3500

    fun redactSecrets(input: String): String {
        if (input.isEmpty()) return input
        var out = BEARER_REGEX.replace(input, "Bearer [REDACTED]")
        out = SK_KEY_REGEX.replace(out, "[REDACTED_KEY]")
        out = PROVIDER_TOKEN_REGEX.replace(out, "[REDACTED_KEY]")
        out = KV_SECRET_REGEX.replace(out) { match ->
            val key = match.groupValues[1]
            val sep = match.groupValues[2]
            val value = match.groupValues[3]
            if (value.equals("Bearer", ignoreCase = true) || value.startsWith("[REDACTED")) match.value else "$key$sep[REDACTED]"
        }
        return out
    }

    fun buildGitHubIssueUrl(
        repoSlug: String = DEFAULT_GITHUB_REPO,
        appVersion: String = "",
        deviceSummary: String = "",
        errorSummary: String = "",
        redactedLogs: String = ""
    ): String {
        val cleanRepo = repoSlug.trim().takeIf { REPO_SLUG_REGEX.matches(it) } ?: DEFAULT_GITHUB_REPO
        val safeSummary = redactSecrets(errorSummary.trim())
        val firstLine = safeSummary.lineSequence().firstOrNull { it.isNotBlank() }?.take(80)
        val title = if (firstLine != null) "[Bug]: $firstLine" else "[Bug]: Oorty Android issue report"
        val body = buildDiagnosticsBody(
            appVersion = appVersion,
            deviceSummary = deviceSummary,
            errorSummary = safeSummary,
            redactedLogs = redactedLogs
        )
        return "https://github.com/$cleanRepo/issues/new?title=${urlEncode(title)}&body=${urlEncode(body)}"
    }

    fun buildSupportMailtoUri(
        appVersion: String = "",
        deviceSummary: String = "",
        errorSummary: String = "",
        redactedLogs: String = "",
        subject: String = "Oorty Android Issue Report"
    ): String {
        val safeSubject = redactSecrets(subject.trim().ifBlank { "Oorty Android Issue Report" })
        val safeSummary = redactSecrets(errorSummary.trim())
        val body = buildDiagnosticsBody(
            appVersion = appVersion,
            deviceSummary = deviceSummary,
            errorSummary = safeSummary,
            redactedLogs = redactedLogs
        )
        return "mailto:$SUPPORT_EMAIL?subject=${urlEncode(safeSubject)}&body=${urlEncode(body)}"
    }

    fun parseOortyDeepLink(rawUrl: String): OortyDeepLink? {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return null

        val uri = runCatching { URI(trimmed) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme !in ACCEPTED_SCHEMES) return null

        val host = uri.host?.lowercase().orEmpty()
        val path = uri.path.orEmpty()
        val queryParams = parseQueryParams(uri.rawQuery)

        return OortyDeepLink(
            scheme = scheme,
            host = host,
            path = path,
            queryParams = queryParams,
            originalUrl = trimmed
        )
    }

    private fun buildDiagnosticsBody(
        appVersion: String,
        deviceSummary: String,
        errorSummary: String,
        redactedLogs: String
    ): String {
        val safeVersion = redactSecrets(appVersion.trim()).ifBlank { "Unknown" }
        val safeDevice = redactSecrets(deviceSummary.trim()).ifBlank { "Unknown" }
        val safeLogs = redactSecrets(redactedLogs.trim()).take(MAX_LOG_CHARS)

        return buildString {
            appendLine("## Environment")
            appendLine("- App Version: $safeVersion")
            appendLine("- Device: $safeDevice")
            appendLine("- User-Agent: $USER_AGENT")
            appendLine()
            appendLine("## Summary")
            appendLine(errorSummary.ifBlank { "Describe the issue here." })
            if (safeLogs.isNotEmpty()) {
                appendLine()
                appendLine("## Redacted Diagnostics")
                appendLine("```")
                appendLine(safeLogs)
                appendLine("```")
            }
        }.trimEnd()
    }

    private fun parseQueryParams(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrBlank()) return emptyMap()
        return rawQuery.split('&')
            .filter { it.isNotEmpty() }
            .associate { pair ->
                val idx = pair.indexOf('=')
                if (idx >= 0) {
                    urlDecode(pair.substring(0, idx)) to urlDecode(pair.substring(idx + 1))
                } else {
                    urlDecode(pair) to ""
                }
            }
    }

    private fun urlEncode(value: String): String =
        URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")

    private fun urlDecode(value: String): String =
        runCatching { URLDecoder.decode(value, StandardCharsets.UTF_8.name()) }.getOrDefault(value)
}
