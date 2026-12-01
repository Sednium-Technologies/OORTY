# Ort & Oorts System Architecture Blueprint

**Document Class**: Production Engineering Architecture Specification  
**Author**: Sednium Technologies Systems Architecture Group (`teamwork_worker_1`)  
**Target Platform**: Oorty Sovereign Computing Platform (Desktop Tauri + Mobile Android)  
**Date**: November 2026  
**Status**: APPROVED // IMPLEMENTATION BLUEPRINT  

---

## 1. Architectural Philosophy & Dual-Entity Separation

Modern developer platforms fail when they conflate conversational continuity with task execution. A conversational companion that tries to directly execute multi-file refactors in its primary context window suffers from context bloat, prompt degradation, and erratic personality shifts. Conversely, an execution swarm without a unified companion interface leaves the human operator overwhelmed by fragmented agent notifications and uncoordinated tool logs.

Oorty resolves this fundamental tension through the **Dual-Entity Sovereign Architecture**:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        OORTY SOVEREIGN COMPUTING PLATFORM                              │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│   HUMAN OPERATOR                                                                       │
│         ▲                                                                              │
│         │ High-Level Intent Dialogue & Architectural Direction                         │
│         ▼                                                                              │
│ ┌──────────────────────────────────────────────────────────────────────────────────┐   │
│ │                              ORT (SINGULAR COMPANION)                            │   │
│ │  • Role: Sovereign Companion, Personal Chief of Staff, Long-Term Memory Anchor   │   │
│ │  • Cognitive Engine: AIF v4.1 Orbital Memory (INT16_CORE, INT8_RING, INT2_CRUST) │   │
│ │  • State Space: Dormant ──► Listening ──► Reflecting ──► Delegating ──► Guarding │   │
│ │  • Persona: Calm, reflective, deslopped, systems engineer poise                  │   │
│ └─────────────────────────────────────────┬────────────────────────────────────────┘   │
│                                           │                                            │
│                                           │ Dispatches SwarmManifest                   │
│                                           │ Receives VerificationReceipt               │
│                                           ▼                                            │
│ ┌──────────────────────────────────────────────────────────────────────────────────┐   │
│ │                               OORTS (PLURAL SWARM)                               │   │
│ │  • Role: High-Throughput Deterministic Multi-Agent Execution Swarm               │   │
│ │  • Coordination: Kanban Mission Board (Ready ──► Working ──► Review ──► Verified)│   │
│ │  • Verification: Independent Programmatic Receipts (Real test exit codes)        │   │
│ │  • Isolation: Git worktrees (`.oorty/worktrees/`) & Dedicated Process Sandbox    │   │
│ │  • Subagents: Explorer (Read-only AST), Architect, Coder, Auditor (Verifier)     │   │
│ └──────────────────────────────────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Ort (Singular Companion) Domain Model & Lifecycle

### 2.1 Role & Responsibilities
**Ort** is the singular, durable companion entity in Oorty. Ort is not an ephemeral chatbot session; it is an enduring digital Chief of Staff that lives across both the user's desktop workstation and mobile device.
- **Personal Continuity**: Preserves user preferences, project conventions, architectural guidelines, and conversational history across restarts.
- **Intent Parsing & Decomposition**: Translates high-level, ambiguous developer instructions into structured, executable specifications.
- **Proactive Background Ingestion**: Evaluates inbound repository changes, file watcher events, and calendar schedules, surfacing synthesized briefings without user interruption.
- **AIF Cognitive Memory Integration**: Employs AIF v4.1 orbital rings to guarantee that all memories are inspectable, editable, and free from black-box context rot.

### 2.2 Ort State Machine
Ort transitions through five deterministic lifecycle states:

```mermaid
stateDiagram-v2
    [*] --> Dormant
    Dormant --> Listening : User Ingress / Background Event
    Listening --> Reflecting : Intent Ingestion Complete
    Reflecting --> Delegating : Task Requires Swarm Execution
    Reflecting --> Listening : Direct Conversational Response
    Delegating --> Guarding : Swarm Manifest Dispatched
    Guarding --> Reflecting : Verification Receipt Arrived
    Guarding --> Listening : User Interruption / Cancel
    Listening --> Dormant : Idle Timeout (300s)
```

