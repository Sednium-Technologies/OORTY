package oorty.sednium.app.model

import kotlinx.serialization.Serializable
import oorty.sednium.app.brand.SedniumBrandConfig

/**
 * Core domain models for Sednium Local Spaces.
 * Direct Kotlin port of the original `types.ts`.
 */

@Serializable enum class Role { USER, MODEL }

@Serializable enum class ChatMode { QUICK, THINKING, CODING }

@Serializable enum class ModelProvider {
    NONE, GOOGLE, OPENAI, ANTHROPIC, XAI, GROQ, OPENROUTER, NVIDIA, COMMANDCODE, LOCAL, CUSTOM, LOCAL_GGUF, LOCAL_LITERT, LOCAL_EXECUTORCH, LOCAL_ONNX, LOCAL_MNN, ROSETTE
}

@Serializable enum class AppTheme { LIGHT, DARK }

@Serializable enum class AttachmentType { IMAGE, TEXT }

@Serializable data class Attachment(
    val type: AttachmentType,
    val mimeType: String,
    val data: String,      // base64 (no prefix) for images, raw text for text files
    val name: String
)

@Serializable data class ToolCallState(
    val command: String,
    val isExecuting: Boolean,
    val success: Boolean
)

@Serializable data class Citation(
    val id: Int,
    val title: String,
    val domain: String,
    val url: String
)

@Serializable
enum class GenerativeMediaType {
    IMAGE, AUDIO, VIDEO
}

@Serializable
enum class GenerativeMediaState {
    QUEUED, GENERATING, COMPLETE, FAILED
}

@Serializable
data class GenerativeMediaResult(
    val type: GenerativeMediaType,
    val state: GenerativeMediaState = GenerativeMediaState.COMPLETE,
    val mediaUrl: String? = null,
    val prompt: String = "",
    val errorMessage: String? = null,
    val progress: Float = 1f,
    val durationSeconds: Float? = null,
    val width: Int? = null,
    val height: Int? = null,
    val currentStep: Int? = null,
    val totalSteps: Int? = null
)

@Serializable data class ChatMessage(
    val id: String,
    val role: Role,
    val content: String,
    val modelName: String? = null,
    val isError: Boolean = false,
    val attachments: List<Attachment> = emptyList(),
    val thought: String? = null,
    val isThinking: Boolean = false,
    val toolCalls: List<ToolCallState> = emptyList(),
    val citations: List<Citation> = emptyList(),
    val mediaResult: GenerativeMediaResult? = null,
    val parentMessageId: String? = null,
    // Performance Insights — populated once a model turn finishes streaming.
    val latencyMs: Long? = null,
    val tokensPerSecond: Float? = null,
    val thoughtDurationMs: Long? = null
)

@Serializable data class ChatSession(
    val id: String,
    val title: String,
    val messages: List<ChatMessage> = emptyList(),
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
    val isPinned: Boolean = false,
    val parentSessionId: String? = null,
    val forkedFromMessageId: String? = null,
    // Per-session generation overrides.
    val temperatureOverride: Float? = null,
    val topPOverride: Float? = null,
    val topKOverride: Int? = null,
    val maxTokensOverride: Int? = null,
    val systemInstructionOverride: String? = null
)

@Serializable data class MCPConfig(
    val id: String,
    val name: String,
    val url: String,
    val authToken: String? = null,
    // Names of tools (unqualified, as reported by tools/list) that the user has
    // explicitly disabled for this server. Disabled tools are filtered out of
    // McpServerManager.availableTools and therefore never offered to the model.
    val disabledTools: Set<String> = emptySet(),
    val enabled: Boolean = true
)

enum class McpConnectionStatus {
    CONNECTING, CONNECTED, ERROR
}

@Serializable
enum class CloudReasoningEffort {
    DEFAULT, LOW, MEDIUM, HIGH, MAX
}

@Serializable
enum class LocalReasoningEffort {
    AUTO, LOW, MEDIUM, HIGH, MAX, OFF
}

@Serializable
enum class LocalExecutionDevice(val displayName: String) {
    GPU("GPU (OpenCL / Vulkan)"),
    NPU("NPU (Neural Accelerator)"),
    CPU("CPU (High-Performance Cores)")
}

@Serializable
enum class LocalKvCacheQuant(val displayName: String) {
    AUTO("Auto / FP16"),
    Q8_0("Q8_0 (8-bit Quantized)"),
    Q4_0("Q4_0 (4-bit Quantized)")
}

