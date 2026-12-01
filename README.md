<div align="center">
  <img src="assets/oorty_icon.png" width="80" height="80" alt="Oorty Logo" />
  <h1>Oorty</h1>
  <h3>Autonomous Agentic Development Environment — Built by Sednium</h3>
  <p>Sole Developer: Ayush Pal · Publisher: Sednium Technologies</p>
  <p>Offline-Capable · GGUF/LiteRT Model Supervisor · Mobile LAN Sync · Terminal CLI Agent Frontend</p>
</div>

---

<div align="center">
  <a href="https://github.com/Sednium-Technologies/OORTY/releases"><img src="https://img.shields.io/badge/Desktop-v3.5.0-EC5E27?style=for-the-badge&logo=tauri&logoColor=white" alt="Desktop Version" /></a>
  <a href="https://github.com/Sednium-Technologies/OORTY/releases"><img src="https://img.shields.io/badge/Android-v3.5.0-EC5E27?style=for-the-badge&logo=android&logoColor=white" alt="Android Version" /></a>
  <a href="https://sednium.com"><img src="https://img.shields.io/badge/publisher-sednium.com-333333?style=for-the-badge&logo=shield&logoColor=white" alt="Publisher" /></a>
  <a href="mailto:support@sednium.com"><img src="https://img.shields.io/badge/support-support@sednium.com-EC5E27?style=for-the-badge&logo=gmail&logoColor=white" alt="Support" /></a>
  <a href="#-attribution--licenses"><img src="https://img.shields.io/badge/License-Apache_2.0_%2F_MIT-green?style=for-the-badge" alt="License" /></a>
</div>

  <br />

  ```
  ┌────────────────────────────────────────────────────────────────────────┐
  │  🥛 Milk White (#FDFBF7)  │  🍊 Burnt Orange (#EC5E27)  │  🖋️ Source Serif 4  │
  └────────────────────────────────────────────────────────────────────────┘
  ```
</div>

---

## 📑 Table of Contents

