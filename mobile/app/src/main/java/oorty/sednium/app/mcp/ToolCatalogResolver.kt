package oorty.sednium.app.mcp

import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.isLocal

enum class ToolCapability {
    WORKSPACE_FS,
    TERMINAL_PTY,
    DEVICE_HARDWARE,
    MEMORY_AIF,
    EXTERNAL_MCP
}

data class ToolPermissionDecision(
    val permitted: Boolean,
    val capabilities: Set<ToolCapability>,
    val denialReason: String? = null
)

/**
 * Classifies built-in and external MCP tools into [ToolCapability] buckets and
 * enforces the hard local-LLM isolation boundary when
 * `isLocalProvider(provider) && !allowLocalWorkspaceTools`.
 */
object ToolCatalogResolver {

    private val BUILTIN_WORKSPACE_FS_NAMES = setOf(
        "read_file",
        "write_file",
        "list_directory",
        "file_search",
        "delete_file"
    )

    private val BUILTIN_TERMINAL_PTY_NAMES = setOf(
        "run_command"
    )

    private val BUILTIN_MEMORY_AIF_NAMES = setOf(
        "recall_from_vault",
        "aif_recall",
        "aif_note",
        "aif_search"
    )

    private val WORKSPACE_FS_REGEX = Regex(
        """(?:^|[^a-z0-9])(file|files|filesystem|directory|dir|folder|workspace|fs|read_file|write_file|edit_file|delete_file|list_dir|list_directory|file_search|mkdir|rmdir|grep|glob|cat|touch|rename_file|move_file|copy_file)(?:$|[^a-z0-9])"""
    )

    private val TERMINAL_PTY_REGEX = Regex(
        """(?:^|[^a-z0-9])(shell|bash|zsh|sh|terminal|pty|exec|execute|run_command|command|subprocess|cmd|cli|console)(?:$|[^a-z0-9])"""
    )

    fun isLocalProvider(provider: ModelProvider): Boolean = provider.isLocal()

    fun classify(qualifiedTool: QualifiedTool): Set<ToolCapability> {
        val simpleName = normalizeToolName(qualifiedTool.qualifiedName, qualifiedTool.tool.name)
        if (qualifiedTool.serverId == "builtin") {
            return classifyBuiltinName(simpleName)
        }

        val caps = linkedSetOf(ToolCapability.EXTERNAL_MCP)
        val text = buildString {
            append(simpleName)
            append(' ')
            append(qualifiedTool.tool.description.orEmpty().lowercase())
        }
        if (WORKSPACE_FS_REGEX.containsMatchIn(text)) {
            caps += ToolCapability.WORKSPACE_FS
        }
        if (TERMINAL_PTY_REGEX.containsMatchIn(text)) {
            caps += ToolCapability.TERMINAL_PTY
        }
        return caps
    }

    fun classifyByNameAndTool(qualifiedName: String, tool: Tool?): Set<ToolCapability> {
        val serverId = if (qualifiedName.contains("::")) {
            qualifiedName.substringBefore("::")
        } else if (qualifiedName.contains("__")) {
            qualifiedName.substringBefore("__")
        } else {
            "builtin"
        }

        if (tool != null) {
            return classify(QualifiedTool(serverId = serverId, serverName = serverId, tool = tool))
        }

        val simpleName = normalizeToolName(qualifiedName, qualifiedName)
        val builtinCaps = classifyBuiltinNameOrNull(simpleName)
        if (builtinCaps != null) {
            return builtinCaps
        }

        val caps = linkedSetOf<ToolCapability>()
        if (serverId != "builtin") {
            caps += ToolCapability.EXTERNAL_MCP
        }
        if (WORKSPACE_FS_REGEX.containsMatchIn(simpleName)) {
            caps += ToolCapability.WORKSPACE_FS
        }
        if (TERMINAL_PTY_REGEX.containsMatchIn(simpleName)) {
            caps += ToolCapability.TERMINAL_PTY
        }
        if (caps.isEmpty()) {
            caps += ToolCapability.DEVICE_HARDWARE
        }
        return caps
    }