@Serializable
enum class SocProfile(
    val displayName: String,
    val description: String,
    val recommendedThreads: Int
) {
    AUTO_DETECT(
        displayName = "Auto-Detect Hardware",
        description = "Dynamically inspects CPU clock frequency topology and GPU drivers at runtime.",
        recommendedThreads = 2
    ),
    DIMENSITY_DUAL(
        displayName = "MediaTek Dimensity 6000/700 / Helio G99",
        description = "2x Cortex-A76 Big Cores (CPUs 6, 7) + Mali-G57 MC2 GPU. Optimized for 2 threads.",
        recommendedThreads = 2
    ),
    DIMENSITY_QUAD(
        displayName = "MediaTek Dimensity 7000/8000 Series",
        description = "4x Cortex-A78/A715 Big Cores (CPUs 4-7) + Mali-G68/G610 GPU. Optimized for 4 threads.",
        recommendedThreads = 4
    ),
    SNAPDRAGON_MID(
        displayName = "Snapdragon 4/6/7s Series",
        description = "4x Cortex-A73/A78 Big Cores (CPUs 4-7) + Adreno 6xx/7xx GPU. Optimized for 4 threads.",
        recommendedThreads = 4
    ),
    SNAPDRAGON_FLAGSHIP(
        displayName = "Snapdragon 7+/8 Series Flagship",
        description = "4-6x Prime & Performance Cores + High-Power Adreno Vulkan/OpenCL. Optimized for 4-6 threads.",
        recommendedThreads = 4
    )
}

@Serializable data class SavedModelPreset(
    val id: String,
    val name: String,
    val provider: ModelProvider,
    val model: String,
    val chatMode: ChatMode,
    val systemInstruction: String,
    val temperature: Float? = null,
    val topP: Float? = null,
    val maxTokens: Int? = null,
    val cloudReasoningEffort: CloudReasoningEffort? = null,
    val localReasoningEffort: LocalReasoningEffort? = null
)

@Serializable enum class PluginType {
    EMBEDDING, OCR, SPEECH_STT_TTS, DEVICE_CONTROL, CODE_ASSISTANT, SYSTEM_1, TOOL_CALLING, DIFFUSION_IMAGE
}

@Serializable enum class PluginStatus {
    NOT_DOWNLOADED, DOWNLOADING, INSTALLED, ACTIVE, ERROR
}

@Serializable data class LocalPluginInfo(
    val id: String,
    val name: String,
    val type: PluginType,
    val huggingFaceRepo: String,
    val sizeMb: Int,
    val description: String,
    val capabilities: List<String>,
    val fileName: String,
    val downloadUrl: String = "",
    val isRecommended: Boolean = true,
    val status: PluginStatus = PluginStatus.NOT_DOWNLOADED,
    val downloadProgress: Float = 0f,
    val tag: String? = null
)

