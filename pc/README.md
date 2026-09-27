# Oorty

<div align="center">
  <img src="packages/desktop/build/icon.png" alt="Oorty" width="128" height="128" />
  <h3>Autonomous Agentic Development Environment — Built by Sednium</h3>
  <p>Offline-Capable · GGUF/LiteRT Model Supervisor · Mobile LAN Sync · Google Antigravity Bridge</p>
</div>

---

## 🌟 Overview

**Oorty** is an open-source, privacy-first Agentic Development Environment built by Sednium and designed for high-performance agentic coding workflows. Oorty strips away corporate telemetry, tracking, and mandatory authentication gates, replacing them with a local developer profile and a suite of offline and hybrid AI tools.

### 🔑 Key Features

1. **Zero Telemetry & Offline Core**:
   - Complete removal of `@arms/rum-electron` and all Alibaba Cloud / remote analytics endpoints.
   - Bypassed login gates: boots straight into your local workspace with zero cloud account requirements.
   - Fully functional offline agentic loops and terminal tooling.

2. **Native GGUF Model Supervisor**:
   - Dedicated process supervisor for `llama-server` / `llama.cpp`.
   - Automatic GPU offloading (`-ngl`), context window customization, and process crash isolation.
   - Built-in OpenAI-compatible API endpoint (`http://127.0.0.1:8080/v1`) ready for local agent execution.

3. **QR Remote Control & Mobile LAN Sync**:
   - Direct trusted-LAN pairing with the Oorty Android app over `ws://<LAN_IP>:3842/oorty-sync/v1`.
   - Short-lived single-use QR invitation, SAS confirmation, and encrypted migration chunks with no external relay.
   - Remote task list/snapshot/prompt flow reuses the PC-owned session and task runtime; unsupported terminal/native-permission RPCs are not exposed.

4. **Google Credential & Gemini Bridge**:
   - Optional discovery of user-owned Google credentials from `~/.gemini/`, `~/.antigravity/`, and gcloud ADC locations.
   - Truthful Gemini model discovery and API rate-limit metadata; no claim of Antigravity plan entitlement.
   - Google API keys are configured through the existing provider settings/credential owner, not the status dialog.
   - Provider execution and migration secrets are kept out of renderer-visible status data.

5. **Signature Oorty Visual Identity**:
   - Distinctive, intentional aesthetic with **Urbanist** typography and Oorty design system.
   - Color palette: Milk White (`#FDFBF7`), Dark Charcoal (`#181818` / `#1E1E1E`), and SedRed Accent (`#EC5E27`).

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: >= 24.0.0 (v24 or v26)
- **pnpm**: >= 10.0.0
- **Optional**: `llama-server` (from `llama-cpp`) installed in PATH or configured via UI for local GGUF models.

### Installation

```bash
# Clone the repository
git clone https://github.com/sednium/oorty-pc.git
cd oorty-pc

# Install dependencies
pnpm install
```

### Running in Development

```bash
# Launch Oorty PC Desktop in development mode
pnpm dev:desktop
```

---

## 📦 Building & Packaging

### Arch Linux Package

Oorty PC includes native support for Arch Linux packaging:

```bash
# Build the native Arch pacman package (.pkg.tar.zst)
pnpm build:arch

# Alternatively, package via PKGBUILD:
cd packaging/arch
makepkg -si
```

### Windows Executable (.exe)

Oorty PC uses `electron-builder` with an NSIS installer target for Windows:

```bash
# Build Windows NSIS installer
pnpm build:win

# Or using the PowerShell packaging script:
powershell -ExecutionPolicy Bypass -File packaging/windows/build-windows.ps1
```

The installer executable (`Oorty PC-<version>-win-x64.exe`) will be generated in `packages/desktop/dist/`.

---

## 🏗️ Architecture & Integrations

- **GGUF Supervisor**: Located in [`packages/desktop/src/main/gguf/`](packages/desktop/src/main/gguf/). Manages child process lifecycle, port availability, model file selection, and provides status telemetry to the renderer.
- **LAN Sync Daemon**: Located in [`packages/desktop/src/main/sync/`](packages/desktop/src/main/sync/). Provides the exact-path pairing endpoint, encrypted migration protocol, and PC-owned remote task bridge.
- **Google Credential Bridge**: Located in [`packages/desktop/src/main/antigravity/`](packages/desktop/src/main/antigravity/). Discovers authorized local Google credentials and queries Gemini-compatible model/status endpoints without exposing token material.
- **Migration specification**: See [`docs/specs/OORTY_DEVICE_MIGRATION.md`](docs/specs/OORTY_DEVICE_MIGRATION.md) and the Android counterpart at [`../2.mobile/docs/OORTY_REMOTE_CONTROL_MIGRATION.md`](../2.mobile/docs/OORTY_REMOTE_CONTROL_MIGRATION.md).

---

## 🛡️ License

Oorty PC is released under the **Apache-2.0** License.
Copyright © 2026 Sednium Technologies.
