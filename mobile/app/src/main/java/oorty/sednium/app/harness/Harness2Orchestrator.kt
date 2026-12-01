package oorty.sednium.app.harness

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import oorty.sednium.app.aif.AifDerivedKeys
import oorty.sednium.app.aif.AifSearchHit
import oorty.sednium.app.aif.AifV4Store
import oorty.sednium.app.aif.DeviceAifKeyStore
import oorty.sednium.app.aif.OrbitalRing
import oorty.sednium.app.mcp.DeviceTools
import oorty.sednium.app.mcp.LlmChatTurn
import oorty.sednium.app.mcp.LlmTurnResult
import oorty.sednium.app.mcp.ToolCallPolicy
import oorty.sednium.app.mcp.ToolCallingChatClient
import oorty.sednium.app.mcp.ToolCatalogResolver
import oorty.sednium.app.model.AppSettings
import oorty.sednium.app.pty.OortyPtyBridge
import oorty.sednium.app.workspace.LocalWorkspaceManager
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

@Serializable
enum class HarnessMode {
    OFF,
    PROPOSE_PROBE_COMPOSE
}

@Serializable
enum class ProbeKind {
    READ_CHECK,
    SHELL_PROBE,
    DEVICE_TELEMETRY
}

@Serializable
data class ProbeSpec(
    val id: String,
    val kind: ProbeKind,
    val commandOrTarget: String,
    val expectedOutcome: String? = null,
    val timeoutMs: Long = 10_000L,
    val mutating: Boolean = false
)

@Serializable
data class ProposalCandidate(
    val id: String,
    val title: String,
    val rationale: String = "",
    val steps: List<String> = emptyList(),
    val probes: List<ProbeSpec> = emptyList(),
    val estimatedDiffSize: Int = 0
)

@Serializable
data class HarnessTaskSpec(
    val taskId: String = "task_${System.currentTimeMillis()}",
    val mode: HarnessMode = HarnessMode.PROPOSE_PROBE_COMPOSE,
    val goal: String,
    val workspacePath: String? = null,
    val maxCandidates: Int = 2,
    val allowMutatingProbes: Boolean = false
)

@Serializable
data class ProbeReceipt(
    val candidateId: String,
    val probeId: String,
    val passed: Boolean,
    val exitCode: Int?,
    val diffMinimality: Int,
    val durationMs: Long,
    val stdoutSummary: String = "",
    val stderrSummary: String = ""
)

@Serializable
data class HarnessExperienceRecord(
    val id: String,
    val taskId: String,
    val goal: String,
    val winningCandidateId: String? = null,
    val importance: Double,
    val summary: String,
    val invariants: List<String> = emptyList(),
    val receipts: List<ProbeReceipt> = emptyList(),
    val createdAt: String
)

data class Harness2ExecutionResult(
    val finalText: String,
    val recalledMemories: List<AifSearchHit>,
    val candidates: List<ProposalCandidate>,
    val receipts: List<ProbeReceipt>,
    val winningCandidateId: String?,
    val experienceRecord: HarnessExperienceRecord
)

/**
 * Abstraction for executing bounded probes under `cacheDir/harness_probe/`.
 */
fun interface HarnessProbeExecutor {
    suspend fun runProbe(
        probe: ProbeSpec,
        candidate: ProposalCandidate,
        spec: HarnessTaskSpec,
        probeDir: File,
        policy: ToolCallPolicy
    ): ProbeReceipt
}

/**
 * Opt-in Google Harness² Engine (`Recall -> Propose -> Probe -> Compose`).
 *
 * Recalls `INT16_CORE` invariants & `INT8_RING` lessons from `filesDir/aif/experience.ai`,
 * elicits 1-2 structured [ProposalCandidate] plans, executes bounded probes inside
 * `cacheDir/harness_probe/` strictly gated by [ToolCatalogResolver] / [ToolCallPolicy],
 * composes the final answer from the winning verified candidate, and atomically commits
 * a [HarnessExperienceRecord] back to `experience.ai` via [AifV4Store].
 */