val DEFAULT_AVAILABLE_PLUGINS = listOf(
    LocalPluginInfo(
        id = "plugin_laya",
        name = "Laya Multilingual Classifier",
        type = PluginType.SYSTEM_1,
        huggingFaceRepo = "onnx-community/laya-multilingual-ONNX",
        sizeMb = 4,
        description = "High-speed non-autoregressive decision & text classifier (mmBERT). Evaluates state and candidate choices in a single forward pass with calibrated probability distributions across 100+ languages without hallucinations.",
        capabilities = listOf("Multilingual Classification", "Calibrated Option Scoring", "Zero-Hallucination Routing"),
        fileName = "model_fp16.onnx",
        downloadUrl = "https://huggingface.co/onnx-community/laya-multilingual-ONNX/resolve/main/onnx/model_fp16.onnx",
        isRecommended = true,
        status = PluginStatus.INSTALLED,
        downloadProgress = 1.0f
    ),
    LocalPluginInfo(
        id = "plugin_nyx_26",
        name = "Nyx 26",
        tag = "Our own LLM",
        type = PluginType.DIFFUSION_IMAGE,
        huggingFaceRepo = "Sednium / Nyx-26",
        sizeMb = 95,
        description = "Sednium in-house compact edge model. High-efficiency generation and local reasoning with ultra-low latency.",
        capabilities = listOf("Our own LLM", "Discrete Edge Synthesis", "Local Inference"),
        fileName = "nyx-26.onnx",
        downloadUrl = "https://huggingface.co/Bhoidy/nyx-26/resolve/main/nyx-26.onnx",
        isRecommended = true,
        status = PluginStatus.NOT_DOWNLOADED,
        downloadProgress = 0.0f
    ),
    LocalPluginInfo(
        id = "plugin_needle_3",
        name = "Needle 3 (Cactus Compute)",
        type = PluginType.TOOL_CALLING,
        huggingFaceRepo = "cactus-compute/needle-3-toolcalling",
        sizeMb = 120,
        description = "Specialized agentic tool-calling engine for fast function parsing, JSON schema validation, and tool invocation dispatch.",
        capabilities = listOf("Agentic Tool-Calling", "JSON Schema Validation", "Autonomous Dispatch"),
        fileName = "needle_3.onnx",
        downloadUrl = "https://huggingface.co/cactus-compute/needle-3-toolcalling/resolve/main/needle_3.onnx",
        isRecommended = true,
        status = PluginStatus.NOT_DOWNLOADED,
        downloadProgress = 0.0f
    ),
    LocalPluginInfo(
        id = "plugin_embedding_gemma_2",
        name = "EmbeddingGemma 2 (Dense RAG)",
        type = PluginType.EMBEDDING,
        huggingFaceRepo = "google/embeddinggemma-2b-it",
        sizeMb = 142,
        description = "Google EmbeddingGemma 2 dense text embedding model for zero-cloud semantic search, document retrieval, and vector embeddings.",
        capabilities = listOf("Dense Vector Embeddings", "Zero-Cloud RAG", "Cosine Similarity Search"),
        fileName = "embedding_gemma_2.tflite",
        downloadUrl = "https://huggingface.co/google/embeddinggemma-2b-it/resolve/main/model.tflite",
        isRecommended = true,
        status = PluginStatus.NOT_DOWNLOADED,
        downloadProgress = 0.0f
    ),
    LocalPluginInfo(
        id = "plugin_ocr",
        name = "Micro OCR Scanner",
        type = PluginType.OCR,
        huggingFaceRepo = "On-Device Document Extractor",
        sizeMb = 0,
        description = "High-speed on-device document scanner & image-to-text extractor. Silently extracts text from screenshots, receipts, notes & documents.",
        capabilities = listOf("Screenshot to Text", "Silent Background OCR", "Multi-column Extraction"),
        fileName = "got_ocr_micro.tflite",
        downloadUrl = "",
        isRecommended = true,
        status = PluginStatus.INSTALLED,
        downloadProgress = 1.0f
    ),
    LocalPluginInfo(
        id = "plugin_speech",
        name = "Whisper Neural STT (ONNX)",
        type = PluginType.SPEECH_STT_TTS,
        huggingFaceRepo = "openai/whisper-tiny-onnx",
        sizeMb = 39,
        description = "Offline neural speech-to-text transcriber powered by OpenAI Whisper Tiny compiled for ONNX Runtime Mobile (.ort). Delivers zero-cloud voice transcription and continuous hands-free voice mode.",
        capabilities = listOf("Offline Whisper STT (.ort)", "Hands-Free Voice Mode", "Phonetic Normalization"),
        fileName = "whisper_tiny_en.ort",
        downloadUrl = "https://huggingface.co/onnx-community/whisper-tiny/resolve/main/onnx/encoder_model.onnx",
        isRecommended = true,
        status = PluginStatus.INSTALLED,
        downloadProgress = 1.0f
    ),
    LocalPluginInfo(
        id = "plugin_embeddings",
        name = "All-MiniLM 384d Embeddings (ONNX)",
        type = PluginType.EMBEDDING,
        huggingFaceRepo = "sentence-transformers/all-MiniLM-L6-v2-onnx",
        sizeMb = 23,
        description = "High-speed 384-dimensional dense semantic vector embedder compiled for ONNX Runtime Mobile (.ort). Accelerates Markdown Vault RAG and semantic retrieval on-device.",
        capabilities = listOf("Obsidian Vault RAG", "384d Dense ONNX Vectors", "Zero-Cloud Semantic Search"),
        fileName = "all_minilm_l6_v2.ort",
        downloadUrl = "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx",
        isRecommended = true,
        status = PluginStatus.INSTALLED,
        downloadProgress = 1.0f
    ),
    LocalPluginInfo(
        id = "plugin_device_control",
        name = "Device Controller & App Linker",
        type = PluginType.DEVICE_CONTROL,
        huggingFaceRepo = "Native Android Integration",
        sizeMb = 0,
        description = "Autonomous bridge to Android apps (Obsidian, Termux, Chrome, Maps, YouTube), battery inspector, flashlight toggle, and clipboard automations.",
        capabilities = listOf("Open & Link Apps", "Flashlight & Battery Info", "Android System Intents"),
        fileName = "device_automator.json",
        downloadUrl = "",
        isRecommended = true,
        status = PluginStatus.INSTALLED,
        downloadProgress = 1.0f
    ),
    LocalPluginInfo(
        id = "plugin_code_assistant",
        name = "Qwen 2.5 0.5B Instruct",
        type = PluginType.CODE_ASSISTANT,
        huggingFaceRepo = "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
        sizeMb = 390,
        description = "Ultra-compact local reasoning and assistant model running fully offline via llama.cpp. Optimized for entry-level and low-spec hardware (2GB+ RAM).",
        capabilities = listOf("Runs on Low-End Hardware", "Offline Local Generation", "Zero-Cloud Dependency"),
        fileName = "qwen2.5-0.5b-instruct-q4_k_m.gguf",
        downloadUrl = "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
        isRecommended = true
    )
)