- [🌟 System Overview](#-system-overview)
- [✨ Key Features](#-key-features)
  - [Oorty Desktop (PC)](#1-oorty-desktop-pc)
  - [Oorty Mobile (Android)](#2-oorty-mobile-android)
  - [Zero-Knowledge LAN Migration & Remote Control](#3-zero-knowledge-lan-migration--remote-control)
  - [Terminal CLI Agent Frontend](#4-terminal-cli-agent-frontend)
- [🏗️ System Architecture & Repository Layout](#️-system-architecture--repository-layout)
- [🛠️ Prerequisites](#️-prerequisites)
- [🚀 Getting Started & Local Development](#-getting-started--local-development)
  - [Desktop App (PC)](#desktop-app-pc)
  - [Mobile App (Android)](#mobile-app-android)
- [⚙️ Configuration & Model Providers](#️-configuration--model-providers)
- [🧪 Testing & Quality Assurance](#-testing--quality-assurance)
- [🔒 Security & Credential Isolation](#-security--credential-isolation)
- [🔧 Troubleshooting & Diagnostics](#-troubleshooting--diagnostics)
- [📜 Attribution & Licenses](#-attribution--licenses)
- [🤝 Code of Conduct](#-code-of-conduct)

---

## 🌟 System Overview

**Oorty** is a sovereign, editorial-styled AI orchestrator that unifies **on-device native neural inference** (via GGUF/llama.cpp and Google LiteRT/MediaPipe), **Model Context Protocol (MCP) workflows**, **cross-device encrypted LAN synchronization**, and **Obsidian-compatible Markdown knowledge vaults** across both Desktop (Linux/macOS/Windows) and Android devices.

Unlike cloud-dependent assistants that require central accounts and continuous data telemetry, Oorty is designed from the ground up for **data sovereignty**:
1. **Local Neural Execution**: Run GGUF quantization models (Llama 3.3, Qwen 2.5 Coder, DeepSeek-R1) directly on your CPU/GPU/NPU without an internet connection.
2. **Encrypted P2P Sync**: Migrate chat histories, non-secret preferences, and model presets between your PC and Android phone over a local Wi-Fi connection with zero cloud middleman.
3. **Terminal CLI Agent Frontend**: Seamlessly connect to external CLI agent runtimes (Opencode, Commandcode, or Oorty CLI) running in your terminal; Oorty acts as a clean graphical frontend displaying rich markdown and diffs without raw terminal clutter.
4. **Obsidian-Compatible Knowledge Base**: All conversations are written dual-mode to Android SharedPreferences/LevelDB and clean Markdown files in `Documents/Oorty/chats/` for instant integration into personal knowledge management (PKM) workflows.

---

## ✨ Key Features

### 1. Oorty Desktop (PC)
- **Rust + Tauri v2 Runtime (`v3.5.0`) & Electron**: High-performance native desktop shell (`oorty-desktop-tauri`) backed by `oorty-core` and `oorty-services` Rust crates, with full Electron parity.
- **Local GGUF Model Supervisor**: Seamlessly scan, select, and run local `.gguf` weights with automated memory footprint and context sizing.
- **Dynamic Model Discovery**: Auto-detects local inference daemons (Ollama at `localhost:11434`, LM Studio at `localhost:1234`) and normalizes models into unified chat sessions.
- **Cloud Frontier Orchestration**: Native API support for OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, and DeepSeek.
- **Signed GitHub Auto-Updates**: Automatically tracks `Sednium-Technologies/OORTY` releases (Stable & Prerelease channels) with Minisign and SHA-256 verification.
- **Zero Proprietary Branding**: Clean, focused interface without unwanted upstream provider ads or pinned vendor plans.

### 2. Oorty Mobile (Android)
- **100% Kotlin & Jetpack Compose**: Beautiful, fluid Material 3 interface adhering to the signature Milk White (`#FDFBF7`) and Burnt Orange (`#EC5E27`) palette.
- **Zero-Mock Dual On-Device Inference**:
  - **Native C++ GGUF Engine**: llama.cpp compiled with ARM NEON / Dimensity NPU optimizations.
  - **Google LiteRT & MediaPipe GenAI**: GPU-accelerated mobile inference on Snapdragon and Tensor silicon.
- **Android Keystore Encryption**: API keys and auth tokens are secured using AES-256 hardware-backed keystore encryption (`AndroidKeystoreSecretStore`).
- **Markdown Vault**: Dual-write architecture writing conversation transcripts directly to `Documents/Oorty/` with full offline semantic search.
- **Live Hands-Free Voice Mode**: On-device voice activity detection (VAD) and speech recognition.

### 3. Zero-Knowledge LAN Migration & Remote Control
- **Point-to-Point Pairing**: Pair PC and Mobile devices using a dynamic QR code containing an ephemeral TLS fingerprint and single-use challenge.
- **Deterministic Chunk Verification**: Large conversation vaults are projected into portable canonical JSON, chunked with strict bounds, and validated via SHA-256 hashes.
- **Fail-Safe Secret Handling**: Portable settings exclude sensitive keystore secrets by default unless explicit provider-scoped consent is granted by the user.

### 4. Terminal CLI Agent Frontend
- **Headless Terminal Integration**: Run any terminal-based agent (such as Opencode, Commandcode, or Oorty CLI) in your terminal.
- **Clean Graphical Frontend**: Oorty connects via background stdio / protocol streams without displaying raw terminal clutter or xterm windows.
- **Rich Text & Diff Rendering**: View code diffs, markdown formatting, syntax highlighting, and progress cleanly in the native UI.
- **How to Use**:
  ```bash
  # 1. Run your preferred CLI agent with --stdio:
  opencode app-server --stdio
  # or: commandcode app-server --stdio
  # or: oorty app-server --stdio

  # 2. Launch Oorty Desktop:
  # Oorty connects to the background stream, acting as its clean graphical frontend.
  ```

---

## 🏗️ System Architecture & Repository Layout

The Oorty repository is structured with canonical root subdirectories for PC and Mobile platforms:

```text
Oorty/
├── .github/workflows/           # CI & multi-platform Release pipelines (Android, Linux AppImage, Windows, macOS)
├── crates/                      # Shared Rust workspace crates (oorty-core, oorty-services)
├── pc/                          # Desktop Applications (Rust + Tauri v2, Electron, React, Node.js)
│   ├── apps/
│   │   ├── oorty-desktop-tauri/ # Native Rust + Tauri v2 desktop app & signed GitHub updater
│   │   └── oorty-cli/           # Oorty CLI runtime
│   ├── packages/
│   │   ├── client/              # Main-to-renderer RPC client protocols
│   │   ├── desktop/             # Electron main process, windows & preload
│   │   ├── services/            # Task execution, migration service & models
│   │   ├── shared/              # Shared data contracts, schemas & projections
│   │   └── ui/                  # React workspace, chat canvas & settings
│   ├── config/                  # Provider templates & model presets
│   └── package.json             # Root pnpm workspace configuration
├── mobile/                      # Android Application (Kotlin, Jetpack Compose, C++ llama.cpp, LiteRT, ONNX)
└── website/                     # Official SEO-optimized landing site (oorty.sednium.com)
│
├── mobile/                      # Mobile Application (Android Native)
│   ├── app/
│   │   ├── src/main/cpp/        # C++ llama.cpp JNI bindings & CPU optimizers
│   │   ├── src/main/java/oorty/sednium/app/
│   │   │   ├── api/             # Cloud APIs & local engine wrappers
│   │   │   ├── model/           # App state & settings schemas
│   │   │   ├── sync/            # LAN migration client, secret store & crypto
│   │   │   ├── ui/              # Jetpack Compose screens, themes & components
│   │   │   └── vault/           # Markdown vault dual-writer & search indexer
│   │   └── build.gradle.kts     # Android module build configuration
│   ├── gradle/                  # Gradle wrapper binaries
│   ├── build.gradle.kts         # Root Gradle build script
│   └── settings.gradle.kts      # Gradle project settings
│
├── docs/                        # Architecture specs & research docs
│   └── OORTY_REMOTE_CONTROL_MIGRATION.md # LAN migration contract spec
│
├── website/                     # Landing page & documentation web assets
├── CODE_OF_CONDUCT.md           # Contributor Covenant v2.1
├── LICENSE                      # Project license
└── README.md                    # Root project documentation
```

### Compatibility Symlinks
For seamless backwards compatibility with earlier tooling and desktop launchers:
- `1.pc` -> Symlinked to `pc/`
- `2.mobile` -> Symlinked to `mobile/`

---

## 🛠️ Prerequisites

| Requirement | Desktop (PC) | Mobile (Android) |
| :--- | :--- | :--- |
| **Operating System** | Linux (x64/arm64), macOS (Intel/Apple Silicon), Windows 10/11 | Android 9.0+ (API level 28+) |
| **Runtime / SDK** | Node.js 20+ & pnpm 9+ | OpenJDK 17 or 21 & Android SDK 34+ |
| **Build Tools** | Python 3, GCC/Clang, Make | Android NDK (r26+), CMake 3.22+ |
| **Optional Local LLM** | Ollama, LM Studio, or local `.gguf` weights | Termux or downloaded `.gguf` model in `Downloads/` |

---

## 🚀 Getting Started & Local Development

### Desktop App (PC)

1. **Install Dependencies**:
   ```bash
   cd pc
   pnpm install
   ```

2. **Launch in Development Mode**:
   ```bash
   pnpm run dev
   ```

3. **Build Desktop Binary**:
   ```bash
   cd packages/desktop
   pnpm run build:no-runtime-assets
   ```
   Unpacked binaries will be located in `pc/packages/desktop/dist/linux-unpacked/` (or platform equivalent).

---

### Mobile App (Android)

1. **Configure Environment**:
   Ensure `local.properties` specifies your Android SDK directory:
   ```properties
   sdk.dir=/home/your-user/Android/Sdk
   ```

2. **Run Unit Tests**:
   ```bash
   cd mobile
   ./gradlew testDebugUnitTest
   ```

3. **Compile & Install Debug APK**:
   ```bash
   ./gradlew assembleDebug
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   ```

---

## ⚙️ Configuration & Model Providers

Oorty provides an intuitive Model Settings interface (`Settings -> Model settings`) supporting both local inference engines and cloud model providers:

- **Local Inference**:
  - **Ollama**: Pre-configured for `http://localhost:11434/v1`
  - **LM Studio**: Pre-configured for `http://localhost:1234/v1`
  - **Local Native GGUF**: Direct file-picker binding to `.gguf` weights on disk
- **Cloud Providers**:
  - **OpenAI**: GPT-4o, GPT-4o-mini, o1, o3-mini
  - **Anthropic**: Claude 3.5 Sonnet, Claude 3.5 Haiku, Claude 3 Opus
  - **Google Gemini**: Gemini 2.0 Flash, Gemini 1.5 Pro, Gemini 2.5 Flash
  - **DeepSeek**: DeepSeek-V3, DeepSeek-R1
  - **OpenRouter & Groq**: High-throughput distributed inference

---

## 🧪 Testing & Quality Assurance

Oorty enforces strict test coverage across portable data models, migration safety bounds, and local AI engines:

### PC Test Suite (Node.js Built-in Test Runner)
```bash
cd pc
node --import tsx --test packages/services/test/*.test.ts
```
Covers:
- `oortyDeviceMigration.test.ts`: Canonical JSON serialization, SHA-256 bounds, and section integrity.
- `oortyDeviceMigrationOwner.test.ts`: Zero-leakage credential export consent and idempotent merges.
- `oortyDeviceMigrationService.test.ts`: Transport lifecycle and retry guarantees.
- `modelDiscovery.test.ts`: OpenAI-compatible local model listing and error recovery.

### Mobile Test Suite (JUnit & Android Robolectric)
```bash
cd mobile
./gradlew testDebugUnitTest
```
Covers:
- `SyncContractTest.kt`: Verifies section descriptors and chunk limits against the PC migration contract.
- `AndroidMigrationRepositoryTest.kt`: Validates encrypted payload extraction and Keystore secret isolation.
- `SecretSettingsMigrationTest.kt`: Ensures non-secret settings survive keystore exceptions without data loss.
- `DimensityOptimizationTests.kt`: Evaluates CPU thread affinities and NPU offloading parameters.

---

## 🔒 Security & Credential Isolation

- **Zero Unintended Secret Export**: In LAN migration, the `SECRETS_API_KEYS` section is disabled by default. It can only be exported when the user explicitly grants provider-scoped consent during the pairing process.
- **Fail-Safe Android Keystore**: `StorageHelper.kt` separates portable UI preferences from Keystore credentials. If the hardware keystore encounters a transient fault, non-secret preferences are persisted without interruption while logging diagnostic warnings.
- **Safe Intent Dispatch**: All external intent launches (e.g. Termux download or GitHub links) specify `Intent.FLAG_ACTIVITY_NEW_TASK` to guarantee crash-free navigation across non-Activity contexts.

---

## 🔧 Troubleshooting & Diagnostics

### 1. Keystore Glitches / Settings Discarded
- **Symptom**: Preference changes in Android app revert after closing the screen.
- **Cause**: Android Keystore lock or hardware key invalidation.
- **Resolution**: Oorty automatically catches `SecretStoreReadException` and preserves non-secret settings to `sednium_storage`. Verify your lock screen PIN or biometrics are active on the device.

### 2. Termux Launch Crash
- **Symptom**: `AndroidRuntimeException: Calling startActivity() from outside of an Activity context requires the FLAG_ACTIVITY_NEW_TASK flag.`
- **Resolution**: Resolved in v3.14+. Ensure you are running the latest build.

### 3. LAN Migration Connection Failure
- **Symptom**: Camera scanner reads QR code but connection times out.
- **Resolution**:
  1. Confirm both PC and Android device are connected to the same Wi-Fi subnet.
  2. Verify firewall permits incoming TCP connections on the ephemeral port displayed in the PC pairing dialog.

---

## 📜 Attribution & Licenses

Oorty is solely developed by **Ayush Pal** and published by **Sednium Technologies** (https://sednium.com).
Official support, bug reporting, and feedback: **support@sednium.com**.

### Upstream Open-Source Projects & Credits:
- **ZCode Desktop Engine**: Portions of the PC desktop application architecture are derived from the open-source **ZCode** project under the **Apache License 2.0**.
  - Copyright © ZCode Contributors.
  - Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the License. You may obtain a copy of the License in [pc/LICENSE](pc/LICENSE) or at [http://www.apache.org/licenses/LICENSE-2.0](http://www.apache.org/licenses/LICENSE-2.0).
  - Complete third-party dependency acknowledgments are preserved in [pc/THIRD-PARTY-NOTICES.md](pc/THIRD-PARTY-NOTICES.md).
- **llama.cpp**: Created by Georgi Gerganov and the llama.cpp open-source community (MIT License).

---

## 🤝 Code of Conduct

Participation in the Oorty project is governed by the [Contributor Covenant](CODE_OF_CONDUCT.md), version 2.1. By contributing, you agree to uphold this code. Violations may be reported to support@sednium.com.