class Harness2Orchestrator internal constructor(
    private val experienceFile: File,
    private val probeRootDir: File,
    private val workspaceManager: LocalWorkspaceManager,
    private val aifKeys: AifDerivedKeys,
    private val context: Context? = null,
    private val customProbeExecutor: HarnessProbeExecutor? = null
) {

    constructor(context: Context) : this(
        experienceFile = File(File(context.filesDir, "aif"), "experience.ai"),
        probeRootDir = File(context.cacheDir, "harness_probe"),
        workspaceManager = LocalWorkspaceManager(context),
        aifKeys = DeviceAifKeyStore(context).loadDerivedKeys(),
        context = context.applicationContext,
        customProbeExecutor = null
    )

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    suspend fun executeTask(
        spec: HarnessTaskSpec,
        settings: AppSettings,
        llm: ToolCallingChatClient,
        priorHistory: List<LlmChatTurn> = emptyList(),
        onPhase: (phase: String, detail: String) -> Unit = { _, _ -> }
    ): Harness2ExecutionResult {
        val policy = ToolCallPolicy(
            provider = settings.provider,
            allowLocalWorkspaceTools = settings.allowLocalWorkspaceTools,
            enableTools = settings.enableTools
        )

        // 1. RECALL from experience.ai (INT16_CORE + INT8_RING)
        onPhase("recall", "Querying AIF experience.ai")
        val recalled = recallExperience(spec.goal)

        // 2. PROPOSE 1-2 structured candidate plans
        onPhase("propose", "Eliciting structured candidates")
        val candidates = proposeCandidates(spec, recalled, llm, priorHistory, policy)

        // 3. PROBE bounded candidates strictly gated by ToolCatalogResolver / ToolCallPolicy
        onPhase("probe", "Running ${candidates.sumOf { it.probes.size }} bounded probe(s)")
        val taskProbeDir = File(probeRootDir, spec.taskId.replace(Regex("[^a-zA-Z0-9._-]"), "_"))
            .apply { mkdirs() }
        val allReceipts = mutableListOf<ProbeReceipt>()
        for (candidate in candidates) {
            for (probe in candidate.probes.take(MAX_PROBES_PER_CANDIDATE)) {
                val receipt = executeBoundedProbe(probe, candidate, spec, taskProbeDir, policy)
                allReceipts += receipt
            }
        }

        // Select winning candidate (highest passed probes, fewest failures, smallest diff)
        val receiptsByCandidate = allReceipts.groupBy { it.candidateId }
        val winner = candidates.maxWithOrNull(
            compareBy<ProposalCandidate> { c ->
                receiptsByCandidate[c.id].orEmpty().count { it.passed }
            }.thenBy { c ->
                -receiptsByCandidate[c.id].orEmpty().count { !it.passed }
            }.thenBy { c ->
                -c.estimatedDiffSize
            }
        )

        // 4. COMPOSE final response & commit HarnessExperienceRecord to experience.ai
        onPhase("compose", "Composing verified response")
        val finalText = composeFinalResponse(spec, recalled, candidates, allReceipts, winner, llm, priorHistory)
        val record = commitExperience(spec, winner, candidates, allReceipts, finalText)

        return Harness2ExecutionResult(
            finalText = finalText,
            recalledMemories = recalled,
            candidates = candidates,
            receipts = allReceipts,
            winningCandidateId = winner?.id,
            experienceRecord = record
        )
    }

    internal fun recallExperience(goal: String): List<AifSearchHit> {
        if (!experienceFile.exists() || experienceFile.length() == 0L) {
            return emptyList()
        }
        return runCatching {
            AifV4Store.search(listOf(experienceFile), goal, aifKeys, limit = 8)
                .filter { it.ring == OrbitalRing.INT16_CORE || it.ring == OrbitalRing.INT8_RING }
                .sortedWith(
                    compareByDescending<AifSearchHit> { if (it.ring == OrbitalRing.INT16_CORE) 1 else 0 }
                        .thenByDescending { it.score }
                )
        }.getOrElse { emptyList() }
    }

    private suspend fun proposeCandidates(
        spec: HarnessTaskSpec,
        recalled: List<AifSearchHit>,
        llm: ToolCallingChatClient,
        priorHistory: List<LlmChatTurn>,
        policy: ToolCallPolicy
    ): List<ProposalCandidate> {
        val memoryContext = if (recalled.isEmpty()) {
            "None recorded yet."
        } else {
            recalled.joinToString("\n") { hit ->
                "- [${hit.ring.name}] ${hit.summary.ifBlank { hit.text.take(140) }}"
            }
        }

        val workspacePermitted = ToolCatalogResolver.isToolPermitted("builtin::read_file", DeviceTools.READ_FILE_TOOL, policy)
        val shellPermitted = ToolCatalogResolver.isToolPermitted("builtin::run_command", DeviceTools.RUN_COMMAND_TOOL, policy)
        val permittedKinds = buildList {
            if (workspacePermitted) add("READ_CHECK")
            if (shellPermitted) add("SHELL_PROBE")
            if (policy.enableTools) add("DEVICE_TELEMETRY")
        }.ifEmpty { listOf("DEVICE_TELEMETRY") }

        val prompt = buildString {
            appendLine("You are Harness² Planner (Propose Phase).")
            appendLine("Goal: ${spec.goal}")
            appendLine("Max candidates: ${spec.maxCandidates.coerceIn(1, 2)}")
            appendLine("Permitted probe kinds under current policy: ${permittedKinds.joinToString(", ")}")
            appendLine("Recalled experience from AIF (.ai):")
            appendLine(memoryContext)
            appendLine()
            appendLine("Return ONLY a JSON array of 1 to ${spec.maxCandidates.coerceIn(1, 2)} objects matching:")
            appendLine("""[{"id":"cand_1","title":"...","rationale":"...","steps":["..."],"estimatedDiffSize":1,"probes":[{"id":"probe_1","kind":"${permittedKinds.first()}","commandOrTarget":"...","mutating":false}]}]""")
        }

        val rawResponse = runCatching {
            when (val res = llm.send(priorHistory + LlmChatTurn.User(prompt), emptyList())) {
                is LlmTurnResult.FinalText -> res.content
                is LlmTurnResult.ToolCalls -> res.assistantPreface.orEmpty()
            }
        }.getOrNull().orEmpty()

        val parsed = parseCandidatesFromText(rawResponse).take(spec.maxCandidates.coerceIn(1, 2))
        if (parsed.isNotEmpty()) {
            return parsed
        }

        val fallbackKind = when {
            workspacePermitted -> ProbeKind.READ_CHECK
            policy.enableTools -> ProbeKind.DEVICE_TELEMETRY
            else -> ProbeKind.DEVICE_TELEMETRY
        }
        val fallbackTarget = if (fallbackKind == ProbeKind.READ_CHECK) "." else "telemetry"
        return listOf(
            ProposalCandidate(
                id = "cand_1",
                title = "Direct verified execution",
                rationale = "Fallback structured plan for: ${spec.goal.take(100)}",
                steps = listOf("Validate preconditions", "Compose concise answer"),
                probes = listOf(
                    ProbeSpec(
                        id = "probe_1",
                        kind = fallbackKind,
                        commandOrTarget = fallbackTarget,
                        mutating = false
                    )
                ),
                estimatedDiffSize = 0
            )
        )
    }

    internal fun parseCandidatesFromText(rawText: String): List<ProposalCandidate> {
        val cleaned = rawText.trim()
            .let { text ->
                when {
                    text.contains("```json") -> text.substringAfter("```json").substringBefore("```").trim()
                    text.contains("```") -> text.substringAfter("```").substringBefore("```").trim()
                    else -> text
                }
            }
        val start = cleaned.indexOf('[')
        val end = cleaned.lastIndexOf(']')
        if (start >= 0 && end > start) {
            val arraySlice = cleaned.substring(start, end + 1)
            runCatching {
                return json.decodeFromString<List<ProposalCandidate>>(arraySlice)
            }
        }
        val objStart = cleaned.indexOf('{')
        val objEnd = cleaned.lastIndexOf('}')
        if (objStart >= 0 && objEnd > objStart) {
            val objSlice = cleaned.substring(objStart, objEnd + 1)
            runCatching {
                return listOf(json.decodeFromString<ProposalCandidate>(objSlice))
            }
        }
        return emptyList()
    }

    private suspend fun executeBoundedProbe(
        probe: ProbeSpec,
        candidate: ProposalCandidate,
        spec: HarnessTaskSpec,
        probeDir: File,
        policy: ToolCallPolicy
    ): ProbeReceipt {
        val started = System.currentTimeMillis()

        // Gate EVERY probe through ToolCatalogResolver / ToolCallPolicy before any execution
        val gateTool = when (probe.kind) {
            ProbeKind.READ_CHECK -> "builtin::read_file" to DeviceTools.READ_FILE_TOOL
            ProbeKind.SHELL_PROBE -> "builtin::run_command" to DeviceTools.RUN_COMMAND_TOOL
            ProbeKind.DEVICE_TELEMETRY -> "builtin::get_device_telemetry" to DeviceTools.DEVICE_TELEMETRY_TOOL
        }
        val decision = ToolCatalogResolver.checkPermission(gateTool.first, gateTool.second, policy)
        if (!decision.permitted) {
            return ProbeReceipt(
                candidateId = candidate.id,
                probeId = probe.id,
                passed = false,
                exitCode = -1,
                diffMinimality = candidate.estimatedDiffSize,
                durationMs = System.currentTimeMillis() - started,
                stderrSummary = decision.denialReason ?: "Blocked by ToolCallPolicy"
            )
        }

        if (probe.mutating && !spec.allowMutatingProbes) {
            return ProbeReceipt(
                candidateId = candidate.id,
                probeId = probe.id,
                passed = false,
                exitCode = -1,
                diffMinimality = candidate.estimatedDiffSize,
                durationMs = System.currentTimeMillis() - started,
                stderrSummary = "Mutating probe blocked (allowMutatingProbes=false)"
            )
        }

        if (customProbeExecutor != null) {
            return customProbeExecutor.runProbe(probe, candidate, spec, probeDir, policy)
        }

        return when (probe.kind) {
            ProbeKind.READ_CHECK -> runReadCheckProbe(probe, candidate, probeDir, started)
            ProbeKind.SHELL_PROBE -> runShellProbe(probe, candidate, probeDir, started)
            ProbeKind.DEVICE_TELEMETRY -> runTelemetryProbe(probe, candidate, started)
        }
    }

    private fun runReadCheckProbe(
        probe: ProbeSpec,
        candidate: ProposalCandidate,
        probeDir: File,
        startedMs: Long
    ): ProbeReceipt {
        return try {
            val probeJail = LocalWorkspaceManager(probeDir)
            val target = probe.commandOrTarget.ifBlank { "." }
            val resolvedInProbe = runCatching { probeJail.resolveSafe(target) }.getOrNull()
            val resolvedInWorkspace = runCatching { workspaceManager.resolveSafe(target) }.getOrNull()
            val resolved = when {
                resolvedInProbe != null && resolvedInProbe.exists() -> resolvedInProbe
                resolvedInWorkspace != null && resolvedInWorkspace.exists() -> resolvedInWorkspace
                resolvedInWorkspace != null -> resolvedInWorkspace
                resolvedInProbe != null -> resolvedInProbe
                else -> throw SecurityException("Path escapes probe and workspace jail: $target")
            }
            val summary = when {
                !resolved.exists() -> "Missing target: ${resolved.name}"
                resolved.isDirectory -> "Dir entries: ${resolved.list()?.size ?: 0}"
                else -> resolved.readLines().take(20).joinToString("\n").take(300)
            }
            ProbeReceipt(
                candidateId = candidate.id,
                probeId = probe.id,
                passed = resolved.exists(),
                exitCode = if (resolved.exists()) 0 else 1,
                diffMinimality = candidate.estimatedDiffSize,
                durationMs = System.currentTimeMillis() - startedMs,
                stdoutSummary = summary
            )
        } catch (t: Throwable) {
            ProbeReceipt(
                candidateId = candidate.id,
                probeId = probe.id,
                passed = false,
                exitCode = -1,
                diffMinimality = candidate.estimatedDiffSize,
                durationMs = System.currentTimeMillis() - startedMs,
                stderrSummary = t.message ?: t::class.java.simpleName
            )
        }
    }

    private suspend fun runShellProbe(
        probe: ProbeSpec,
        candidate: ProposalCandidate,
        probeDir: File,
        startedMs: Long
    ): ProbeReceipt {
        return try {
            if (context != null) {
                val res = OortyPtyBridge.getInstance(context).execInPersistentShell(
                    sessionId = "harness-probe-${candidate.id}",
                    cmd = probe.commandOrTarget,
                    timeoutMs = probe.timeoutMs.coerceIn(500L, 30_000L),
                    workingDir = workspaceManager.rootDir
                )
                ProbeReceipt(
                    candidateId = candidate.id,
                    probeId = probe.id,
                    passed = res.exitCode == 0 && !res.timedOut,
                    exitCode = res.exitCode,
                    diffMinimality = candidate.estimatedDiffSize,
                    durationMs = System.currentTimeMillis() - startedMs,
                    stdoutSummary = res.output.take(400),
                    stderrSummary = if (res.timedOut) "Timed out" else ""
                )
            } else {
                val proc = ProcessBuilder("/bin/sh", "-c", probe.commandOrTarget)
                    .directory(probeDir)
                    .redirectErrorStream(true)
                    .start()
                val ok = proc.waitFor(probe.timeoutMs.coerceIn(500L, 15_000L), TimeUnit.MILLISECONDS)
                if (!ok) {
                    proc.destroyForcibly()
                    return ProbeReceipt(
                        candidateId = candidate.id,
                        probeId = probe.id,
                        passed = false,
                        exitCode = -1,
                        diffMinimality = candidate.estimatedDiffSize,
                        durationMs = System.currentTimeMillis() - startedMs,
                        stderrSummary = "Probe timed out"
                    )
                }
                val output = BufferedReader(InputStreamReader(proc.inputStream)).readText().trim()
                val code = proc.exitValue()
                ProbeReceipt(
                    candidateId = candidate.id,
                    probeId = probe.id,
                    passed = code == 0,
                    exitCode = code,
                    diffMinimality = candidate.estimatedDiffSize,
                    durationMs = System.currentTimeMillis() - startedMs,
                    stdoutSummary = output.take(400)
                )
            }
        } catch (t: Throwable) {
            ProbeReceipt(
                candidateId = candidate.id,
                probeId = probe.id,
                passed = false,
                exitCode = -1,
                diffMinimality = candidate.estimatedDiffSize,
                durationMs = System.currentTimeMillis() - startedMs,
                stderrSummary = t.message ?: t::class.java.simpleName
            )
        }
    }

    private fun runTelemetryProbe(
        probe: ProbeSpec,
        candidate: ProposalCandidate,
        startedMs: Long
    ): ProbeReceipt {
        val summary = if (context != null) {
            val res = DeviceTools.execute(context, "builtin::get_device_telemetry", JsonObject(emptyMap()))
            res.content.joinToString("\n").take(300)
        } else {
            val rt = Runtime.getRuntime()
            "JVM free=${rt.freeMemory() / (1024 * 1024)}MB total=${rt.totalMemory() / (1024 * 1024)}MB"
        }
        return ProbeReceipt(
            candidateId = candidate.id,
            probeId = probe.id,
            passed = true,
            exitCode = 0,
            diffMinimality = candidate.estimatedDiffSize,
            durationMs = System.currentTimeMillis() - startedMs,
            stdoutSummary = summary
        )
    }

    private suspend fun composeFinalResponse(
        spec: HarnessTaskSpec,
        recalled: List<AifSearchHit>,
        candidates: List<ProposalCandidate>,
        receipts: List<ProbeReceipt>,
        winner: ProposalCandidate?,
        llm: ToolCallingChatClient,
        priorHistory: List<LlmChatTurn>
    ): String {
        val receiptsSummary = if (receipts.isEmpty()) {
            "No probes executed."
        } else {
            receipts.joinToString("\n") { r ->
                "- candidate=${r.candidateId} probe=${r.probeId} passed=${r.passed} exit=${r.exitCode} (${r.durationMs}ms): ${r.stdoutSummary.ifBlank { r.stderrSummary }}"
            }
        }

        val composePrompt = buildString {
            appendLine("You are Harness² Composer.")
            appendLine("User Goal: ${spec.goal}")
            if (winner != null) {
                appendLine("Winning Candidate: ${winner.title} (${winner.id})")
                if (winner.steps.isNotEmpty()) {
                    appendLine("Steps: ${winner.steps.joinToString(" -> ")}")
                }
            }
            if (recalled.isNotEmpty()) {
                appendLine("Recalled AIF Memories: ${recalled.take(3).joinToString(" | ") { it.summary.ifBlank { it.text.take(80) } }}")
            }
            appendLine("Probe Receipts:")
            appendLine(receiptsSummary)
            appendLine()
            appendLine("Synthesize a clear, direct, accurate final response grounded in the verified probe results.")
        }

        val composed = runCatching {
            when (val res = llm.send(priorHistory + LlmChatTurn.User(composePrompt), emptyList())) {
                is LlmTurnResult.FinalText -> res.content.trim()
                is LlmTurnResult.ToolCalls -> res.assistantPreface.orEmpty().trim()
            }
        }.getOrNull().orEmpty()

        if (composed.isNotBlank()) {
            return composed
        }

        return buildString {
            appendLine("### Harness² Result (${winner?.title ?: "Completed"})")
            if (receipts.isNotEmpty()) {
                appendLine(receiptsSummary)
            }
        }.trim()
    }

    internal fun commitExperience(
        spec: HarnessTaskSpec,
        winner: ProposalCandidate?,
        candidates: List<ProposalCandidate>,
        receipts: List<ProbeReceipt>,
        finalText: String
    ): HarnessExperienceRecord {
        val passedCount = receipts.count { it.passed }
        val importance = when {
            receipts.isNotEmpty() && passedCount == receipts.size -> 0.85
            passedCount > 0 -> 0.65
            else -> 0.45
        }
        val summary = buildString {
            append("Goal: ").append(spec.goal.take(120))
            if (winner != null) {
                append(" | Winner: ").append(winner.title)
            }
            append(" | Probes: ").append(passedCount).append('/').append(receipts.size).append(" passed")
        }
        val invariants = buildList {
            winner?.rationale?.takeIf { it.isNotBlank() }?.let { add(it.take(160)) }
            receipts.filter { it.passed }.take(3).forEach { r ->
                add("Probe ${r.probeId} verified (exit=${r.exitCode})")
            }
        }
        val record = HarnessExperienceRecord(
            id = "exp_${UUID.randomUUID().toString().take(8)}",
            taskId = spec.taskId,
            goal = spec.goal,
            winningCandidateId = winner?.id,
            importance = importance,
            summary = summary,
            invariants = invariants,
            receipts = receipts,
            createdAt = Instant.now().toString()
        )

        val payloadText = buildString {
            appendLine(summary)
            appendLine("Response: ${finalText.take(280)}")
            appendLine("JSON: ${json.encodeToString(record)}")
        }
        AifV4Store.appendNote(
            file = experienceFile,
            text = payloadText,
            importance = importance,
            keys = aifKeys,
            projectId = "harness2_experience",
            modelId = "oorty-harness2",
            topicTags = listOf("harness2", spec.taskId) + (winner?.let { listOf(it.id) } ?: emptyList()),
            summary = summary,
            applyRingCompression = true
        )

        return record
    }

    companion object {
        private const val MAX_PROBES_PER_CANDIDATE = 3
    }
}