fun buildActivePluginsSystemPromptNotice(activePluginIds: Set<String>, installedPluginIds: Set<String>): String {
    val activeList = DEFAULT_AVAILABLE_PLUGINS.filter {
        activePluginIds.contains(it.id) && (installedPluginIds.contains(it.id) || it.status == PluginStatus.INSTALLED || it.sizeMb == 0)
    }
    if (activeList.isEmpty()) return ""

    val sb = StringBuilder("\n\n[Active On-Device Plugins & Capabilities]:\n")
    activeList.forEach { plugin ->
        sb.append("- ${plugin.name} (${plugin.type.name}): ${plugin.description}\n")
    }
    sb.append("Coordinate tool execution and hardware dispatch using these active local capabilities.")
    return sb.toString()
}

@Serializable
enum class AppFontOption(val displayName: String, val description: String) {
    URBANIST("Urbanist (Default)", "Clean geometric sans-serif matching Oorty PC"),
    CRIMSON_PRO("Crimson Pro", "Classic editorial serif typography"),
    SUPER_WARMING("Super Warming", "Warm handcrafted display font"),
    SYSTEM("System Default", "Standard Android system sans-serif")
}

@Serializable
enum class VoicePersona {
    WARM_CONVERSATIONAL, DEEP_CONFIDENT, ENERGETIC_DIRECT, SYSTEM_DEFAULT
}

@Serializable
enum class ReleaseChannel(val wireValue: String) {
    STABLE("stable"),
    PRERELEASE("prerelease");

    companion object {
        fun fromWireValue(raw: String?): ReleaseChannel =
            if (raw?.trim()?.equals("prerelease", ignoreCase = true) == true) PRERELEASE else STABLE
    }
}

@Serializable
data class ReleaseUpdateConfig(
    val repoSlug: String = SedniumBrandConfig.DEFAULT_GITHUB_REPO,
    val channel: ReleaseChannel = ReleaseChannel.STABLE,
    val autoCheck: Boolean = true,
    val trustedSignerSha256: String = ""
)

@Serializable
enum class RuntimeEngineKind {
    LLAMA_CPP, ONNXRUNTIME, LITERT, MNN, EXECUTORCH, CLOUDFLARED, BORE
}

@Serializable
data class RuntimeInstallReceipt(
    val engine: RuntimeEngineKind,
    val version: String,
    val sha256: String = "",
    val installedAtMs: Long = 0L,
    val sourcePackage: String = "",
    val active: Boolean = true
)

