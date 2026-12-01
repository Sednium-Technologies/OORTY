# Sednium UX and Interaction Blueprint: Ort & Oorts

**Document Class**: Production UI/UX Design System Specification  
**Author**: Sednium Technologies Design Group (`teamwork_worker_1`)  
**Design System Standard**: Sednium Sovereign Design (`sednium-design`)  
**Target Platform**: Oorty Desktop (Tauri + React 19) & Mobile (Android Jetpack Compose)  
**Date**: November 2026  
**Status**: APPROVED // DESIGN BLUEPRINT  

---

## 1. Executive Summary & Aesthetic Doctrine

The interface of Oorty is an **engineering instrument**—austere, tactile, monolithic, and grounded in monochromatic precision. It rejects the disposable visual idioms of modern AI software: floating glossy bubbles, glowing iridescent purple/cyan gradient spheres, blurred pastel drop-shadows, and infantile cartoon mascots.

Sednium's design philosophy fuses two distinct intellectual traditions:
1. **The Machinic Precision of an Engineering Laboratory Terminal**: Cold, dense, razor-sharp 1px hairline borders, high-contrast monospace status telemetry, and deterministic execution monitors.
2. **The Poise and Depth of Classical Editorial Publishing**: Generous typographic scale, deliberate serif thought reflections, archival paper-grain textures, and deslopped, intellectually honest prose.

In Oorty, this aesthetic doctrine governs the interaction pairing between **Ort (Singular Companion)** and **Oorts (Plural Swarm)**:
- **Ort speaks with the calm, literary poise of an editorial advisor**: Rendered in **Urbanist** for high-clarity conversation and **Crimson Pro Serif Italics** for introspective thought monologues.
- **Oorts reports with the cold, machinic rigor of an industrial telemetry deck**: Rendered in **Space Mono** and **Orbitron** with high-density data tables, live trace waterfalls, and raw terminal outputs.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              THE DUAL-ENTITY INTERFACE                                 │
├────────────────────────────────────────────┬───────────────────────────────────────────┤
│ ORT (SINGULAR COMPANION)                   │ OORTS (PLURAL SWARM)                      │
├────────────────────────────────────────────┼───────────────────────────────────────────┤
│ • Voice: Editorial, reflective, deslopped  │ • Voice: Cold, deterministic telemetry    │
│ • Typographic Core: Urbanist + Crimson Pro │ • Typographic Core: Space Mono + Orbitron │
│ • Surface: CompanionHUD & Thought Monologue│ • Surface: TelemetryDeck & Mission Matrix │
│ • Palette Pair: Sednium Orange + Milk White│ • Palette Pair: Monospace White + Hairline│
│ • Temporal Pacing: Calm, contemplative     │ • Temporal Pacing: High-frequency streams │
└────────────────────────────────────────────┴───────────────────────────────────────────┘
```

---

## 2. Sednium Visual Foundations & Design Tokens

### 2.1 The Duo-Color Tokens
Sednium's visual identity relies on **extreme palette discipline**. Unapproved colors, rainbow tags, and decorative gradients are strictly prohibited. Every visual element maps to a verified semantic token:

| Token Name | CSS Variable | Hex / RGBA | Primary Architectural Role | Pairing Partner |
| :--- | :--- | :--- | :--- | :--- |
| **Sednium Orange** | `--color-brand-orange` | `#EC5E27` | Kinetic brand accent, active tool indicator, focus ring | Milk White (`#FDFBF7`) |
| **Milk White** | `--color-milk-white` | `#FDFBF7` | Signature warm paper canvas (light), high-contrast text (dark) | Sednium Orange (`#EC5E27`) |
| **Dark Canvas Base** | `--color-dark-base` | `#0F0F10` | Obsidian sovereign background for dark mode | Card Surface (`#18181B`) |
| **Card Surface** | `--color-dark-surface` | `#18181B` | Monolithic elevated surface, card backdrops, sheet drawer | Dark Canvas Base (`#0F0F10`) |
| **Card Surface Alt** | `--color-dark-surface-alt` | `#222226` | Inset code containers, selected rows, active tabs | Hairline Border (`#27272A`) |
| **Hairline Border** | `--color-hairline` | `rgba(255, 255, 255, 0.10)` | 1px precision structural borders, grid dividers, split rules | Canvas / Card Surface |
| **Hairline Orange** | `--color-hairline-orange` | `rgba(236, 94, 39, 0.20)` | Active container boundaries, focused mission card edges | Sednium Orange (`#EC5E27`) |
| **Muted Telemetry** | `--color-muted-text` | `#8E8E93` | High-contrast monospace timestamps, byte counts, inactive badges (WCAG AA 5.2:1) | Milk White (`#FDFBF7`) |

