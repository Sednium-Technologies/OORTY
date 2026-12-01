package oorty.sednium.app.mcp

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ModelProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolCatalogResolverTest {

    private fun dummySchema(): JsonObject = buildJsonObject {
        put("type", JsonPrimitive("object"))
        put("properties", buildJsonObject {})
    }

    private fun externalTool(serverId: String, name: String, description: String): QualifiedTool =
        QualifiedTool(
            serverId = serverId,
            serverName = serverId,
            tool = Tool(name = name, description = description, inputSchema = dummySchema())
        )

    @Test
    fun builtInDeviceToolsEnabledEvenWhenMcpToolsEmpty() {
        val settings = AppSettings(
            provider = ModelProvider.GOOGLE,
            enableTools = true,
            allowLocalWorkspaceTools = false
        )

        val resolved = ToolCatalogResolver.resolve(
            settings = settings,
            mcpTools = emptyList(),
            hasVault = false,
            hasContext = true
        )

        val names = resolved.map { it.tool.name }.toSet()
        assertTrue("Expected DeviceTools when mcpTools is empty", names.contains("get_battery_status"))
        assertTrue(names.contains("read_file"))
        assertTrue(names.contains("run_command"))
    }

    @Test
    fun localLlmStripsWorkspacePtyAndExternalMcpShellToolsWhenDisallowed() {
        val mcpTools = listOf(
            externalTool("srv1", "bash_exec", "Execute bash commands on host"),
            externalTool("srv1", "read_project_file", "Read a file from disk"),
            externalTool("srv1", "weather_lookup", "Fetch current city weather")
        )
        val settings = AppSettings(
            provider = ModelProvider.LOCAL_GGUF,
            enableTools = true,
            allowLocalWorkspaceTools = false
        )

        val resolved = ToolCatalogResolver.resolve(
            settings = settings,
            mcpTools = mcpTools,
            hasVault = true,
            hasContext = true
        )

        val qualifiedNames = resolved.map { it.qualifiedName }.toSet()
        // Built-in FS & PTY blocked
        assertFalse(qualifiedNames.contains("builtin::read_file"))
        assertFalse(qualifiedNames.contains("builtin::write_file"))
        assertFalse(qualifiedNames.contains("builtin::list_directory"))
        assertFalse(qualifiedNames.contains("builtin::file_search"))
        assertFalse(qualifiedNames.contains("builtin::delete_file"))
        assertFalse(qualifiedNames.contains("builtin::run_command"))

        // External MCP FS & shell tools blocked
        assertFalse(qualifiedNames.contains("srv1::bash_exec"))
        assertFalse(qualifiedNames.contains("srv1::read_project_file"))

        // Safe hardware, vault memory, and non-fs/shell MCP tools remain permitted
        assertTrue(qualifiedNames.contains("builtin::get_battery_status"))
        assertTrue(qualifiedNames.contains("builtin::get_device_telemetry"))
        assertTrue(qualifiedNames.contains("builtin::recall_from_vault"))
        assertTrue(qualifiedNames.contains("srv1::weather_lookup"))
    }

    @Test
    fun localLlmAllowsWorkspaceAndPtyWhenExplicitlyEnabled() {
        val mcpTools = listOf(
            externalTool("srv1", "shell_runner", "Run terminal command")
        )
        val settings = AppSettings(
            provider = ModelProvider.LOCAL_LITERT,
            enableTools = true,
            allowLocalWorkspaceTools = true
        )

        val resolved = ToolCatalogResolver.resolve(
            settings = settings,
            mcpTools = mcpTools,
            hasVault = false,
            hasContext = true
        )
        val names = resolved.map { it.qualifiedName }.toSet()
        assertTrue(names.contains("builtin::read_file"))
        assertTrue(names.contains("builtin::run_command"))
        assertTrue(names.contains("srv1::shell_runner"))
    }

    @Test
    fun orchestratorFiltersSchemaAndBlocksHallucinatedLocalWorkspaceAndShellCalls() = runTest {
        val mcpManager = McpServerManager()
        val observedOfferedTools = mutableListOf<List<String>>()
        val observedToolResults = mutableListOf<LlmChatTurn.ToolResult>()

        var round = 0
        val fakeLlm = object : ToolCallingChatClient {
            override suspend fun send(history: List<LlmChatTurn>, tools: List<LlmTool>): LlmTurnResult {
                observedOfferedTools += tools.map { it.qualifiedName }
                round++
                return if (round == 1) {
                    // Local LLM hallucinates blocked tools despite them being omitted from schema
                    LlmTurnResult.ToolCalls(
                        calls = listOf(
                            LlmToolCall(
                                callId = "c1",
                                qualifiedName = "builtin::run_command",
                                arguments = buildJsonObject { put("command", JsonPrimitive("id")) }
                            ),
                            LlmToolCall(
                                callId = "c2",
                                qualifiedName = "builtin::write_file",
                                arguments = buildJsonObject {
                                    put("file_path", JsonPrimitive("pwn.txt"))
                                    put("content", JsonPrimitive("bad"))
                                }
                            ),
                            LlmToolCall(
                                callId = "c3",
                                qualifiedName = "mcp_fs::execute_shell",
                                arguments = buildJsonObject { put("cmd", JsonPrimitive("ls")) }
                            )
                        )
                    )
                } else {
                    observedToolResults += history.filterIsInstance<LlmChatTurn.ToolResult>()
                    LlmTurnResult.FinalText("Handled safely")
                }
            }
        }

        val orchestrator = ToolCallOrchestrator(
            mcpServers = mcpManager,
            llm = fakeLlm,
            policy = ToolCallPolicy(
                provider = ModelProvider.LOCAL_GGUF,
                allowLocalWorkspaceTools = false,
                enableTools = true,
                confirmDestructiveCalls = false
            ),
            context = null
        )

        val reply = orchestrator.run("Try writing a file")
        assertEquals("Handled safely", reply)
        assertTrue(observedOfferedTools.first().none {
            it.contains("run_command") || it.contains("write_file")
        })
        assertEquals(3, observedToolResults.size)
        assertTrue(observedToolResults.all { it.isError })
        assertTrue(observedToolResults.all { it.content.contains("Policy denied", ignoreCase = true) })
    }
}