@Serializable data class AppSettings(
    val theme: AppTheme = AppTheme.LIGHT,
    val appFont: AppFontOption = AppFontOption.URBANIST,
    val provider: ModelProvider = ModelProvider.LOCAL_GGUF,

    val chatMode: ChatMode = ChatMode.QUICK,
    val enableTools: Boolean = true,
    val mcpServers: List<MCPConfig> = emptyList(),
    val mcpDisclaimerAcknowledged: Boolean = false,
    val skills: List<Skill> = emptyList(), // Changed to Skill to be serializable safely
    val savedPresets: List<SavedModelPreset> = emptyList(),
    val activePresetId: String? = null,

    val hasCompletedPluginOnboarding: Boolean = false,
    val installedPluginIds: Set<String> = emptySet(),
    val activePluginIds: Set<String> = setOf("plugin_ocr", "plugin_speech", "plugin_embeddings", "plugin_device_control"),
    val enableSilentOcr: Boolean = true,
    val enableSpeechTts: Boolean = true,
    val enableContinuousVoice: Boolean = true,
    val voicePersona: VoicePersona = VoicePersona.WARM_CONVERSATIONAL,
    val ttsSpeechRate: Float = 1.0f,
    val ttsPitch: Float = 1.0f,
    val geminiLiveVoice: String = "Aoede",

    val model: String = "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    val quickSystemInstruction: String = "You are Oorty, a fast, intelligent AI workspace assistant on Android. Provide direct, accurate, and concise answers in clean Markdown without unnecessary fluff, preamble, or conversational filler.",
    val thinkingSystemInstruction: String = "You are Oorty, a deep analytical reasoning assistant. Enclose your internal chain-of-thought analysis strictly inside <thought>...</thought> (or <think>...</think>) tags. Output only your clear, finalized, well-structured answer outside of the thought tags.",
    val codingSystemInstruction: String = "You are Oorty, an elite software engineering assistant. Provide robust, clean, bug-free, production-grade code with clean syntax, proper idiomatic patterns, and minimal prose.",
    val temperature: Float = 0.7f,
    val topP: Float = 0.9f,
    val topK: Int = 40,
    val maxTokens: Int = 4096,
    val cloudReasoningEffort: CloudReasoningEffort = CloudReasoningEffort.DEFAULT,
    val localReasoningEffort: LocalReasoningEffort = LocalReasoningEffort.AUTO,
    val socProfile: SocProfile = SocProfile.AUTO_DETECT,
    val localCpuThreads: Int = 2,
    val localDeviceBackend: LocalExecutionDevice = LocalExecutionDevice.GPU,
    val localKvCacheQuant: LocalKvCacheQuant = LocalKvCacheQuant.AUTO,
    val localContextSize: Int = 4096,
    val localTemperature: Float = 0.7f,
    val localTopP: Float = 0.9f,

    val enableHistory: Boolean = true,
    val showPerformanceStats: Boolean = true,
    val historyLimit: Int = 50,
    val autoGenerateTitle: Boolean = true,

    val googleApiKey: String = "",
    val openaiApiKey: String = "",
    val anthropicApiKey: String = "",
    val xaiApiKey: String = "",
    val groqApiKey: String = "",
    val openRouterApiKey: String = "",
    val nvidiaApiKey: String = "",
    val rosetteApiKey: String = "",
    val commandCodeApiKey: String = "",

    val localBaseUrl: String = "http://localhost:11434/v1",
    val customBaseUrl: String = "",
    val customApiKey: String = "",
    val ggufModelUri: String = "",
    val ggufModelPath: String = "",
    val litertModelUri: String = "",
    val litertModelPath: String = "",
    val useSerifFont: Boolean = false,
    val leanLocalPrompts: Boolean = true,
    val harness2Enabled: Boolean = false,
    val allowLocalWorkspaceTools: Boolean = false,
    val updateConfig: ReleaseUpdateConfig = ReleaseUpdateConfig(),
    val rosetteBaseUrl: String = SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL,
    val rosetteScopedKey: String = "",
    val runtimeReceipts: Map<String, RuntimeInstallReceipt> = emptyMap()
) {
    val currentSystemInstruction: String
        get() {
            if (leanLocalPrompts && (provider == ModelProvider.LOCAL || provider == ModelProvider.LOCAL_GGUF || provider == ModelProvider.LOCAL_LITERT || provider == ModelProvider.LOCAL_EXECUTORCH || provider == ModelProvider.LOCAL_MNN || provider == ModelProvider.LOCAL_ONNX)) {
                return "You are Oorty, a fast, helpful local AI assistant. Answer concisely, cleanly, and directly without preamble or fluff."
            }
            return when (chatMode) {
                ChatMode.QUICK -> quickSystemInstruction
                ChatMode.THINKING -> thinkingSystemInstruction
                ChatMode.CODING -> codingSystemInstruction
            }
        }

    fun applyChatMode(newMode: ChatMode): AppSettings = when (newMode) {
        ChatMode.QUICK -> copy(
            chatMode = ChatMode.QUICK,
            cloudReasoningEffort = CloudReasoningEffort.LOW,
            localReasoningEffort = LocalReasoningEffort.LOW,
            temperature = 0.5f,
            topP = 0.9f,
            maxTokens = 2048
        )
        ChatMode.THINKING -> copy(
            chatMode = ChatMode.THINKING,
            cloudReasoningEffort = CloudReasoningEffort.HIGH,
            localReasoningEffort = LocalReasoningEffort.HIGH,
            temperature = 0.7f,
            topP = 0.95f,
            maxTokens = 8192
        )
        ChatMode.CODING -> copy(
            chatMode = ChatMode.CODING,
            cloudReasoningEffort = CloudReasoningEffort.MEDIUM,
            localReasoningEffort = LocalReasoningEffort.MEDIUM,
            temperature = 0.2f,
            topP = 0.95f,
            maxTokens = 8192
        )
    }
}

@Serializable data class GgufModelInfo(
    val fileName: String,
    val fileSizeBytes: Long = 0L,
    val estimatedParamsBillion: Float = 1.0f,
    val quantType: String = "Q4_K_M"
)

@Serializable data class Skill(val id: String, val name: String, val content: String)


enum class ModelIconType {
    TEXT, CODE, AGENT, IMAGE, VIDEO, AUTO, LIGHTNING
}

