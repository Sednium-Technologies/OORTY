package oorty.sednium.app.agent

import android.content.Context
import oorty.sednium.app.api.LlamaHelper
import oorty.sednium.app.api.LiteRtHelper
import oorty.sednium.app.api.activeGgufUri
import oorty.sednium.app.api.activeLiteRtHelper
import oorty.sednium.app.api.activeLiteRtUri
import oorty.sednium.app.api.activeLlamaHelper
import oorty.sednium.app.api.generateContentStream
import oorty.sednium.app.harness.Harness2Orchestrator
import oorty.sednium.app.harness.HarnessMode
import oorty.sednium.app.harness.HarnessTaskSpec
import oorty.sednium.app.mcp.AnthropicToolChatClient
import oorty.sednium.app.mcp.GeminiToolChatClient
import oorty.sednium.app.mcp.LlmChatTurn
import oorty.sednium.app.mcp.LocalGgufToolChatClient
import oorty.sednium.app.mcp.LocalLiteRtToolChatClient
import oorty.sednium.app.mcp.McpServerManager
import oorty.sednium.app.mcp.OpenAiCompatToolChatClient
import oorty.sednium.app.mcp.RosetteToolChatClient
import oorty.sednium.app.mcp.ToolCallEvent
import oorty.sednium.app.mcp.ToolCallOrchestrator
import oorty.sednium.app.mcp.ToolCallPolicy
import oorty.sednium.app.mcp.ToolCallingChatClient
import oorty.sednium.app.mcp.ToolCatalogResolver
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.Attachment
import oorty.sednium.app.model.AttachmentType
import oorty.sednium.app.model.ChatMessage
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.model.Role
import oorty.sednium.app.model.ToolCallState
import oorty.sednium.app.pocket.PocketServerManager
import oorty.sednium.app.vault.VaultIndexer

data class AgentTurnResult(
    val finalText: String?,
    val usedAgentPipeline: Boolean
)

/**
 * Unified coordinator for every chat turn (both `onSend` and `onRetry`).
 *
 * Replaces duplicated `if (settings.enableTools && mcpServerManager.availableTools.isNotEmpty())`
 * branches so:
 * 1. Built-in [oorty.sednium.app.mcp.DeviceTools] operate without requiring external MCP servers.
 * 2. Local-LLM workspace/PTY isolation (`allowLocalWorkspaceTools`) is enforced at both schema
 *    advertisement and tool execution layers via [ToolCatalogResolver] and [ToolCallOrchestrator].
 * 3. Opt-in [Harness2Orchestrator] (`settings.harness2Enabled`) dispatches `Propose -> Probe -> Compose`.
 */
object AgentTurnCoordinator {