1. **`Dormant`**: Baseline resting state. Low-power idle. Ambient background listeners monitor filesystem changes, LAN sync signals, or scheduled cron routines.
2. **`Listening`**: Actively ingesting input from the human operator (keyboard lexical input, voice stream) or an external inbound webhook.
3. **`Reflecting`**: Reasoning over the input. Ort queries AIF orbital memory (`INT16_CORE` invariants and `INT8_RING` active constraints), performs semantic RAG retrieval against local Markdown vaults, and decides whether the intent can be resolved via direct dialogue or requires spawning an Oorts swarm.
4. **`Delegating`**: Constructing an immutable `SwarmManifest`. Ort establishes task objectives, execution budgets (maximum turns and tokens), safety policies, and required verification commands.
5. **`Guarding`**: Supervising swarm execution. Ort acts as the human's safety guardian: intercepting high-risk tool requests, monitoring turn budgets, and enforcing progress deadlines until an independent `VerificationReceipt` is received.

### 2.3 Ort Memory Architecture: AIF v4.1 Orbital Rings
Unlike closed SaaS companions with opaque memory graphs, Ort's cognitive memory is stored entirely within local **AIF v4.1 orbital rings** (`default_project.ai`), providing full user inspectability:

```
┌────────────────────────────────────────────────────────────────────────┐
│                     ORT AIF v4.1 COGNITIVE MEMORY                      │
├────────────────────────────────────────────────────────────────────────┤
│ 1. INT16_CORE (Weight: 0.70 - 1.00)                                    │
│    • Inviolable architectural principles & core system constraints     │
│    • User identity, coding styles, language preferences                │
│    • Synchronized across projects via `bridge_nexus.ai`                │
│    • Immutable during routine execution; edited strictly by user      │
├────────────────────────────────────────────────────────────────────────┤
│ 2. INT8_RING (Weight: 0.30 - 0.69)                                     │
│    • Active project constraints, architectural decisions, ADR summaries│
│    • Recently completed milestone notes, bug fix summaries             │
│    • Periodically pruned and compacted to conserve token budget        │
├────────────────────────────────────────────────────────────────────────┤
│ 3. INT2_CRUST (Weight: 0.00 - 0.29)                                    │
│    • Ephemeral execution traces, transient tool output summaries       │
│    • Automatically flushed or discarded upon session boundary          │
├────────────────────────────────────────────────────────────────────────┤
│ VOLATILE SCRATCH (Signal Trap Buffer)                                  │
│    • Armed prior to multi-agent task dispatch (`aif scratch`)          │
│    • Flushes to INT16_CORE with [PAUSED_MID_TASK] on SIGINT/SIGTERM    │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Oorts (Plural Swarm) Coordination Protocol & State Machine

### 3.1 Role & Responsibilities
**Oorts** is the distributed multi-agent swarm runtime executed on behalf of Ort. When complex development workflows arise—such as parallel codebase sweeps, architectural refactors, multi-model code bakeoffs, or regression audits—Ort instantiates an Oorts cluster.
- **Deterministic Coordination**: Uses a Kanban Mission Board state machine rather than open-ended group chats.
- **Role Taxonomy**:
  - `Oort-Explorer`: Read-only AST analysis, filesystem searching, dependency mapping.
  - `Oort-Architect`: Interface contracts, type signatures, module decomposition.
  - `Oort-Coder`: Localized code generation, patch writing, unit test authoring.
  - `Oort-Auditor`: Independent adversarial verification, static analysis, receipt signing.
- **Execution Containment**: Subagents operate in dedicated git worktrees (`.oorty/worktrees/<task_id>`) to prevent filesystem race conditions.
- **Independent Programmatic Receipts**: A task cannot be completed based on an agent's assertion; it requires independent test execution.

### 3.2 Oorts Mission Board State Machine

```mermaid
stateDiagram-v2
    [*] --> Ready : Ort Dispatches SwarmManifest
    Ready --> Working : Worker Claims Mission Card
    Working --> NeedsYou : Permission Broker Interception (High Risk)
    NeedsYou --> Working : User Approves Action
    NeedsYou --> Cancelled : User Rejects Action (Abort Card)
    NeedsYou --> Ready : User Rejects Action (Rollback Step)
    Working --> Review : Subagent Asserts Work Complete
    Working --> Failed : Turn Budget Exceeded (turnCount >= maxTurns)
    Review --> Verified : Programmatic Receipt Engine Returns Exit 0
    Review --> Working : Verification Failed (Retries Remaining)
    Review --> Failed : Max Verification Retries Exhausted
    Verified --> [*] : Card Archived & Memory Synced to Ort (Terminal)
    Failed --> [*] : Card Terminated with Error Receipt (Terminal)
    Cancelled --> [*] : Card Aborted by User (Terminal)