data class ModelOption(val id: String, val label: String, val icon: ModelIconType = ModelIconType.TEXT)

// `ModelIconType.IMAGE` above is a UI category (speed/tier/specialty), not a
// reliable capability flag — most flagship models across every provider
// here (Gemini, GPT, Claude, Grok, etc.) actually DO support image input
// despite being tagged LIGHTNING/AGENT/CODE for speed instead. Rather than
// try to maintain an allowlist of "known vision models" that goes stale the
// moment a provider ships a new one, this defaults to assuming vision
// support and only flags the handful of model families that are clearly
// NOT multimodal (audio transcription, embeddings, moderation, TTS). It's
// used purely to show a soft warning before sending, never to block the
// attach button or the send action — we genuinely can't be certain, and
// the provider's own error response is still the ground truth.
private val KNOWN_NON_VISION_PATTERNS = listOf("whisper", "embed", "moderation", "-tts", "rerank")

fun isLikelyVisionCapable(modelId: String): Boolean {
    val lower = modelId.lowercase()
    return KNOWN_NON_VISION_PATTERNS.none { lower.contains(it) }
}

data class ProviderInfo(val displayName: String, val defaultUrl: String, val apiLink: String = "", val popularModels: List<ModelOption> = emptyList())

/** Mirrors PROVIDER_CONFIG from constants.ts */
val PROVIDER_CONFIG: Map<ModelProvider, ProviderInfo> = mapOf(
    ModelProvider.NONE to ProviderInfo(
        "Select Provider", 
        "", 
        "",
        emptyList()
    ),
    ModelProvider.ROSETTE to ProviderInfo(
        "Sednium Rosette",
        SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL,
        "${SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL}/vault",
        listOf(
            ModelOption("rosette-auto", "Rosette Auto (Waterfall)", ModelIconType.AUTO),
            ModelOption("rosette-orchestrate", "Rosette Multi-Agent Orchestrator", ModelIconType.AGENT),
            ModelOption("gpt-4o", "GPT-4o (via Rosette)", ModelIconType.AUTO),
            ModelOption("claude-3-5-sonnet-20241022", "Claude 3.5 Sonnet (via Rosette)", ModelIconType.CODE),
            ModelOption("deepseek-chat", "DeepSeek Chat (via Rosette)", ModelIconType.LIGHTNING)
        )
    ),
    ModelProvider.GOOGLE to ProviderInfo(
        "Google Gemini", 
        "https://generativelanguage.googleapis.com", 
        "https://aistudio.google.com/app/apikey", 
        listOf(
            ModelOption("gemini-2.0-flash-exp", "Gemini 2.0 Flash Live (Audio/Voice)", ModelIconType.LIGHTNING),
            ModelOption("gemini-2.0-flash-realtime", "Gemini 2.0 Realtime Live", ModelIconType.LIGHTNING),
            ModelOption("gemini-3.1-flash-live", "Gemini 3.1 Flash Live", ModelIconType.LIGHTNING),
            ModelOption("gemini-3.5-flash", "Gemini 3.5 Flash", ModelIconType.LIGHTNING),
            ModelOption("gemini-3.1-pro-preview", "Gemini 3.1 Pro Preview", ModelIconType.AGENT),
            ModelOption("gemini-2.5-flash", "Gemini 2.5 Flash", ModelIconType.LIGHTNING),
            ModelOption("gemini-transcribe-3", "Gemini Transcribe 3", ModelIconType.VIDEO),
            ModelOption("gemma-4-31b", "Gemma 4 31B", ModelIconType.CODE)
        )
    ),
    ModelProvider.OPENAI to ProviderInfo(
        "OpenAI", 
        "https://api.openai.com/v1", 
        "https://platform.openai.com/api-keys",
        listOf(
            ModelOption("gpt-5.4-thinking", "GPT-5.4 Thinking", ModelIconType.AGENT),
            ModelOption("gpt-5.4-pro", "GPT-5.4 Pro", ModelIconType.CODE),
            ModelOption("gpt-5.4-standard", "GPT-5.4 (Standard)", ModelIconType.AUTO),
            ModelOption("gpt-5.4-mini", "GPT-5.4 Mini / Nano", ModelIconType.LIGHTNING),
            ModelOption("gpt-oss-120b", "gpt-oss-120b", ModelIconType.CODE)
        )
    ),
    ModelProvider.ANTHROPIC to ProviderInfo(
        "Anthropic Claude", 
        "https://api.anthropic.com/v1", 
        "https://console.anthropic.com/settings/keys",
        listOf(
            ModelOption("claude-fable-5", "Claude Fable 5", ModelIconType.AGENT),
            ModelOption("claude-opus-4.8", "Claude Opus 4.8", ModelIconType.TEXT),
            ModelOption("claude-sonnet-4.6", "Claude Sonnet 4.6", ModelIconType.CODE),
            ModelOption("claude-haiku-4.5", "Claude Haiku 4.5", ModelIconType.LIGHTNING)
        )
    ),
    ModelProvider.XAI to ProviderInfo(
        "xAI Grok", 
        "https://api.x.ai/v1", 
        "https://console.x.ai/",
        listOf(
            ModelOption("grok-4.3", "Grok 4.3", ModelIconType.AGENT),
            ModelOption("grok-4.20-reasoning", "Grok 4.20 Reasoning", ModelIconType.AGENT),
            ModelOption("grok-build-0.1", "grok-build-0.1", ModelIconType.CODE),
            ModelOption("grok-4.20-non-reasoning", "Grok 4.20 Non-Reasoning", ModelIconType.LIGHTNING),
            ModelOption("grok-1.5-vision", "Grok 1.5 Vision", ModelIconType.IMAGE)
        )
    ),
    ModelProvider.GROQ to ProviderInfo(
        "Groq", 
        "https://api.groq.com/openai/v1", 
        "https://console.groq.com/keys",
        listOf(
            ModelOption("llama-4-scout-17b", "Llama 4 Scout 17B", ModelIconType.LIGHTNING),
            ModelOption("llama-3.3-70b", "Llama 3.3 70B", ModelIconType.LIGHTNING),
            ModelOption("qwen-3-32b", "Qwen 3 32B", ModelIconType.CODE),
            ModelOption("kimi-k2-instruct", "Kimi K2 Instruct", ModelIconType.AGENT),
            ModelOption("whisper-large-v3", "Whisper Large V3", ModelIconType.VIDEO)
        )
    ),
    ModelProvider.OPENROUTER to ProviderInfo(
        "OpenRouter", 
        "https://openrouter.ai/api/v1", 
        "https://openrouter.ai/keys",
        listOf(
            ModelOption("owl-alpha", "Owl Alpha", ModelIconType.AGENT),
            ModelOption("nex-n2-pro", "Nex-N2-Pro", ModelIconType.AGENT),
            ModelOption("laguna-m.1", "Laguna M.1 (Poolside)", ModelIconType.CODE),
            ModelOption("laguna-xs.2", "Laguna XS.2 (Poolside)", ModelIconType.CODE),
            ModelOption("deepseek-v4-flash", "DeepSeek V4 Flash", ModelIconType.LIGHTNING)
        )
    ),
    ModelProvider.NVIDIA to ProviderInfo(
        "NVIDIA NIM", 
        "https://integrate.api.nvidia.com/v1", 
        "https://build.nvidia.com/explore/discover",
        listOf(
            ModelOption("minimax/minimax-m3.1", "MiniMax M3.1 (Subagent Harness)", ModelIconType.AGENT),
            ModelOption("nemotron-3-super-120b", "Nemotron 3 Super 120B", ModelIconType.AGENT),
            ModelOption("nemotron-3-ultra-550b", "Nemotron 3 Ultra 550B", ModelIconType.AGENT),
            ModelOption("nemotron-3-nano-omni-30b", "Nemotron 3 Nano Omni 30B", ModelIconType.IMAGE),
            ModelOption("nemotron-nano-12b-v2-vl", "Nemotron Nano 12B v2 VL", ModelIconType.VIDEO),
            ModelOption("cosmos3-nano", "Cosmos3-Nano", ModelIconType.VIDEO)
        )
    ),
    ModelProvider.COMMANDCODE to ProviderInfo(
        "Command Code",
        "https://api.commandcode.ai/provider/v1",
        "https://commandcode.ai",
        listOf(
            ModelOption("anthropic/claude-3-7-sonnet", "Claude 3.7 Sonnet", ModelIconType.AGENT),
            ModelOption("anthropic/claude-3-5-sonnet", "Claude 3.5 Sonnet", ModelIconType.AGENT),
            ModelOption("openai/gpt-4o", "GPT-4o", ModelIconType.AUTO),
            ModelOption("openai/o1", "o1", ModelIconType.AGENT),
            ModelOption("deepseek/deepseek-r1", "DeepSeek R1", ModelIconType.AGENT),
            ModelOption("deepseek/deepseek-v3", "DeepSeek V3", ModelIconType.LIGHTNING),
            ModelOption("qwen/qwen-2.5-coder-32b", "Qwen 2.5 Coder 32B", ModelIconType.CODE)
        )
    ),
    ModelProvider.LOCAL to ProviderInfo("Local Server", "http://localhost:11434/v1"),
    ModelProvider.CUSTOM to ProviderInfo("Custom Endpoint", ""),
    ModelProvider.LOCAL_GGUF to ProviderInfo(
        "Local GGUF",
        "",
        "",
        listOf(
            ModelOption("qwen2.5-3b-instruct-q4_k_m.gguf", "Qwen 2.5 3B Instruct", ModelIconType.LIGHTNING),
            ModelOption("phi-3.5-mini-instruct-q4_k_m.gguf", "Phi-3.5 Mini 3.8B Instruct", ModelIconType.AGENT),
            ModelOption("qwen2.5-0.5b-instruct-q4_k_m.gguf", "Qwen 2.5 0.5B (Ultra-Fast)", ModelIconType.LIGHTNING)
        )
    ),
    ModelProvider.LOCAL_LITERT to ProviderInfo(
        "Google LiteRT",
        "",
        "",
        emptyList()
    ),
    ModelProvider.LOCAL_EXECUTORCH to ProviderInfo(
        "ExecuTorch (.pte)",
        "",
        "",
        listOf(
            ModelOption("qwen2.5-vl-3b-instruct.pte", "Qwen 2.5 VL 3B Multimodal (ExecuTorch)", ModelIconType.IMAGE),
            ModelOption("llama-3.2-3b-instruct.pte", "Llama 3.2 3B Instruct (ExecuTorch)", ModelIconType.AGENT)
        )
    ),
    ModelProvider.LOCAL_ONNX to ProviderInfo(
        "ONNX Mobile (.ort)",
        "",
        "",
        listOf(
            ModelOption("all-minilm-l6-v2.ort", "MiniLM 384d Embeddings (ONNX)", ModelIconType.AGENT),
            ModelOption("whisper-tiny-en.ort", "Whisper Tiny Voice STT (ONNX)", ModelIconType.TEXT),
            ModelOption("phi-3.5-mini-instruct.ort", "Phi-3.5 Mini (ONNX Mobile)", ModelIconType.LIGHTNING)
        )
    ),
    ModelProvider.LOCAL_MNN to ProviderInfo(
        "Alibaba MNN (.mnn)",
        "",
        "",
        listOf(
            ModelOption("qwen2.5-3b-instruct.mnn", "Qwen 2.5 3B (MNN CPU Max)", ModelIconType.LIGHTNING),
            ModelOption("phi-3.5-mini-instruct.mnn", "Phi-3.5 Mini (MNN CPU Max)", ModelIconType.AGENT)
        )
    )
)

