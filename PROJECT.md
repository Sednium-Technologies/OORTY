# Project: Ort & Oorts Architecture and UX Blueprint for Oorty

## Architecture
Oorty is a sovereign, local-first computing platform operating across desktop (Tauri v2 + React 19 + Vite 8 + Rust native services) and mobile (Android Kotlin 2.x + Jetpack Compose + Pocket Server).
- **Ort (Singular)**: The user's sovereign AI companion and Chief of Staff. Manages personal continuity, proactive background event ingestion, intent delegation, and inspectable local memory via AIF v4.1 orbital rings (`INT16_CORE`, `INT8_RING`, `INT2_CRUST`).
- **Oorts (Plural)**: High-throughput, deterministic multi-agent execution swarm. Governed by a Kanban Mission Board state machine (`Ready -> Working -> Needs You -> Review -> Verified | Failed | Cancelled`) requiring independent programmatic verification receipts (`cargo test`, `pytest`, linter), a driver normalization layer for local CLIs (Claude Code, Codex, Grok), BYO account failover, atomic turn budget leases, and an inline Permission Broker.
- **Sednium Visual Identity**: Disciplined duo-color design system featuring Sednium Orange (`#EC5E27`) and Milk White (`#FDFBF7`) on Void Obsidian Canvas (`#0F0F10`) and Card Surfaces (`#18181B`). Strict paired-color invariant, tactile paper grain noise overlay, 1px hairline borders (`rgba(255,255,255,0.10)`), typography triad (Urbanist, Crimson Pro, Space Mono), 4-column structured footer with core leadership attribution, and complete elimination of anti-AI SaaS tropes (no iridescent cyan/purple glowing bubbles, no floating glass spheres, no cartoon mascots).

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Grok Bots Comparative Analysis | Deep analysis of Grok Bots MicroVM architecture, multi-bot group chats, failure modes (Loop-of-Loops) | M1 | Survey |
| 2 | OpenAI Dots Comparative Analysis | Deep analysis of Dots Chief of Staff async delegation, background daemons, failure modes (Context Rot) | M1 | Survey |
| 3 | Kwant Comparative Analysis | Deep analysis of Kwant single-binary Rust architecture, Mission Board lifecycle, Verified Tasks engine | M1 | Survey |
| 4 | Superagent / OpenMausBot Analysis | Deep analysis of OpenMausBot driver normalization layer, BYO account failover, Permission Broker | M1 | Survey |
| 5 | Comparative Matrix & Synthesis | Side-by-side technical evaluation across topology, coordination, memory, failure modes, trade-offs | M1 | Survey |
| 6 | Ort Domain Model & Lifecycle | Role, data structures, state machine (Dormant, Listening, Reflecting, Delegating, Guarding) | M2 | Survey |
| 7 | Oorts Swarm Coordination Protocol | Kanban Mission Board, agent role taxonomy, DAG dispatch, programmatic verification receipts | M2 | Survey |
| 8 | Memory & Persistence Schemas | AIF v4.1 orbital rings (`INT16_CORE`, `INT8_RING`, `INT2_CRUST`), SQLite/Room schemas, vector RAG | M2 | Survey |
| 9 | Dual-Platform: Desktop Architecture | Tauri v2 commands, Rust native backend (`crates/oorty-services`), sidecar IPC, PTY integration | M2 | Survey |
| 10 | Dual-Platform: Mobile Architecture | Android Jetpack Compose, Coroutine HTTP daemon (`PocketHttpServer`), engine catalog (GGUF, LiteRT) | M2 | Survey |
| 11 | Sednium Visual Tokens & Foundations | Palette tokens (`#EC5E27`, `#FDFBF7`, `#0F0F10`, `#18181B`), Paired-Color Invariant, Typography Triad | M3 | Survey |
| 12 | Anti-AI SaaS Aesthetic Compliance | Strict purge and prohibition of glowing gradient spheres, glass bubbles, pastel shadows, magic wands | M3 | Survey |
| 13 | Desktop UX Blueprint | Split-pane CompanionHUD, OortsTelemetryDeck (matrix, live waterfall DAG, terminal log stream) | M3 | Survey |
| 14 | Mobile UX Blueprint | SedniumTopBar companion chip, OortsSwarmBottomSheet, 48dp touch targets, thumb-zone ergonomics | M3 | Survey |
| 15 | Transition & Telemetry Lifecycle | 6-stage transition from Ort dialogue to `[SWARM_FORK]` divider, 3-tier progressive telemetry disclosure | M3 | Survey |
| 16 | Objective Evaluation Rubric | Multi-criteria scoring rubric assessing depth, Sednium compliance, dual-platform feasibility, schemas | M4 | Survey |
| 17 | Forensic Integrity Verification | Systematic verification of deliverables against cheating, facades, hallucinated versions, and quality | M4 | Survey |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Comparative Subject Analysis | Deliver comprehensive technical report on Grok Bots, OpenAI Dots, Kwant, and OpenMausBot in `docs/architecture/comparative_analysis.md` | Survey | DONE |
| M2 | Ort / Oorts System Architecture Blueprint | Formulate full architectural specification for Ort & Oorts across desktop and mobile in `docs/architecture/ort_oorts_architecture_blueprint.md` | M1 | DONE |
| M3 | Sednium UX & Interaction Blueprint | Formulate complete UX and interaction specifications adhering to Sednium design in `docs/architecture/sednium_ux_interaction_blueprint.md` | M2 | DONE |
| M4 | Evaluation Rubric & Audit Verification | Document evaluation rubric in `docs/architecture/evaluation_rubric_and_verification.md` and pass forensic integrity audit | M1, M2, M3 | DONE |

## Interface Contracts
### Ort (Singular Companion) ↔ Oorts (Plural Swarm)
- **Delegation Protocol**: Ort generates an immutable `SwarmManifest` with task goals, execution budget (turns/tokens), risk policy, and target deliverables.
- **Verification Receipt**: Oorts runtime executes automated test commands (`testCommand`, `expectedExitCode: 0`) and returns an immutable `VerificationReceipt` signed with cryptographic hash to Ort before task is considered complete.
- **State Transition**: `Ort [Reflecting] -> [SWARM_FORK] -> Oorts [Ready -> Working -> Needs You -> Review -> Verified | Failed | Cancelled] -> Ort [Synthesizing]`.

### Desktop Tauri ↔ Mobile Android Pocket Server
- **Sync Protocol**: Encrypted LAN WebSocket (`ws://<ip>:<port>/ws`) with capability tokens.
- **Data Schemas**: Unified JSON wire models for `OrtConfig`, `OrtMessage`, `OrtReminder`, `OortsMissionCard`, `VerificationReceipt`, `PermissionRequest`.
- **Inference Fallback**: Mobile Pocket Server (`/v1/chat/completions`) operates autonomously offline; synchronizes state when LAN connection to Desktop is active.

## Code Layout
- `docs/architecture/comparative_analysis.md` — Authoritative comparative analysis of Grok Bots, OpenAI Dots, Kwant, and OpenMausBot
- `docs/architecture/ort_oorts_architecture_blueprint.md` — Complete system architecture, domain models, lifecycle, memory, and dual-platform specification
- `docs/architecture/sednium_ux_interaction_blueprint.md` — Complete Sednium UX and interaction blueprint for desktop and mobile
- `docs/architecture/evaluation_rubric_and_verification.md` — Objective evaluation rubric and audit verification results