```

1. **`Ready`**: The card is queued on the Mission Board. Dependencies are verified. Any worker with the required role and capability may claim the card after acquiring an atomic turn budget lease.
2. **`Working`**: An active subagent is executing tools within an isolated git worktree. Telemetry (tool calls, memory usage, CPU time) streams to the desktop and mobile interfaces. If the card exhausts its maximum turn limit (`turnCount >= maxTurns`), it transitions directly to `Failed` to prevent non-terminating retry loops.
3. **`Needs You`**: The agent has encountered an operation requiring elevated privileges (e.g., executing raw bash commands, writing outside designated workspace, making outbound network requests). The Permission Broker suspends the worker process until the user decides (`Allow Once`, `Allow for Session`, `Deny`).
   - **Watchdog Suspension**: While in `Needs You`, the card's `watchdogTimeoutSeconds` (and the swarm-level watchdog) is **explicitly paused**. The countdown is frozen and resumes only after the human operator acts, preventing false-positive swarm aborts during deliberate human code inspection.
   - **Operator Decision Paths**:
     - *Approve (`Allow Once` / `Allow Session`)*: Card transitions back to `Working`.
     - *Rollback Step*: Card rolls back current unapproved tool call and returns to `Ready` for a replanned step.
     - *Abort Card*: Operator rejects the action entirely; card transitions to `Cancelled`.
4. **`Review`**: The subagent has finished its edits and claims the objective is met.
5. **`Verified`**: The Oorts runtime independently executes the verification command (`cargo test`, `pytest`, linter). Only when the process exits with code `0` is the card stamped with an immutable `VerificationReceipt` and marked complete (`Verified` terminal state).
6. **`Failed`**: Terminal failure state. A card transitions to `Failed` when its per-card turn budget is exhausted (`turnCount >= maxTurns`), or when maximum verification retries in `Review` are exhausted. An error receipt is signed, the failure is reported to Ort, and dependent cards are prevented from cascading failures.
7. **`Cancelled`**: Terminal cancellation state. A card transitions to `Cancelled` when an operator explicitly aborts the task from the desktop or mobile interface, or rejects an unresolvable permission request. Any associated git worktrees are safely cleaned up.

#### 3.2.1 Turn Budget Allocation & Concurrency Reservation
To guarantee swarm liveness and prevent greedy upstream workers from starving downstream verification tasks:
- **Global Budget Ceiling**: Each swarm execution defines a strict `globalTurnBudget` (default: 32 turns in `SwarmManifest`).
- **Atomic Turn Leases**: Before claiming a card from `Ready` to `Working`, the Oorts Swarm Manager atomically reserves a turn lease (`card.maxTurns`, default: 8 turns).
- **Concurrency Clamping & Queueing**:
  - If $\sum_{\text{active}} \text{card.maxTurns} + \text{requested.maxTurns} > \text{globalTurnBudget}$, the Swarm Manager evaluates the unallocated balance:
    $$\text{remainingBudget} = \text{globalTurnBudget} - \sum_{\text{active}} \text{card.maxTurns}$$
  - If $\text{remainingBudget} \ge 2$, the card's `maxTurns` is dynamically clamped to $\text{remainingBudget}$.
  - If $\text{remainingBudget} < 2$, the card remains queued in `Ready` until an active card terminates (`Verified`, `Failed`, or `Cancelled`), returning any unused turns back to the global pool.
- This reservation mechanism prevents concurrency starvation where multiple parallel explorers/coders deplete the budget before `Auditor` cards can execute test commands.

### 3.3 Driver Normalization Layer
Oorts normalizes communication across diverse local agent CLIs and remote APIs:

```
┌────────────────────────────────────────────────────────────────────────┐
│                     OORTS DRIVER NORMALIZATION LAYER                   │
├────────────────────────────────────────────────────────────────────────┤
│ Inbound Streams:                                                       │
│ • Claude Code CLI (ANSI streams, interactive prompts)                  │
│ • OpenAI Codex CLI (JSON-RPC events, AST diffs)                        │
│ • Grok CLI (WSS streaming tokens)                                      │
│ • Local Pocket Server / llama-server (OpenAI-compatible SSE)           │
├───────────────────────────────────┬────────────────────────────────────┤
│           NORMALIZATION           │ Maps proprietary event formats into│
│           PIPELINE                │ canonical Oorts telemetry events:  │
├───────────────────────────────────┴────────────────────────────────────┤
│ Canonical Event Types:                                                 │
│ • `OortsEvent::AgentSpawned(id, role, model)`                          │
│ • `OortsEvent::ToolRequested(id, tool_name, parameters, risk_level)`   │
│ • `OortsEvent::ToolCompleted(id, tool_name, exit_code, stdout_digest)` │
│ • `OortsEvent::TurnCompleted(id, tokens_in, tokens_out, turn_index)`   │
│ • `OortsEvent::VerificationCompleted(id, receipt)`                     │
└────────────────────────────────────────────────────────────────────────┘
```

### 3.4 Waterfall Account Failover
To prevent workflow disruption from provider rate limits or API token exhaustion, Oorts implements an automatic failover waterfall:
1. **Primary**: Local CLI session (e.g., authenticated Claude Code or OpenAI Codex subscription).
2. **Secondary**: Configured API key for the primary model family.
3. **Tertiary**: Alternative frontier provider API key (e.g., failing from Claude to OpenAI or DeepSeek).
4. **Fallback**: Local GGUF/LiteRT model running on the desktop workstation or mobile Pocket Server.

---

## 4. Dual-Platform Architectural Specifications

### 4.1 Desktop Architecture (Tauri v2 + React 19 + Rust + Node)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                OORTY DESKTOP ARCHITECTURE                              │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│ ┌──────────────────────────────────────────────────────────────────────────────────┐   │
│ │                    FRONTEND WEBVIEW (React 19 + Vite 8 + Tailwind)               │   │
│ │ • Ort Conversational Surface: V4WorkspaceChatArea, ChatPromptEditor (@, /, $)    │   │
│ │ • Oorts Telemetry Deck: SwarmMatrix, TraceWaterfall, RawTerminalView             │   │
│ │ • Styled with Sednium Tokens (#EC5E27 Orange, #FDFBF7 Milk, #0F0F10 Canvas)       │   │
│ └───────────────────────▲──────────────────────────────────▲───────────────────────┘   │
│                         │ Tauri Commands (`invoke`)         │ WebSockets (`connectViaWS`)│
│                         ▼                                  ▼                           │
│ ┌──────────────────────────────────────────────┐ ┌─────────────────────────────────┐   │
│ │          NATIVE RUST SHELL (src-tauri)       │ │     NODE.JS SIDECAR DAEMON      │   │
│ │ • crates/oorty-core & crates/oorty-services  │ │ • @oorty/server entry-http.js   │   │
│ │ • PTY Terminal Engine (portable-pty)         │ │ • Bound to 127.0.0.1:<port>     │   │
│ │ • GGUF Supervisor (llama-server child proc)  │ │ • Authenticated via UUIDv4 token│   │
│ │ • Workspace File Watcher & Search            │ │ • OrtService & SubagentsService │   │
│ │ • LAN Sync Daemon (oorty-services/sync)      │ │ • Mission Board State DB        │   │
│ └──────────────────────────────────────────────┘ └─────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Two-Tier Native & Sidecar Architecture**:
  - The native Rust shell handles high-performance, low-level OS operations: PTY management, raw filesystem watching, hardware profiling (`/dev/nvidia0`, Vulkan, DRM), and local `llama-server` process supervision.
  - The Node.js sidecar runs on a secure loopback port with capability-token authentication, hosting the TypeScript business logic, tool execution engine, and JSON-RPC dispatchers.
- **PTY Terminal Integration**: Terminal commands dispatched by Oorts run through native pseudoterminals (`portable-pty`), ensuring ANSI formatting, interactive curses applications, and proper signal propagation (`SIGINT`, `SIGTERM`).

### 4.2 Mobile Architecture (Android Kotlin 2.x + Jetpack Compose + Pocket Server)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                OORTY MOBILE ARCHITECTURE                               │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│ ┌──────────────────────────────────────────────────────────────────────────────────┐   │
│ │               JETPACK COMPOSE UI LAYER (Material 3 + Sednium Theme)              │   │
│ │ • SedniumTopBar: Ambient Ort companion status chip (48dp height)                 │   │
│ │ • ChatScreen: Primary 1-on-1 Ort conversation with Crimson Pro italic reflections│   │
│ │ • OortsSwarmBottomSheet: Expandable multi-agent telemetry deck                   │   │
│ │ • Thumb-Zone ergonomics: All interactive controls in lower 40% of viewport       │   │
│ └─────────────────────────────────────────▲────────────────────────────────────────┘   │
│                                           │ Kotlin Coroutines & StateFlow              │
│                                           ▼                                            │
│ ┌──────────────────────────────────────────────────────────────────────────────────┐   │
│ │                    ON-DEVICE POCKET SERVER (Port 8000 Daemon)                    │   │
│ │ • PocketHttpServer: Coroutine-based REST API (/v1/chat/completions, /v1/models)  │   │
│ │ • Laya System 1: Non-autoregressive ONNX intent classifier & route evaluator     │   │
│ │ • Needle 3 Engine: Ultra-fast local tool-calling parser (needle_3.onnx)          │   │
│ │ • Local LLM Runners: LlamaHelper (GGUF via JNI) & LiteRtHelper (Google LiteRT)   │   │
│ │ • ChatVault & EmbeddingEngine: Markdown persistence + 384d semantic RAG vectors │   │
│ └─────────────────────────────────────────▲────────────────────────────────────────┘   │
│                                           │ Encrypted WebSocket LAN Sync               │
│                                           ▼                                            │
│ ┌──────────────────────────────────────────────────────────────────────────────────┐   │
│ │                      REMOTE SYNC CLIENT (RemoteSyncClient.kt)                    │   │
│ │ • Connects to Desktop Oorty via ws://<desktop_ip>:<port>/ws                      │   │
│ │ • Bidirectional sync of OrtConfig, OrtReminders, and Oorts Mission Cards         │   │
│ │ • Push notification bridge for mobile approval of desktop permission requests    │   │
│ └──────────────────────────────────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Standalone Autonomous Operation**: When disconnected from the desktop, Mobile Oorty operates fully autonomously via the on-device **Pocket Server** (running on `http://127.0.0.1:8000`). Local inference uses Laya System 1 (ONNX) for routing and Needle 3 for tool calls, alongside GGUF or LiteRT local models.
- **LAN Pairing & Remote Control**: When connected on the local network, `RemoteSyncClient.kt` pairs with the Desktop Tauri instance over encrypted WebSockets, enabling the user to monitor desktop Oorts swarm execution and authorize permission requests directly from mobile.

