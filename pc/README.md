# Oorty

<div align="center">
  <img src="packages/desktop/build/icon.png" alt="Oorty" width="128" height="128" />
  <h3>Autonomous Agentic Development Environment — Built by Sednium</h3>
  <p>Sole Developer: Ayush Pal · Publisher: Sednium Technologies · Support: support@sednium.com</p>
  <p>Offline-Capable · GGUF/LiteRT Model Supervisor · Mobile LAN Sync · Terminal CLI Agent Frontend</p>
</div>

---

## 🌟 Overview

**Oorty** is an open-source, privacy-first Agentic Development Environment developed solely by **Ayush Pal** and published by **Sednium Technologies** (https://sednium.com). Designed for high-performance agentic coding workflows, Oorty strips away corporate telemetry, tracking, and mandatory authentication gates, replacing them with a local developer profile and a suite of offline and hybrid AI tools.

### 🔑 Key Features

1. **Zero Telemetry & Offline Core**:
   - Complete removal of `@arms/rum-electron` and all remote analytics endpoints.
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

4. **Terminal CLI Agent Frontend**:
   - Seamlessly connect to external CLI agent runtimes (such as Opencode, Commandcode, or Oorty CLI) executing in the background.
   - Oorty serves as their graphical frontend, cleanly presenting formatted text, markdown, and code changes without terminal clutter.
   - Zero-overhead stdio/protocol streams: launch the agent in your terminal, and interact via Oorty's elegant UI.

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

### Linux AppImage

```bash
# Production Linux bundle (AppImage + deb + rpm + pacman)
pnpm build:linux

# AppImage only
pnpm build:linux:appimage
```

Release bundles are built with `OORTY_ENV=production`. Without it the packaged app falls back to the `test` backend environment and ships test provider configuration, which produces an artifact that behaves like a debug build.

> **Requires `libfuse2`.** The AppImage mounts through FUSE 2 (`libfuse.so.2`). Distributions that ship only FUSE 3 — Ubuntu 22.04+, Debian 12+, Fedora 40+, Arch and CachyOS — fail to launch it with `dlopen(): error loading libfuse.so.2` or `Cannot mount AppImage, please check your FUSE setup.`
>
> ```bash
> sudo pacman -S fuse2          # Arch Linux, CachyOS
> sudo apt install libfuse2     # Ubuntu 22.04+, Debian 12+
> sudo dnf install fuse         # Fedora (fuse2 package)
> ```
>
> Arch-family distributions no longer package `fuse2` in the official repositories. On those systems run `./Oorty-<version>-linux-x86_64.AppImage --appimage-extract-and-run`, or install the `deb`, `rpm`, or `pacman` package built alongside it — none of those have a FUSE dependency.

---

## 🏗️ Architecture & Integrations

- **GGUF Supervisor**: Located in [`packages/desktop/src/main/gguf/`](packages/desktop/src/main/gguf/). Manages child process lifecycle, port availability, model file selection, and provides status telemetry to the renderer.
- **LAN Sync Daemon**: Located in [`packages/desktop/src/main/sync/`](packages/desktop/src/main/sync/). Provides the exact-path pairing endpoint, encrypted migration protocol, and PC-owned remote task bridge.
- **Terminal CLI Agent Frontend**: Enables Oorty to act as a graphical frontend for headless CLI agents (Opencode, Commandcode, Oorty CLI) over background stdio streams without visual terminal clutter:
  ```bash
  # Launch your CLI agent in the terminal with stdio protocol:
  opencode app-server --stdio     # or: commandcode app-server --stdio
  # Oorty automatically presents the interactive text, markdown, and diff stream in its clean UI.
  ```
- **Migration specification**: See [`docs/specs/OORTY_DEVICE_MIGRATION.md`](docs/specs/OORTY_DEVICE_MIGRATION.md) and the Android counterpart at [`../2.mobile/docs/OORTY_REMOTE_CONTROL_MIGRATION.md`](../2.mobile/docs/OORTY_REMOTE_CONTROL_MIGRATION.md).

---

## 🛡️ License & Attribution

Oorty is solely developed by **Ayush Pal** and published by **Sednium Technologies** (https://sednium.com).
Official support, bug reports, and feedback: **support@sednium.com**.

Oorty PC is released under the **Apache-2.0** License.
Copyright © 2026 Sednium Technologies.