    suspend fun executeTurn(
        context: Context,
        settings: AppSettings,
        mcpServerManager: McpServerManager,
        vaultIndexer: VaultIndexer?,
        apiKey: String,
        baseUrl: String,
        systemInstruction: String,
        temperature: Float,
        topP: Float,
        topK: Int,
        maxTokens: Int,
        userMessage: String,
        priorHistory: List<ChatMessage>,
        attachments: List<Attachment> = emptyList(),
        onToolCallsUpdated: (List<ToolCallState>) -> Unit,
        onStreamChunk: (deltaText: String, deltaThought: String?) -> Unit
    ): AgentTurnResult {
        val supportsToolClient = supportsToolCallingClient(settings.provider)
        val priorTurns: List<LlmChatTurn> = priorHistory.map { msg ->
            if (msg.role == Role.USER) LlmChatTurn.User(msg.content) else LlmChatTurn.Assistant(msg.content)
        }

        // 1. Opt-in Harness² Propose -> Probe -> Compose mode
        if (settings.harness2Enabled && supportsToolClient) {
            val llmClient = buildToolCallingClient(
                context = context,
                provider = settings.provider,
                apiKey = apiKey,
                modelName = settings.model,
                baseUrl = baseUrl,
                systemInstruction = systemInstruction,
                temperature = temperature,
                topP = topP,
                topK = topK,
                maxTokens = maxTokens,
                rosetteScopedKey = settings.rosetteScopedKey
            )
            val harnessStates = linkedMapOf<String, ToolCallState>()
            val harness = Harness2Orchestrator(context)
            val result = harness.executeTask(
                spec = HarnessTaskSpec(
                    mode = HarnessMode.PROPOSE_PROBE_COMPOSE,
                    goal = userMessage
                ),
                settings = settings,
                llm = llmClient,
                priorHistory = priorTurns,
                onPhase = { phase, detail ->
                    harnessStates["harness2_$phase"] = ToolCallState(
                        command = "harness2::$phase ($detail)",
                        isExecuting = phase != "compose",
                        success = true
                    )
                    onToolCallsUpdated(harnessStates.values.toList())
                }
            )
            harnessStates["harness2_compose"] = ToolCallState(
                command = "harness2::compose (${result.receipts.count { it.passed }}/${result.receipts.size} probes)",
                isExecuting = false,
                success = true
            )
            onToolCallsUpdated(harnessStates.values.toList())
            return AgentTurnResult(finalText = result.finalText, usedAgentPipeline = true)
        }

        // 2. Standard agentic tool-calling path (decoupled from external MCP server presence)
        val resolvedCatalog = ToolCatalogResolver.resolve(
            settings = settings,
            mcpTools = mcpServerManager.availableTools,
            hasVault = vaultIndexer != null,
            hasContext = true
        )
        val hasImageAttachment = attachments.any { it.type == AttachmentType.IMAGE }

        if (settings.enableTools && resolvedCatalog.isNotEmpty() && supportsToolClient && !hasImageAttachment) {
            val llmClient = buildToolCallingClient(
                context = context,
                provider = settings.provider,
                apiKey = apiKey,
                modelName = settings.model,
                baseUrl = baseUrl,
                systemInstruction = systemInstruction,
                temperature = temperature,
                topP = topP,
                topK = topK,
                maxTokens = maxTokens,
                rosetteScopedKey = settings.rosetteScopedKey
            )
            val toolCallStates = linkedMapOf<String, ToolCallState>()
            val policy = ToolCallPolicy(
                confirmDestructiveCalls = false,
                provider = settings.provider,
                allowLocalWorkspaceTools = settings.allowLocalWorkspaceTools,
                enableTools = settings.enableTools
            )
            val orchestrator = ToolCallOrchestrator(
                mcpServers = mcpServerManager,
                llm = llmClient,
                policy = policy,
                vaultIndexer = vaultIndexer,
                context = context,
                onEvent = { event ->
                    val update: Pair<String, ToolCallState>? = when (event) {
                        is ToolCallEvent.Started -> event.call.callId to ToolCallState(
                            event.call.qualifiedName.substringAfter("::"),
                            isExecuting = true,
                            success = false
                        )
                        is ToolCallEvent.Retrying -> event.call.callId to ToolCallState(
                            "${event.call.qualifiedName.substringAfter("::")} (retrying)",
                            isExecuting = true,
                            success = false
                        )
                        is ToolCallEvent.Succeeded -> event.call.callId to ToolCallState(
                            event.call.qualifiedName.substringAfter("::"),
                            isExecuting = false,
                            success = true
                        )
                        is ToolCallEvent.Failed -> event.call.callId to ToolCallState(
                            event.call.qualifiedName.substringAfter("::"),
                            isExecuting = false,
                            success = false
                        )
                        is ToolCallEvent.Declined -> event.call.callId to ToolCallState(
                            "${event.call.qualifiedName.substringAfter("::")} (declined)",
                            isExecuting = false,
                            success = false
                        )
                        else -> null
                    }
                    if (update != null) {
                        toolCallStates[update.first] = update.second
                        onToolCallsUpdated(toolCallStates.values.toList())
                    }
                }
            )
            val finalText = orchestrator.run(userMessage, priorTurns)
            return AgentTurnResult(finalText = finalText, usedAgentPipeline = true)
        }

        // 3. Direct streaming path (plain chat, vision attachments, or tools disabled)
        generateContentStream(
            apiKey = apiKey,
            modelName = settings.model,
            prompt = userMessage,
            history = priorHistory,
            provider = settings.provider,
            baseUrl = baseUrl,
            systemInstruction = systemInstruction,
            temperature = temperature,
            topP = topP,
            topK = topK,
            maxTokens = maxTokens,
            cloudReasoningEffort = settings.cloudReasoningEffort,
            localReasoningEffort = settings.localReasoningEffort,
            attachments = attachments,
            rosetteScopedKey = settings.rosetteScopedKey,
            onChunkReceived = onStreamChunk
        )
        return AgentTurnResult(finalText = null, usedAgentPipeline = false)
    }