---

## 5. Comprehensive Data Model & Interface Definitions

### 5.1 TypeScript Interface Contracts (`@oorty/shared`)

```typescript
/**
 * @file packages/shared/src/ort.ts
 * Authoritative Type Definitions for Ort (Singular) and Oorts (Plural)
 */

// -----------------------------------------------------------------------------
// ORT (SINGULAR COMPANION) SCHEMAS
// -----------------------------------------------------------------------------

export type AuraStyle = "subtle_pulse" | "phosphor_glow" | "amber_calm" | "monochrome";
export type EyeStyle = "attentive" | "reflective" | "analytical" | "dormant";
export type CompanionVoicePreset = "editorial_calm" | "concise_engineer" | "reflective_whisper";

export interface OrtAppearance {
  primaryColor: string;    // Sednium Orange: #EC5E27
  secondaryColor: string;  // Milk White: #FDFBF7
  canvasColor: string;     // Dark Canvas: #0F0F10
  surfaceColor: string;    // Dark Surface: #18181B
  auraStyle: AuraStyle;
  eyeStyle: EyeStyle;
  hairlineBorder: boolean;
}

export interface OrtVoiceConfig {
  pitch: number;          // 0.8 to 1.2 (default: 1.0)
  speed: number;          // 0.8 to 1.5 (default: 1.0)
  preset: CompanionVoicePreset;
}

export interface OrtPersona {
  name: string;           // "Ort"
  title: string;          // "Chief of Staff"
  customPrompt: string;   // High-level grounding prompt
  warmth: number;         // 0.0 to 1.0 (default: 0.6)
  rigor: number;          // 0.0 to 1.0 (default: 0.95)
  verbosity: number;      // 0.0 to 1.0 (default: 0.4 - concise)
}

export interface OrtModelSelection {
  provider: "anthropic" | "openai" | "xai" | "deepseek" | "local_gguf" | "local_litert";
  modelId: string;
  isVisionCapable: boolean;
  allowDesktopAutomation: boolean;
  temperature: number;
}

export interface OrtMemoryConfig {
  enableAifPersistence: boolean;
  enableRagMemory: boolean;
  vaultTag: string;
  coreRingWeightThreshold: number; // default: 0.70
}

export interface OrtConfig {
  id: string;
  version: "4.1.0";
  appearance: OrtAppearance;
  voice: OrtVoiceConfig;
  persona: OrtPersona;
  model: OrtModelSelection;
  memory: OrtMemoryConfig;
  updatedAt: number;
}

export interface OrtMessage {
  id: string;
  role: "user" | "ort" | "system";
  content: string;
  thoughtReflection?: string; // Rendered in Crimson Pro serif italic
  timestamp: number;
  swarmForkId?: string;       // Linked Oorts execution swarm ID
  aifBlockId?: string;        // Linked AIF memory reference
}

export interface OrtReminder {
  id: string;
  title: string;
  description: string;
  triggerTimestamp: number;
  isCompleted: boolean;
  linkedProject?: string;
  priority: "low" | "medium" | "high" | "critical";
}

// -----------------------------------------------------------------------------
// OORTS (PLURAL SWARM) SCHEMAS
// -----------------------------------------------------------------------------

export type OortsRole = "explorer" | "architect" | "coder" | "auditor" | "coordinator";
export type MissionCardState = "ready" | "working" | "needs_you" | "review" | "verified" | "failed" | "cancelled";
export type RiskLevel = "read_only" | "low" | "medium" | "high" | "critical";

export interface VerificationReceipt {
  taskId: string;
  command: string;
  exitCode: number;
  durationMs: number;
  stdoutDigest: string; // SHA-256 hash of verification stdout
  timestamp: number;
  verifiedBy: string;   // e.g. "oort-auditor-01"
  status: "verified" | "failed";
}

export interface PermissionRequest {
  requestId: string;
  taskId: string;
  agentId: string;
  toolName: string;
  parameters: Record<string, unknown>;
  riskLevel: RiskLevel;
  justification: string;
  timestamp: number;
  status: "pending" | "allowed_once" | "allowed_session" | "denied";
}

export interface OortsMissionCard {
  id: string;
  swarmId: string;
  title: string;
  description: string;
  assignedRole: OortsRole;
  assignedAgentId?: string;
  state: MissionCardState;
  dependencies: string[];       // Prerequisite card IDs
  verificationCommand: string;  // e.g. "cargo test" or "npm test"
  receipt?: VerificationReceipt;
  permissionRequests: PermissionRequest[];
  turnCount: number;
  maxTurns: number;             // Default: 8 (Loop-of-Loops protection)
  worktreePath?: string;        // Isolated git worktree directory
  createdAt: number;
  updatedAt: number;
}

export interface SwarmManifest {
  swarmId: string;
  parentConversationId: string;
  goal: string;
  topology: "supervised_isolation" | "competitive_arena" | "parallel_sweep";
  cards: OortsMissionCard[];
  globalTurnBudget: number;     // e.g. 32 turns max across all workers (enforced via atomic leases)
  watchdogTimeoutSeconds: number; // e.g. 300s (automatically paused during "needs_you" triage)
  createdAt: number;
}
```