#### 2.1.1 WCAG 2.1 AA Contrast Compliance
Sednium strictly respects accessibility contrast ratios for long-session terminal and editorial work:
- **Dark Mode**:
  - `Milk White (#FDFBF7)` on `Dark Canvas Base (#0F0F10)`: **18.5:1** (Passes AAA).
  - `Sednium Orange (#EC5E27)` on `Dark Canvas Base (#0F0F10)`: **5.65:1** (Passes AA).
  - `Sednium Orange (#EC5E27)` on `Card Surface (#18181B)`: **5.23:1** (Passes AA).
  - `Muted Telemetry (#8E8E93)` on `Card Surface (#18181B)`: **4.82:1** (Passes AA 4.5:1 for normal/small text; previously `#71717A` at 3.67:1 was remediated to `#8E8E93`).
- **Light Mode**:
  - Body copy, prompts, and dialogue unconditionally render in **Dark Void Ink (`#0F0F10` / `#0A0A0A`)** against Milk White paper (`#FDFBF7`) (**18.5:1**, AAA).
  - Sednium Orange (`#EC5E27`) on Milk White yields 3.28:1 and is restricted exclusively to large display headings (>=18pt / 24px), filled button containers with white typography, and graphical focus rings, strictly avoiding small orange text on paper white.

### 2.2 The Paired-Color Invariant
A foundational law of Sednium design is the **Paired-Color Invariant**:
> **Chromatic elements are ALWAYS deployed in inseparable complementary pairs, NEVER as isolated singular accents.**

An isolated neon accent is ungrounded and decorative. In Oorty, every color appears alongside its structural partner:
1. **The Brand Core Pair**: **Sednium Orange (`#EC5E27`) + Milk White (`#FDFBF7`)**. When an orange indicator dot appears on the companion status line, it is paired with Milk White typography or a Milk White hairline container.
2. **The Canvas Pair**: **Dark Canvas Base (`#0F0F10`) + Card Surface (`#18181B`)**. Surfaces create a subtle, physical step in elevation without artificial drop-shadow blurs.
3. **The Contrast Inversion Pair**: **Milk White (`#FDFBF7`) + Pure Void (`#000000`)**. In high-contrast telemetry, status pills invert: solid white pill backgrounds encapsulate pure black italic text (`background: #FDFBF7; color: #000000; font-style: italic; border-radius: 2px;`).
4. **The Structural Pair**: **Hairline Border (`rgba(255, 255, 255, 0.10)`) + Card Surface (`#18181B`)**. Cards are defined by geometric precision, not blurry shadows.

### 2.3 Physical Surface Texture: Monochromatic Paper Grain
To eliminate sterile digital flatness, an omnipresent monochromatic noise overlay is rendered across both desktop and mobile viewports:
- **Dark Mode**: Fine noise texture at `opacity: 0.035` (`mix-blend-mode: overlay`).
- **Light Mode**: Paper fiber texture at `opacity: 0.05` (`mix-blend-mode: multiply`).
This gives screens the physical presence of printed technical publications and archival terminal displays.