fun ModelProvider.isLocal(): Boolean = this in listOf(
    ModelProvider.LOCAL,
    ModelProvider.LOCAL_GGUF,
    ModelProvider.LOCAL_LITERT,
    ModelProvider.LOCAL_EXECUTORCH,
    ModelProvider.LOCAL_ONNX,
    ModelProvider.LOCAL_MNN
)

fun resolveModelDisplayName(provider: ModelProvider, modelId: String): String {
    val config = PROVIDER_CONFIG[provider]
    val matched = config?.popularModels?.find { it.id.equals(modelId, ignoreCase = true) }
    if (matched != null) return matched.label

    // If local file path or URI, extract the file name
    if (modelId.contains("/") || modelId.contains("%2F")) {
        val decoded = try { java.net.URLDecoder.decode(modelId, "UTF-8") } catch (e: Exception) { modelId }
        val filename = decoded.substringAfterLast("/").substringAfterLast("%2F").takeIf { it.isNotBlank() }
        if (filename != null) return filename
    }

    if (modelId.isNotBlank()) {
        val provName = config?.displayName
        return if (provName != null && !modelId.contains(provName, ignoreCase = true) && !provName.contains(modelId, ignoreCase = true)) {
            "$modelId ($provName)"
        } else {
            modelId
        }
    }
    return config?.displayName ?: "Oorty AI"
}

fun baseUrlForProvider(settings: AppSettings, provider: ModelProvider): String {
    return when (provider) {
        ModelProvider.ROSETTE -> settings.rosetteBaseUrl.ifBlank { SedniumBrandConfig.ROSETTE_DEFAULT_BASE_URL }
        ModelProvider.LOCAL -> settings.localBaseUrl.ifBlank { "http://localhost:11434/v1" }
        ModelProvider.CUSTOM -> {
            val custom = settings.customBaseUrl.trim()
            if (custom.isNotBlank()) custom else settings.localBaseUrl.ifBlank { "http://localhost:11434/v1" }
        }
        else -> PROVIDER_CONFIG[provider]?.defaultUrl ?: ""
    }
}