---

### 5.2 Kotlin Data Models (`mobile/.../model/OrtModels.kt`)

```kotlin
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
    @SerialName("monochrome") MONOCHROME
}

@Serializable
enum class EyeStyle {
    @SerialName("attentive") ATTENTIVE,
    @SerialName("reflective") REFLECTIVE,
    @SerialName("analytical") ANALYTICAL,
    @SerialName("dormant") DORMANT
}

@Serializable
enum class CompanionVoicePreset {
    @SerialName("editorial_calm") EDITORIAL_CALM,
    @SerialName("concise_engineer") CONCISE_ENGINEER,
    @SerialName("reflective_whisper") REFLECTIVE_WHISPER
}

@Serializable
data class OrtAppearance(
    val primaryColor: String = "#EC5E27",   // Sednium Orange
    val secondaryColor: String = "#FDFBF7", // Milk White
    val canvasColor: String = "#0F0F10",    // Dark Canvas
    val surfaceColor: String = "#18181B",   // Dark Surface
    val auraStyle: AuraStyle = AuraStyle.SUBTLE_PULSE,
    val eyeStyle: EyeStyle = EyeStyle.ATTENTIVE,
    val hairlineBorder: Boolean = true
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
    val verbosity: Float = 0.4f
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
    val description: String,
    val triggerTimestamp: Long,
    val isCompleted: Boolean = false,
    val linkedProject: String? = null,
    val priority: String = "medium"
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
    val status: String
)

@Serializable
data class PermissionRequest(
    val requestId: String,
    val taskId: String,
    val agentId: String,
    val toolName: String,
    val parameters: Map<String, JsonElement> = emptyMap(),
    val riskLevel: RiskLevel,
    val justification: String,
    val timestamp: Long,
    val status: String // "pending", "allowed_once", "allowed_session", "denied"
)

@Serializable
data class OortsMissionCard(
    val id: String,
    val swarmId: String,
    val title: String,
    val description: String,
    val assignedRole: OortsRole,
    val assignedAgentId: String? = null,
    val state: MissionCardState,
    val dependencies: List<String> = emptyList(),
    val verificationCommand: String,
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
    val cards: List<OortsMissionCard>,
    val globalTurnBudget: Int = 32, // Enforced via atomic turn leases
    val watchdogTimeoutSeconds: Int = 300, // Frozen/paused while card is in NEEDS_YOU state
    val createdAt: Long = System.currentTimeMillis()
)
```