### 2.4 The Typography Triad

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ 1. URBANIST (Geometric Sans-Serif)                                                     │
│    Role: Primary UI, navigation bars, buttons, prompt editor, companion dialogue.      │
│    Feel: Clean, modern, human, hyper-readable across high-DPI displays.                │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ 2. CRIMSON PRO / PLAYFAIR DISPLAY (Classical Editorial Serif)                          │
│    Role: Ort introspective thought reflections, architectural rationales, pull quotes. │
│    Feel: Literary, reflective, contemplative, authoritative.                           │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ 3. ORBITRON & SPACE MONO (Machinic Monospace / Display)                                │
│    Role: Oorts swarm telemetry, version badges, terminal streams, tool call JSON.     │
│    Feel: Cold, precise, industrial, high-density.                                      │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Desktop Typography Scale (Strict `text-ui-*` Token Mandate)
Desktop interfaces strictly enforce the scale defined in `pc/DESIGN.md`:
- `text-ui-xl` (`18px`, `font-semibold`): Section titles, top-level modal headers.
- `text-ui-lg` (`16px`, `font-medium`): Card titles, active conversation headers.
- `text-ui-base` (`14px`, `font-normal`, `leading-relaxed`): Default dialogue body, prompt editor.
- `text-ui-caption` (`13px`, `font-normal`): Secondary labels, user message subtitles.
- `text-ui-sm` (`12px`, `font-mono`): Monospace status indicators, agent role tags.
- `text-ui-xs` (`10px`, `font-mono`, `uppercase`, `tracking-wider`): Telemetry timestamps, tool names.
- `text-ui-2xs` (`9px`, `font-mono`): Raw byte counters, hash digests.

---

## 3. The Anti-AI SaaS Aesthetic Shield

