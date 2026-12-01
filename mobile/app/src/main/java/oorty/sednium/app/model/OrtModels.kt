package oorty.sednium.app.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// -----------------------------------------------------------------------------
// ORT (SINGULAR COMPANION) KOTLIN SCHEMAS
// -----------------------------------------------------------------------------

@Serializable
enum class AuraStyle {
    @SerialName("subtle_pulse") SUBTLE_PULSE,
    @SerialName("phosphor_glow") PHOSPHOR_GLOW,
    @SerialName("amber_calm") AMBER_CALM,
    @SerialName("monochrome") MONOCHROME,
    @SerialName("pulse") PULSE,
    @SerialName("starlight") STARLIGHT,
    @SerialName("cosmic") COSMIC,
    @SerialName("neon") NEON,
    @SerialName("pastel") PASTEL,
    @SerialName("firefly") FIREFLY
}

@Serializable
enum class EyeStyle {
    @SerialName("attentive") ATTENTIVE,
    @SerialName("reflective") REFLECTIVE,
    @SerialName("analytical") ANALYTICAL,
    @SerialName("dormant") DORMANT,
    @SerialName("curious") CURIOUS,
    @SerialName("sleepy") SLEEPY,
    @SerialName("joyful") JOYFUL,
    @SerialName("sparkle") SPARKLE,
    @SerialName("zen") ZEN,
    @SerialName("mischief") MISCHIEF
}

@Serializable
enum class CompanionVoicePreset {
    @SerialName("editorial_calm") EDITORIAL_CALM,
    @SerialName("concise_engineer") CONCISE_ENGINEER,
    @SerialName("reflective_whisper") REFLECTIVE_WHISPER,
    @SerialName("gentle") GENTLE,
    @SerialName("cheerful") CHEERFUL,
    @SerialName("calm") CALM,
    @SerialName("curious") CURIOUS,
    @SerialName("whisper") WHISPER
}

@Serializable
data class OrtAppearance(
    val primaryColor: String = "#EC5E27",   // Sednium Orange
    val secondaryColor: String = "#FDFBF7", // Milk White
    val canvasColor: String = "#0F0F10",    // Dark Canvas
    val surfaceColor: String = "#18181B",   // Dark Surface
    val auraStyle: AuraStyle = AuraStyle.SUBTLE_PULSE,
    val eyeStyle: EyeStyle = EyeStyle.ATTENTIVE,
    val hairlineBorder: Boolean = true,
    val accessory: String = "none"
)

@Serializable
data class OrtVoiceConfig(
    val pitch: Float = 1.0f,
    val speed: Float = 1.0f,
    val preset: CompanionVoicePreset = CompanionVoicePreset.EDITORIAL_CALM
)

@Serializable
data class OrtPersona(
    val name: String = "Ort",
    val title: String = "Chief of Staff",
    val customPrompt: String = "",
    val warmth: Float = 0.6f,
    val rigor: Float = 0.95f,
    val verbosity: Float = 0.4f,
    val humor: Float = 0.4f,
    val chattiness: Float = 0.4f
)

@Serializable
data class OrtModelSelection(
    val provider: String = "local_gguf",
    val modelId: String = "qwen2.5-coder-7b",
    val isVisionCapable: Boolean = false,
    val allowDesktopAutomation: Boolean = false,
    val temperature: Float = 0.2f
)

@Serializable
data class OrtMemoryConfig(
    val enableAifPersistence: Boolean = true,
    val enableRagMemory: Boolean = true,
    val vaultTag: String = "oorty_vault",
    val coreRingWeightThreshold: Float = 0.70f
)

@Serializable
data class OrtConfig(
    val id: String = "ort_default",
    val version: String = "4.1.0",
    val appearance: OrtAppearance = OrtAppearance(),
    val voice: OrtVoiceConfig = OrtVoiceConfig(),
    val persona: OrtPersona = OrtPersona(),
    val model: OrtModelSelection = OrtModelSelection(),
    val memory: OrtMemoryConfig = OrtMemoryConfig(),
    val updatedAt: Long = System.currentTimeMillis()
)

@Serializable
data class OrtMessage(
    val id: String,
    val role: String, // "user", "ort", "system"
    val content: String,
    val thoughtReflection: String? = null,
    val timestamp: Long = System.currentTimeMillis(),
    val swarmForkId: String? = null,
    val aifBlockId: String? = null
)

@Serializable
data class OrtReminder(
    val id: String,
    val title: String,
    val description: String = "",
    val triggerTimestamp: Long = System.currentTimeMillis(),
    val isCompleted: Boolean = false,
    val linkedProject: String? = null,
    val priority: String = "medium", // "low", "medium", "high", "critical"
    val channel: String = "both"     // "mobile", "pc", "both"
)

// -----------------------------------------------------------------------------
// OORTS (PLURAL SWARM) KOTLIN SCHEMAS
// -----------------------------------------------------------------------------

@Serializable
enum class OortsRole {
    @SerialName("explorer") EXPLORER,
    @SerialName("architect") ARCHITECT,
    @SerialName("coder") CODER,
    @SerialName("auditor") AUDITOR,
    @SerialName("coordinator") COORDINATOR
}

@Serializable
enum class MissionCardState {
    @SerialName("ready") READY,
    @SerialName("working") WORKING,
    @SerialName("needs_you") NEEDS_YOU,
    @SerialName("review") REVIEW,
    @SerialName("verified") VERIFIED,
    @SerialName("failed") FAILED,
    @SerialName("cancelled") CANCELLED
}

@Serializable
enum class RiskLevel {
    @SerialName("read_only") READ_ONLY,
    @SerialName("low") LOW,
    @SerialName("medium") MEDIUM,
    @SerialName("high") HIGH,
    @SerialName("critical") CRITICAL
}

@Serializable
data class VerificationReceipt(
    val taskId: String,
    val command: String,
    val exitCode: Int,
    val durationMs: Long,
    val stdoutDigest: String,
    val timestamp: Long,
    val verifiedBy: String,
    val status: String // "verified", "failed"
)

@Serializable
data class PermissionRequest(
    val requestId: String,
    val taskId: String,
    val agentId: String,
    val toolName: String,
    val parameters: Map<String, JsonElement> = emptyMap(),
    val riskLevel: RiskLevel = RiskLevel.MEDIUM,
    val justification: String = "",
    val timestamp: Long = System.currentTimeMillis(),
    val status: String = "pending" // "pending", "allowed_once", "allowed_session", "denied"
)

@Serializable
data class OortsMissionCard(
    val id: String,
    val swarmId: String,
    val title: String,
    val description: String = "",
    val assignedRole: OortsRole,
    val assignedAgentId: String? = null,
    val state: MissionCardState = MissionCardState.READY,
    val dependencies: List<String> = emptyList(),
    val verificationCommand: String = "",
    val receipt: VerificationReceipt? = null,
    val permissionRequests: List<PermissionRequest> = emptyList(),
    val turnCount: Int = 0,
    val maxTurns: Int = 8,
    val worktreePath: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis()
)

@Serializable
data class SwarmManifest(
    val swarmId: String,
    val parentConversationId: String,
    val goal: String,
    val topology: String = "supervised_isolation",
    val cards: List<OortsMissionCard> = emptyList(),
    val globalTurnBudget: Int = 32, // Enforced via atomic turn leases
    val watchdogTimeoutSeconds: Int = 300, // Frozen/paused while card is in NEEDS_YOU state
    val createdAt: Long = System.currentTimeMillis()
)