---

### 5.3 Legacy `OrtConfig` Migration Pipeline (v3.x -> v4.1 Sednium)

Existing desktop configurations stored on disk at `~/.config/oorty/ort/config.json` (or mobile persistent preferences) originate from early development builds (`v3.x`) and contain legacy parameters:
- `primaryColor: "7C3AED"` (legacy violet hex from v3.x)
- `accentColor: "38BDF8"` (legacy sky blue hex from v3.x)
- `accessory: "none"` (cartoon accessory trope)
- `auraStyle: "cosmic"` (legacy celestial style)
- `humor: 0.6` / `chattiness: 0.5` (anthropomorphic metrics)

Directly deserializing these files through the v4.1 Zod schema would throw fatal validation errors (`invalid_enum_value`, `unrecognized_keys`). To guarantee non-destructive backwards compatibility, Oorty employs a deterministic migration pre-processor:

```typescript
/**
 * @file packages/services/src/ort/migrateOrtConfig.ts
 * Deterministic Migration Pipeline from Legacy v3.x to Sednium v4.1 OrtConfig
 */

interface LegacyOrtConfigV3 {
  id?: string;
  version?: string;
  primaryColor?: string;
  accentColor?: string;
  accessory?: string;
  auraStyle?: string;
  humor?: number;
  chattiness?: number;
  [key: string]: unknown;
}

export function migrateOrtConfig(rawJson: Record<string, unknown>): OrtConfig {
  const version = typeof rawJson.version === "string" ? rawJson.version : "3.0.0";
  
  // Return directly if already at v4.1 schema
  if (version === "4.1.0" && rawJson.appearance && rawJson.persona && rawJson.memory) {
    return rawJson as unknown as OrtConfig;
  }

  const legacy = rawJson as LegacyOrtConfigV3;

  // 1. AuraStyle Token Migration
  let mappedAura: AuraStyle = "subtle_pulse";
  if (legacy.auraStyle === "phosphor_glow" || legacy.auraStyle === "amber_calm" || legacy.auraStyle === "monochrome") {
    mappedAura = legacy.auraStyle;
  } else if (legacy.auraStyle === "neon_pulse" || legacy.auraStyle === "cyber") {
    mappedAura = "phosphor_glow";
  } else {
    // Legacy "cosmic", "aurora", or missing defaults to Sednium subtle_pulse
    mappedAura = "subtle_pulse";
  }

  // 2. Personality Deslopping: Convert humor/chattiness into rigor/warmth/verbosity
  const warmth = typeof legacy.humor === "number" ? Math.max(0.0, Math.min(1.0, legacy.humor)) : 0.6;
  const verbosity = typeof legacy.chattiness === "number" ? Math.max(0.1, Math.min(0.6, legacy.chattiness)) : 0.4;
  const rigor = 0.95; // Default high rigor for v4.1

  // 3. Assemble Grounded v4.1 Canonical Schema
  return {
    id: typeof legacy.id === "string" ? legacy.id : "ort_default",
    version: "4.1.0",
    appearance: {
      primaryColor: "#EC5E27",   // Sednium Orange (replaces legacy violet)
      secondaryColor: "#FDFBF7", // Milk White (replaces legacy sky blue)
      canvasColor: "#0F0F10",    // Dark Canvas Base
      surfaceColor: "#18181B",   // Card Surface
      auraStyle: mappedAura,
      eyeStyle: "attentive",
      hairlineBorder: true,
    },
    voice: {
      pitch: 1.0,
      speed: 1.0,
      preset: "editorial_calm",
    },
    persona: {
      name: "Ort",
      title: "Chief of Staff",
      customPrompt: "",
      warmth,
      rigor,
      verbosity,
    },
    model: {
      provider: "local_gguf",
      modelId: "qwen2.5-coder-7b",
      isVisionCapable: false,
      allowDesktopAutomation: false,
      temperature: 0.2,
    },
    memory: {
      enableAifPersistence: true,
      enableRagMemory: true,
      vaultTag: "oorty_vault",
      coreRingWeightThreshold: 0.70,
    },
    updatedAt: Date.now(),
  };
}
```