    fun supportsToolCallingClient(provider: ModelProvider): Boolean = when (provider) {
        ModelProvider.NONE,
        ModelProvider.LOCAL_EXECUTORCH,
        ModelProvider.LOCAL_ONNX,
        ModelProvider.LOCAL_MNN -> false
        else -> true
    }

    private fun buildToolCallingClient(
        context: Context,
        provider: ModelProvider,
        apiKey: String,
        modelName: String,
        baseUrl: String,
        systemInstruction: String,
        temperature: Float,
        topP: Float,
        topK: Int,
        maxTokens: Int,
        rosetteScopedKey: String = ""
    ): ToolCallingChatClient = when (provider) {
        ModelProvider.ROSETTE -> RosetteToolChatClient(
            apiKey = apiKey,
            scopedKey = rosetteScopedKey,
            modelName = modelName,
            baseUrl = baseUrl,
            systemInstruction = systemInstruction,
            temperature = temperature,
            topP = topP,
            maxTokens = maxTokens
        )
        ModelProvider.GOOGLE -> GeminiToolChatClient(
            apiKey = apiKey,
            modelName = modelName,
            systemInstruction = systemInstruction,
            temperature = temperature,
            topP = topP,
            topK = topK,
            maxTokens = maxTokens
        )
        ModelProvider.ANTHROPIC -> AnthropicToolChatClient(
            apiKey = apiKey,
            modelName = modelName,
            baseUrl = baseUrl,
            systemInstruction = systemInstruction,
            temperature = temperature,
            topP = topP,
            topK = topK,
            maxTokens = maxTokens
        )
        ModelProvider.LOCAL_GGUF -> {
            val helper = activeLlamaHelper ?: LlamaHelper(
                context = context,
                uri = activeGgufUri
            )
            val needle = PocketServerManager.getInstance(context).needleEngine
            LocalGgufToolChatClient(
                llamaHelper = helper,
                systemInstruction = systemInstruction,
                temperature = temperature,
                maxTokens = maxTokens,
                needleEngine = needle
            )
        }
        ModelProvider.LOCAL_LITERT -> {
            val helper = activeLiteRtHelper ?: LiteRtHelper(
                context = context,
                uri = activeLiteRtUri
            )
            val needle = PocketServerManager.getInstance(context).needleEngine
            LocalLiteRtToolChatClient(
                liteRtHelper = helper,
                systemInstruction = systemInstruction,
                temperature = temperature,
                maxTokens = maxTokens,
                needleEngine = needle
            )
        }
        else -> OpenAiCompatToolChatClient(
            apiKey = apiKey,
            modelName = modelName,
            baseUrl = baseUrl,
            systemInstruction = systemInstruction,
            temperature = temperature,
            topP = topP,
            maxTokens = maxTokens,
            isOpenRouter = provider == ModelProvider.OPENROUTER
        )
    }
}
