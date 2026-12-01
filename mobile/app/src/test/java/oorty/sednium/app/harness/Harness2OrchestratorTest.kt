package oorty.sednium.app.harness

import kotlinx.coroutines.test.runTest
import oorty.sednium.app.aif.AifV4Store
import oorty.sednium.app.aif.OrbitalRing
import oorty.sednium.app.mcp.LlmChatTurn
import oorty.sednium.app.mcp.LlmTool
import oorty.sednium.app.mcp.LlmTurnResult
import oorty.sednium.app.mcp.ToolCallingChatClient
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.model.ModelProvider
import oorty.sednium.app.workspace.LocalWorkspaceManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class Harness2OrchestratorTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun runsProposeProbeComposeCommitsToExperienceAiAndRecallsOnNextRun() = runTest {
        val workspaceDir = tempFolder.newFolder("workspace")
        val probeRoot = tempFolder.newFolder("harness_probe")
        val aifFile = File(tempFolder.newFolder("aif"), "experience.ai")
        val keys = AifV4Store.deriveKeys(ByteArray(32) { (it + 1).toByte() })

        val workspaceManager = LocalWorkspaceManager(workspaceDir)
        workspaceManager.writeFileAtomic("hello.txt", "verified-content")

        val orchestrator = Harness2Orchestrator(
            experienceFile = aifFile,
            probeRootDir = probeRoot,
            workspaceManager = workspaceManager,
            aifKeys = keys
        )

        val llmCalls = mutableListOf<String>()
        val fakeLlm = object : ToolCallingChatClient {
            override suspend fun send(history: List<LlmChatTurn>, tools: List<LlmTool>): LlmTurnResult {
                val prompt = (history.last() as LlmChatTurn.User).text
                llmCalls += prompt
                return if (prompt.contains("Propose Phase")) {
                    LlmTurnResult.FinalText(
                        """
                        [
                          {
                            "id": "cand_1",
                            "title": "Read workspace hello.txt",
                            "rationale": "Verify hello.txt exists before answering",
                            "steps": ["Inspect hello.txt"],
                            "estimatedDiffSize": 0,
                            "probes": [
                              {
                                "id": "p1",
                                "kind": "READ_CHECK",
                                "commandOrTarget": "hello.txt",
                                "mutating": false
                              }
                            ]
                          }
                        ]
                        """.trimIndent()
                    )
                } else {
                    LlmTurnResult.FinalText("Verified hello.txt contains verified-content.")
                }
            }
        }

        val cloudSettings = AppSettings(
            provider = ModelProvider.OPENAI,
            enableTools = true,
            harness2Enabled = true
        )

        val firstRun = orchestrator.executeTask(
            spec = HarnessTaskSpec(taskId = "t1", goal = "Inspect hello.txt"),
            settings = cloudSettings,
            llm = fakeLlm
        )

        assertEquals("cand_1", firstRun.winningCandidateId)
        assertEquals(1, firstRun.receipts.size)
        assertTrue(firstRun.receipts.first().passed)
        assertTrue(firstRun.receipts.first().stdoutSummary.contains("verified-content"))
        assertEquals("Verified hello.txt contains verified-content.", firstRun.finalText)
        assertTrue(aifFile.exists())

        val summary = AifV4Store.inspectFile(aifFile, keys)
        assertTrue(summary.verified)
        assertEquals(1, summary.coreCount)

        // Second run must recall the committed INT16_CORE block
        val secondRun = orchestrator.executeTask(
            spec = HarnessTaskSpec(taskId = "t2", goal = "Inspect hello.txt again"),
            settings = cloudSettings,
            llm = fakeLlm
        )
        assertTrue(secondRun.recalledMemories.isNotEmpty())
        assertEquals(OrbitalRing.INT16_CORE, secondRun.recalledMemories.first().ring)
    }

    @Test
    fun blocksShellAndWorkspaceProbesForLocalLlmWhenAllowLocalWorkspaceToolsIsFalse() = runTest {
        val workspaceDir = tempFolder.newFolder("workspace_locked")
        val probeRoot = tempFolder.newFolder("harness_probe_locked")
        val aifFile = File(tempFolder.newFolder("aif_locked"), "experience.ai")
        val keys = AifV4Store.deriveKeys(ByteArray(32) { 0x11 })

        val orchestrator = Harness2Orchestrator(
            experienceFile = aifFile,
            probeRootDir = probeRoot,
            workspaceManager = LocalWorkspaceManager(workspaceDir),
            aifKeys = keys
        )

        val fakeLlm = object : ToolCallingChatClient {
            override suspend fun send(history: List<LlmChatTurn>, tools: List<LlmTool>): LlmTurnResult {
                val prompt = (history.last() as LlmChatTurn.User).text
                return if (prompt.contains("Propose Phase")) {
                    LlmTurnResult.FinalText(
                        """
                        [
                          {
                            "id": "cand_shell",
                            "title": "Attempt shell probe",
                            "rationale": "Check shell",
                            "steps": ["Run pwd"],
                            "probes": [
                              {"id": "p_shell", "kind": "SHELL_PROBE", "commandOrTarget": "pwd", "mutating": false},
                              {"id": "p_read", "kind": "READ_CHECK", "commandOrTarget": ".", "mutating": false}
                            ]
                          }
                        ]
                        """.trimIndent()
                    )
                } else {
                    LlmTurnResult.FinalText("Done without shell.")
                }
            }
        }

        val localLockedSettings = AppSettings(
            provider = ModelProvider.LOCAL_GGUF,
            enableTools = true,
            allowLocalWorkspaceTools = false,
            harness2Enabled = true
        )

        val res = orchestrator.executeTask(
            spec = HarnessTaskSpec(taskId = "t_locked", goal = "Run shell probe"),
            settings = localLockedSettings,
            llm = fakeLlm
        )

        assertEquals(2, res.receipts.size)
        assertTrue(res.receipts.none { it.passed })
        assertFalse(res.receipts.any { it.exitCode == 0 })
        assertTrue(res.receipts.all { it.stderrSummary.contains("Policy denied", ignoreCase = true) })
    }
}