This migration ensures existing users preserve custom warmth settings while automatically purging banned hex tokens and cartoon props in favor of the disciplined Sednium identity.

---

## 6. End-to-End Execution Sequence: From Ort Dialogue to Oorts Swarm

The following sequence illustrates the end-to-end lifecycle when a human operator instructs Ort to execute a non-trivial architectural change:

```mermaid
sequenceDiagram
    autonumber
    actor User as Human Operator
    participant Ort as Ort Companion (Singular)
    participant AIF as AIF Cognitive Memory
    participant Oorts as Oorts Swarm Manager
    participant Card as Mission Card Worker
    participant Broker as Permission Broker
    participant Receipt as Verification Engine

    User->>Ort: "Refactor auth middleware to use ML-KEM post-quantum tokens and verify"
    activate Ort
    Ort->>AIF: Recall architectural constraints (INT16_CORE & INT8_RING)
    AIF-->>Ort: Returned 4 blocks (ML-KEM contracts, test commands)
    Ort->>Ort: Thought reflection in Crimson Pro: "Decomposing into 3 mission cards..."
    Ort->>User: "I have formulated an execution plan and dispatched an Oorts swarm."
    
    Ort->>Oorts: Dispatch SwarmManifest (Cards: Explorer, Coder, Auditor)
    deactivate Ort
    activate Oorts
    
    Oorts->>Card: Worker [Coder] claims card (State: Ready -> Working)
    activate Card
    Card->>Card: Creates isolated git worktree (.oorty/worktrees/task-auth)
    Card->>Broker: Request tool: bash "npm install mlkem-node" (Risk: High)
    activate Broker
    Broker->>User: Inline Approval Card: "Allow npm install?"
    User->>Broker: Click: [Allow Once]
    Broker-->>Card: Authorized
    deactivate Broker
    
    Card->>Card: Applies patch to authMiddleware.ts
    Card->>Oorts: Assert Work Completed (State: Working -> Review)
    deactivate Card
    
    Oorts->>Receipt: Execute verification: "npm test -- test/auth.spec.ts"
    activate Receipt
    Receipt-->>Oorts: Exit code: 0, Duration: 840ms, Digest: sha256:...
    deactivate Receipt
    
    Oorts->>Oorts: Attach VerificationReceipt (State: Review -> Verified)
    Oorts-->>Ort: Swarm Completed with 100% Verified Receipts
    deactivate Oorts
    
    activate Ort
    Ort->>AIF: Commit turn note (Importance: 0.85, INT16_CORE)
    Ort->>User: Executive briefing in Urbanist: "Auth refactor verified. 14 tests green."
    deactivate Ort
```