    fun resolve(
        settings: AppSettings,
        mcpTools: List<QualifiedTool>,
        hasVault: Boolean,
        hasContext: Boolean
    ): List<QualifiedTool> {
        return resolve(
            policy = ToolCallPolicy(
                provider = settings.provider,
                allowLocalWorkspaceTools = settings.allowLocalWorkspaceTools,
                enableTools = settings.enableTools
            ),
            mcpTools = mcpTools,
            hasVault = hasVault,
            hasContext = hasContext
        )
    }

    fun resolve(
        policy: ToolCallPolicy,
        mcpTools: List<QualifiedTool>,
        hasVault: Boolean,
        hasContext: Boolean
    ): List<QualifiedTool> {
        if (!policy.enableTools) {
            return emptyList()
        }

        val vaultTools = if (hasVault) {
            listOf(QualifiedTool("builtin", "Vault", VaultRecallTool.getToolDefinition()))
        } else {
            emptyList()
        }

        val deviceTools = if (hasContext) {
            DeviceTools.getBuiltInTools()
        } else {
            emptyList()
        }

        val candidates = mcpTools + vaultTools + deviceTools
        val enforceLocalGate = isLocalProvider(policy.provider) && !policy.allowLocalWorkspaceTools

        return if (!enforceLocalGate) {
            candidates
        } else {
            candidates.filter { qt ->
                val caps = classify(qt)
                ToolCapability.WORKSPACE_FS !in caps && ToolCapability.TERMINAL_PTY !in caps
            }
        }
    }

    fun checkPermission(
        qualifiedName: String,
        tool: Tool?,
        policy: ToolCallPolicy
    ): ToolPermissionDecision {
        if (!policy.enableTools) {
            return ToolPermissionDecision(
                permitted = false,
                capabilities = emptySet(),
                denialReason = "Policy denied: tool calling is disabled in settings."
            )
        }

        val caps = classifyByNameAndTool(qualifiedName, tool)
        val enforceLocalGate = isLocalProvider(policy.provider) && !policy.allowLocalWorkspaceTools
        if (enforceLocalGate && (ToolCapability.WORKSPACE_FS in caps || ToolCapability.TERMINAL_PTY in caps)) {
            return ToolPermissionDecision(
                permitted = false,
                capabilities = caps,
                denialReason = "Policy denied: tool '$qualifiedName' requires workspace/terminal capability (${caps.joinToString()}), which is blocked for local LLM provider ${policy.provider.name}. Enable 'Allow local LLMs to use workspace & terminal' in Settings to permit it."
            )
        }

        return ToolPermissionDecision(permitted = true, capabilities = caps)
    }

    fun isToolPermitted(
        qualifiedName: String,
        tool: Tool?,
        policy: ToolCallPolicy
    ): Boolean = checkPermission(qualifiedName, tool, policy).permitted

    fun isToolPermitted(
        qualifiedName: String,
        tool: Tool?,
        settings: AppSettings
    ): Boolean = checkPermission(
        qualifiedName = qualifiedName,
        tool = tool,
        policy = ToolCallPolicy(
            provider = settings.provider,
            allowLocalWorkspaceTools = settings.allowLocalWorkspaceTools,
            enableTools = settings.enableTools
        )
    ).permitted

    private fun normalizeToolName(qualifiedName: String, fallbackName: String): String {
        val raw = qualifiedName.ifBlank { fallbackName }
        return raw.substringAfter("::").substringAfter("__").lowercase().trim()
    }

    private fun classifyBuiltinName(simpleName: String): Set<ToolCapability> =
        classifyBuiltinNameOrNull(simpleName) ?: setOf(ToolCapability.DEVICE_HARDWARE)

    private fun classifyBuiltinNameOrNull(simpleName: String): Set<ToolCapability>? = when {
        simpleName in BUILTIN_WORKSPACE_FS_NAMES -> setOf(ToolCapability.WORKSPACE_FS)
        simpleName in BUILTIN_TERMINAL_PTY_NAMES -> setOf(ToolCapability.TERMINAL_PTY)
        simpleName in BUILTIN_MEMORY_AIF_NAMES -> setOf(ToolCapability.MEMORY_AIF)
        DeviceTools.getBuiltInTools().any { it.tool.name.equals(simpleName, ignoreCase = true) } ->
            setOf(ToolCapability.DEVICE_HARDWARE)
        else -> null
    }
}