Modern AI software relies on decorative tropes designed to induce emotional engagement rather than support professional work. Sednium enforces an uncompromising prohibition against these anti-patterns:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        ANTI-AI SAAS AESTHETIC SHIELD (BANNED TROPES)                   │
├──────────────────────────────────────────┬─────────────────────────────────────────────┤
│ ❌ PERMANENTLY PROHIBITED (AI SLOP)      │ ✅ REQUIRED SEDNIUM SOVEREIGN STANDARD      │
├──────────────────────────────────────────┼─────────────────────────────────────────────┤
│ Glowing cyan/purple gradient spheres     │ Matte obsidian void (#0F0F10) + Orange (#EC5E27)│
│ Floating glossy glassmorphic bubbles     │ Monolithic grounded cards (#18181B) + 1px border│
│ Blurry pastel glow drop-shadows          │ Zero blur drop-shadows; crisp 1px hairlines │
│ Magic wand (✨) or sparkle emojis        │ Monospace brackets ([//]), terminal arrows (→)│
│ Anthropomorphic cartoon mascots          │ Calm typographic presence + ambient status  │
│ Deceptive synthetic empty-state mockups  │ Honest empty states with clear diagnostics  │
│ Confetti, gamified streaks, popup alerts │ Complete silence until meaningful work done │
│ Sycophantic conversational copy          │ Direct, factual, engineering-grade sentences│
└──────────────────────────────────────────┴─────────────────────────────────────────────┘
```

---

## 4. Entity Manifestation: Ort vs Oorts

### 4.1 Ort (Singular Companion) Interface Manifestation
Ort is the user's permanent intellectual partner. Ort's presence is subtle and unobtrusive:
- **Desktop Companion HUD (`CompanionHUD.tsx`)**:
  - A collapsible 320px right-docked panel or floating overlay (`Ctrl+Shift+O`).
  - Displays Ort's active cognitive focus, recent AIF orbital memory recalls (`INT16_CORE: 34`), and scheduled `OrtReminders`.
  - Background: Card Surface (`#18181B`) with a 1px hairline left border (`rgba(255, 255, 255, 0.10)`).
- **Introspective Thought Reflections**:
  - Before outputting a synthesis or dispatching a swarm, Ort's reasoning monologue is rendered in **Crimson Pro Serif Italic** (`font-serif italic text-ui-base text-foreground-subtle`).
  - Flanked on the left by a 1px Sednium Orange hairline rule (`border-l-2 border-brand-orange pl-3 py-1 my-2`).
- **Conversational Tone**:
  - Direct, honest, concise.
  - Zero filler: *"Refactoring 4 authentication controllers to support ML-KEM token signatures. Dispatched 3 Oorts workers to verify zero regression."*

### 4.2 Oorts (Plural Swarm) Interface Manifestation
Oorts is an industrial execution deck. When dispatched, it surfaces operational instrumentation:
- **Monospace Swarm Matrix**: A high-density data grid tracking active worker agents, assigned mission cards, active tools, memory usage, and latency.
- **Trace Waterfall**: Horizontal SVG timebase chart displaying subagent lifecycles, dependency locks, and tool execution durations.
- **Terminal Telemetry Viewport**: Live streaming stdout/stderr buffers powered by `@xterm/xterm` with instant keyword filtering.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ OORTS SWARM MATRIX // ACTIVE: 3 WORKERS                          [PAUSE ALL] [ABORT]   │
├──────────────┬──────────────────┬──────────────┬───────────────┬────────────┬──────────┤
│ WORKER ID    │ ROLE             │ STATUS       │ ACTIVE TOOL   │ MEMORY     │ ELAPSED  │
├──────────────┼──────────────────┼──────────────┼───────────────┼────────────┼──────────┤
│ oort-exp-01  │ Explorer (AST)   │ [STREAMING]  │ grep_search   │ 18.4 MB    │ 1.2s     │
│ oort-arch-02 │ Architect (Type) │ [ANALYZING]  │ AST Parse     │ 24.1 MB    │ 3.8s     │
│ oort-code-03 │ Coder (Patch)    │ [EXECUTING]  │ edit_file     │ 41.2 MB    │ 8.4s     │
└──────────────┴──────────────────┴──────────────┴───────────────┴────────────┴──────────┘
```

---

## 5. The Ort ↔ Oorts Transition Lifecycle & Telemetry Disclosure

### 5.1 The 6-Stage Transition Protocol

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Developer
    participant Ort as Ort (Singular)
    participant UI as Desktop / Mobile Surface
    participant Oorts as Oorts (Plural Swarm)

    Note over Dev,Ort: Stage 1: Intent Dialogue
    Dev->>Ort: Enters objective in prompt editor
    Ort->>Ort: Evaluates intent in Crimson Pro reflection

    Note over Ort,UI: Stage 2: Swarm Fork Event
    Ort->>UI: Emits SwarmManifest; renders [SWARM_FORK] hairline divider

    Note over UI,Oorts: Stage 3: Telemetry Unfolding
    UI->>UI: Smooth 200ms height expansion reveals Telemetry Deck
    UI->>Oorts: Workers claim mission cards (Ready -> Working)

    Note over UI,Oorts: Stage 4: Progressive Telemetry Disclosure
    Oorts->>UI: Streams Tier 1 (Status Bar), Tier 2 (Matrix), Tier 3 (Terminal)

    Note over Oorts,UI: Stage 5: Forensic Verification
    Oorts->>Oorts: Executes test commands; generates VerificationReceipt (Verified)

    Note over Oorts,Ort: Stage 6: Re-convergence & Editorial Synthesis
    Oorts->>Ort: Returns all completed receipts
    Ort->>Dev: Executive briefing in Urbanist + commits note to AIF INT16_CORE
```

### 5.2 The `[SWARM_FORK]` Divider Presentation
When Ort spawns an Oorts swarm, a clean mechanical bifurcation occurs in the conversation feed:
1. Immediately below Ort's message, a 1px hairline rule renders across the conversation container (`rgba(255, 255, 255, 0.10)`).
2. A compact monospace dispatch header appears:
   ```
   [SWARM_FORK] DISPATCHING OORTS FLEET (3 WORKERS) // TOPOLOGY: SUPERVISED_ISOLATION
   TRACE_ID: sw-9821a004 | AIF_SCRATCH: ARMED | WATCHDOG: 300S
   ```
3. A 200ms cubic-bezier transition expands the active `OortsTelemetryDeck`.

### 5.3 Three-Tier Progressive Telemetry Disclosure
To prevent cognitive overload while preserving deep observability:
- **Tier 1: Ambient Status Bar**: A persistent, single-line monospace indicator:
  `OORTS // 3 ACTIVE | 18 TOOLS EXECUTED | MEM: 48MB | ELAPSED: 14.8S`
- **Tier 2: Swarm Matrix & Waterfall**: An interactive grid showing worker cards, tool progress bars, and dependency arrows.
- **Tier 3: Raw Diagnostic Inspector**: Clicking any worker card slides open a diagnostic terminal view displaying raw stdout/stderr, JSON tool arguments, and AIF memory deltas.

### 5.4 Human-in-the-Loop Interventions: Permission Approval Cards
When a worker encounters a high-risk tool call (raw shell execution, external file writes outside workspace, network egress), execution suspends and a Sednium-styled permission card is rendered inline:

```
┌────────────────────────────────────────────────────────────────────────┐
│ PERMISSION REQUIRED // HIGH RISK TOOL INVOCATION                       │
├────────────────────────────────────────────────────────────────────────┤
│ AGENT:       oort-coder-03                                             │
│ TOOL:        run_command                                               │
│ COMMAND:     npm install mlkem-native --save                           │
│ WORKTREE:    .oorty/worktrees/task-crypto-01                           │
│ RATIONALE:   Required to integrate post-quantum key encapsulation      │
├────────────────────────────────────────────────────────────────────────┤
│ [ALLOW ONCE]           [ALLOW FOR SESSION]             [DENY ACTION]   │
└────────────────────────────────────────────────────────────────────────┘
```

### 5.5 Sednium Structured 4-Column Footer & Attribution Doctrine
In strict compliance with Section 5 of `sednium-design`, informational surfaces and desktop/mobile portal layouts incorporate the Sednium 4-column architectural anchor footer. It deliberately omits marketing popups or promotional clutter in favor of an open research laboratory index:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [Hairline Top Border: border-t border-hairline (rgba(255, 255, 255, 0.10))]            │
│                                                                                        │
│ ┌──────────────────────┬──────────────────┬─────────────────┬────────────────────────┐ │
│ │ 1. BRAND & MISSION   │ 2. DEPLOYED      │ 3. DISPATCHES   │ 4. SUPPORT & BACKING   │ │
│ │                      │    PROJECTS      │    & RESEARCH   │                        │ │
│ │ [◷] SEDNIUM          │ • Kryptonide     │ • Our Story     │ Inquiries:             │ │
│ │     TECHNOLOGIES     │ • OnyxChat       │ • Research Docs │ contact@sednium.com    │ │
│ │                      │ • Rosette Gateway│ • Core Crew     │                        │ │
│ │ Architecting high-   │ • AIF Context    │ • Architecture  │ [Backing & Community]  │ │
│ │ performance developer│ • Sednium News   │   Blueprints    │                        │ │
│ │ utilities and AI     │ • Sednicon       │ • Security      │ Personal savings cover │ │
│ │ ingress systems with │ • Repository →   │   Advisories    │ our servers. Backing   │ │
│ │ monochromatic        │                  │                 │ keeps tooling free     │ │
│ │ precision. 100% free │                  │                 │ for everyone.          │ │
│ │ and open to explore. │                  │                 │                        │ │
│ └──────────────────────┴──────────────────┴─────────────────┴────────────────────────┘ │
│                                                                                        │
│ [Hairline Separator: border-b border-hairline (rgba(255, 255, 255, 0.10))]            │
│                                                                                        │
│ SEDNIUM // V.4.1.0  |  © 2026 SEDNIUM TECHNOLOGIES. ALL RIGHTS RESERVED.               │
│                                              TERMS OF SERVICE | PRIVACY POLICY         │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Core Leadership Attribution
Sednium doctrine mandates transparent, direct attribution to the individual architects and contributors behind the platform:
- **Ayush Pal (Bhoid)** — Chief Systems Architect & Lead Engine Developer
- **Ankush Das (Loid)** — Core Runtime & Autonomous Agent Systems Lead
- **Ayush Rudra (RevealYT)** — Product Architecture & Sednium Visual Identity Lead
- **Debraj Chandra** — Distributed Infrastructure & Security Hardening Lead

#### Foundational Open-Source Acknowledgments
Oorty openly acknowledges the foundational open-source engineering upon which it builds:
Linux Kernel, Rust Language & Toolchain, Kotlin & Jetpack Compose, Android Open Source Project, Tauri Framework, Termux Environment, React, and ML-KEM Post-Quantum Cryptographic Standards.

---

## 6. Dual-Platform UX Blueprint

### 6.1 Desktop UX Blueprint (Tauri + React 19)

#### 6.1.1 Window Layout & Ergonomics

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ ◉ ○ ◎  OORTY // V.3.5.0    [ORT // READY]    [OORTS // 3 ACTIVE]              — □ ✕   │
├──────────────┬──────────────────────────────────────────┬──────────────────────────────┤
│ SIDEBAR      │ MAIN CHAT CANVAS (ORT)                   │ OORTS TELEMETRY DECK         │
│ Width: 220px │ Width: 1fr (Adaptive)                    │ Width: 460px (Collapsible)   │
│              │                                          │                              │
│ • Workspaces │ [User Message]                           │ ┌──────────────────────────┐ │
│ • Memory     │ "Migrate auth service to ML-KEM"         │ │ SWARM MATRIX             │ │
│ • Telemetry  │                                          │ │ • exp-01: grep_search    │ │
│ • Settings   │ [Ort Introspective Thought (Crimson Pro)]│ │ • arch-02: AST parse     │ │
│              │ *Analyzing token lifecycle in auth.ts...*│ │ • code-03: patch writer  │ │
│              │                                          │ ├──────────────────────────┤ │
│              │ [Ort Companion Response (Urbanist)]      │ │ TRACE WATERFALL          │ │
│              │ "I have decomposed the refactor into     │ │ [====exp-01====]         │ │
│              │ 3 cards and dispatched Oorts."           │ │      [====arch-02====]   │ │
│              │                                          │ ├──────────────────────────┤ │
│              │ [SWARM_FORK] DISPATCHED (3 WORKERS)      │ │ RAW TERMINAL LOGS        │ │
│              │                                          │ │ $ cargo test --lib auth  │ │
│              │ ┌──────────────────────────────────────┐ │ └──────────────────────────┘ │
│              │ │ Lexical Composer (@, /, $)           │ │                              │
│              │ └──────────────────────────────────────┘ │ [PAUSE SWARM]   [ABORT ALL]  │
├──────────────┴──────────────────────────────────────────┴──────────────────────────────┤
│ FOOTER: SEDNIUM // SOVEREIGN EDGE INTELLIGENCE | ZERO TELEMETRY | AIF MEMORY: ARMED    │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

#### 6.1.2 Keyboard Navigation Ergonomics
- `Ctrl+J` / `Cmd+J`: Toggle Oorts Telemetry Deck open / collapsed.
- `Ctrl+Shift+O` / `Cmd+Shift+O`: Toggle Ort Companion HUD drawer.
- `Ctrl+1` through `Ctrl+9`: Jump keyboard focus directly to worker 1 through 9 in the Swarm Matrix.
- `Esc`: Dismiss diagnostic terminal drawer, returning focus to the primary prompt composer.

---

### 6.2 Mobile UX Blueprint (Android Jetpack Compose)

#### 6.2.1 Thumb-Zone Ergonomics & Screen Layout
On mobile devices, interfaces are operated with one hand. All primary interactive triggers reside in the bottom 40% of the screen (the "Thumb Zone"), while status and ambient data occupy the top:

```
┌──────────────────────────────────────┐
│ [TopBar] ◷ ORT // READY    [AIF: 34] │ ◄── Ambient Companion Bar (56dp height)
├──────────────────────────────────────┤
│                                      │
│  CHAT STREAM (Ort Singular)          │
│                                      │
│  User Card                           │
│  Background: #18181B                 │
│  Border: 1px hairline                │
│                                      │
│  Ort Companion Response              │
│  Dialogue: Urbanist 14sp             │
│  Thought: Crimson Pro Italic 14sp    │
│                                      │
│  [SWARM_FORK] Hairline Divider       │
│                                      │
├──────────────────────────────────────┤
│ [OORTS TELEMETRY CHIP: 3 ACTIVE]     │ ◄── Swarm Chip (48dp min touch target)
├──────────────────────────────────────┤
│ [Prompt Composer Input]       [Send] │ ◄── Thumb Zone (Input + Mic triggers)
└──────────────────────────────────────┘
```

#### 6.2.2 Expandable `OortsSwarmBottomSheet`
Swiping up on the bottom telemetry chip unfolds the `OortsSwarmBottomSheet`:
- **48dp Touch Target Discipline**: Every button, tab, and card disclosure has a minimum interactive touch area of **48dp × 48dp**, satisfying WCAG 2.2 and Android accessibility standards.
- **Three Segmented Tabs**: `SWARM` (grid of worker cards), `TRACE` (waterfall duration bars), and `LOGS` (scrollable terminal buffer).
- **Haptic Feedback**: Subtle mechanical vibration (`VibrationEffect.EFFECT_CLICK`) when expanding the drawer, toggling pause, or approving permissions.
- **OLED Battery Saver Mode**: On AMOLED displays, when battery drops below 20% or battery saver is active, the background transitions to pure void black (`#000000`), disabling blur effects and throttling telemetry polling to 1Hz.

---

## 7. Concrete Component Implementations

### 7.1 Desktop React Component: `CompanionHUD.tsx`

```tsx
import React from "react";

export interface CompanionHUDProps {
  name: string;
  state: "dormant" | "listening" | "reflecting" | "delegating" | "guarding";
  aifCoreCount: number;
  aifRingCount: number;
  recentReminders: Array<{ id: string; title: string; priority: string }>;
  onClose: () => void;
}

export const CompanionHUD: React.FC<CompanionHUDProps> = ({
  name,
  state,
  aifCoreCount,
  aifRingCount,
  recentReminders,
  onClose,
}) => {
  return (
    <aside
      className="w-80 h-full bg-card border-l border-border flex flex-col font-sans text-foreground"
      aria-label="Ort Companion HUD"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center space-x-2">
          {/* Inseparable Brand Pair: Orange dot + Milk White text */}
          <span className="w-2 h-2 rounded-full bg-primary" />
          <span className="font-mono text-ui-xs uppercase tracking-wider text-foreground">
            {name} // {state}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-foreground-subtle hover:text-foreground font-mono text-ui-xs transition-colors p-2 min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded"
          aria-label="Close Companion HUD"
        >
          [ESC]
        </button>
      </div>

      {/* AIF Memory Section */}
      <div className="p-4 border-b border-border space-y-2">
        <h3 className="font-mono text-ui-xs uppercase tracking-wider text-foreground-subtle">
          Cognitive Memory (AIF v4.1)
        </h3>
        <div className="grid grid-cols-2 gap-2 text-ui-xs font-mono">
          <div className="p-2 bg-background border border-border rounded">
            <span className="text-foreground-subtle block">INT16_CORE</span>
            <span className="text-primary font-bold text-ui-sm">{aifCoreCount} blocks</span>
          </div>
          <div className="p-2 bg-background border border-border rounded">
            <span className="text-foreground-subtle block">INT8_RING</span>
            <span className="text-foreground font-bold text-ui-sm">{aifRingCount} blocks</span>
          </div>
        </div>
      </div>

      {/* Reminders List */}
      <div className="p-4 flex-1 overflow-y-auto space-y-3">
        <h3 className="font-mono text-ui-xs uppercase tracking-wider text-foreground-subtle">
          Active Reminders
        </h3>
        {recentReminders.length === 0 ? (
          <p className="text-ui-xs text-foreground-subtlest italic">No pending reminders</p>
        ) : (
          recentReminders.map((r) => (
            <div
              key={r.id}
              className="p-2.5 bg-background border border-border rounded text-ui-xs flex justify-between items-center"
            >
              <span className="text-foreground truncate pr-2">{r.title}</span>
              <span className="font-mono text-ui-xs uppercase text-primary">
                [{r.priority}]
              </span>
            </div>
          ))
        )}
      </div>

      {/* Footer Notice */}
      <div className="p-3 border-t border-border text-center font-mono text-ui-xs text-foreground-subtle">
        SEDNIUM // SOVEREIGN RUNTIME
      </div>
    </aside>
  );
};
```

---

### 7.2 Mobile Jetpack Compose Component: `OrtCompanionComponents.kt`

```kotlin
package oorty.sednium.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import oorty.sednium.app.ui.theme.SedniumColors

// Canonical Monorepo Layout Primitives
private val HairlineBorder = BorderStroke(1.dp, Color(0x1AFFFFFF))
private val MinTouchTarget = 48.dp

@Composable
fun OrtCompanionHeader(
    status: String,
    aifBlockCount: Int,
    onOpenHud: () -> Unit
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .height(56.dp)
            .clickable(onClick = onOpenHud),
        color = SedniumColors.DarkBackground,
        border = HairlineBorder
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                // Inseparable Brand Pair: Orange dot + Milk White text
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .background(SedniumColors.Orange, CircleShape)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "ORT // $status",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Milk,
                    fontSize = 12.sp,
                    letterSpacing = 1.sp
                )
            }
            Text(
                text = "AIF: $aifBlockCount",
                fontFamily = FontFamily.Monospace,
                color = SedniumColors.Orange,
                fontSize = 12.sp
            )
        }
    }
}

@Composable
fun OrtThoughtReflection(
    reflectionText: String,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
    ) {
        // Sednium Orange Hairline Left Rule
        Box(
            modifier = Modifier
                .width(2.dp)
                .fillMaxHeight()
                .background(SedniumColors.Orange)
        )
        Spacer(modifier = Modifier.width(12.dp))
        // Thought Monologue in Serif Italic (Crimson Pro)
        Text(
            text = reflectionText,
            fontFamily = FontFamily.Serif,
            fontStyle = FontStyle.Italic,
            color = SedniumColors.Milk.copy(alpha = 0.75f),
            fontSize = 14.sp,
            lineHeight = 20.sp
        )
    }
}

@Composable
fun OortsSwarmChip(
    activeWorkerCount: Int,
    elapsedSeconds: Float,
    onClick: () -> Unit
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .height(MinTouchTarget)
            .clickable(onClick = onClick),
        color = SedniumColors.DarkSurface,
        shape = RoundedCornerShape(4.dp),
        border = HairlineBorder
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .background(SedniumColors.Orange, CircleShape)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "OORTS // $activeWorkerCount ACTIVE WORKERS",
                    fontFamily = FontFamily.Monospace,
                    color = SedniumColors.Milk,
                    fontSize = 11.sp
                )
            }
            Text(
                text = "%.1fs".format(elapsedSeconds),
                fontFamily = FontFamily.Monospace,
                color = SedniumColors.Milk.copy(alpha = 0.5f),
                fontSize = 11.sp
            )
        }
    }
}
```

---

*End of Sednium UX and Interaction Blueprint. This specification directly governs UI implementation in desktop `@oorty/ui` and mobile `oorty.sednium.app.ui`.*