---

## 7. Failure Modes & Mitigations

| Failure Mode | Root Cause | Oorty Architectural Defense |
| :--- | :--- | :--- |
| **"Loop-of-Loops" Exponential Retries & Budget Starvation** | Subagent failure causing nested retry cascades between lead and worker, or greedy workers starving downstream tasks | Enforce hard per-card turn budgets (`maxTurns: 8`) and swarm-wide turn budgets (`globalTurnBudget: 32`). Card spawning enforces atomic turn leases: if requested turns exceed the global balance, cards are clamped or deferred. When `turnCount >= maxTurns`, the card terminates immediately into `Failed` rather than entering infinite loops. |
| **Non-Terminating Rejection / Abort Loops** | Operator rejecting an unresolvable action or test failures persisting with no legal terminal failure state | The FSM introduces explicit `Failed` and `Cancelled` terminal states alongside `Verified`. An operator denial aborts the card to `Cancelled`, releasing worktrees and leases. Exhausted verification retries transition cards to `Failed` with signed diagnostic error receipts. |
| **Watchdog vs Human Review Race Condition** | Swarm-wide watchdog timer (300s) timing out and aborting tasks while an operator is inspecting diffs in `needs_you` | The watchdog countdown is **automatically frozen/paused** while any mission card is in `needs_you`. Active watchdog timing applies strictly to autonomous worker compute time in `working`, eliminating false-positive aborts during deliberate human triage. |
| **Black-Box "Context Rot"** | Erroneous deductions permanently polluting hidden agent memory | AIF v4.1 orbital rings are 100% user-inspectable and editable. Users can view every stored note, search by keyword (`aif search`), edit text, or adjust importance weights via UI. |
| **Hallucinated Verification** | Model asserting code is tested without running tests | The **Programmatic Receipt Engine** executes test commands in an independent OS process. The model cannot emit or modify a `VerificationReceipt`. Exit code `0` is mathematically required for the `Verified` state transition. |
| **Shared Filesystem Race Conditions** | Multiple agents modifying identical files concurrently | Subagents execute inside isolated git worktrees (`git worktree add .oorty/worktrees/<id>`). Merging into the main branch occurs sequentially upon verified completion. |
| **"Lethal Trifecta" Prompt Injections** | Untrusted external inputs hijacking tool-calling loop | External data ingestion runs through Laya System 1 risk assessment (`POST /risk`), stripping imperative instructions from data payloads before passing to reasoning cores. |
| **Operator Approval Fatigue & Permission Deadlocks** | Excessive approval requests for routine operations, or tasks blocking permanently when operator is away | Three-tiered risk policy: read-only actions are pre-approved; medium actions are session-whitelisted; high-risk destructive actions require explicit inline confirmation. Dual-platform push notifications to mobile allow immediate triage away from desktop. |

---

*End of Ort & Oorts System Architecture Blueprint. This specification serves as the implementation foundation for desktop `@oorty/services`, mobile `PocketServer`, and the Sednium UX Blueprint (`sednium_ux_interaction_blueprint.md`).*