# Oorty

<div align="center">
  <img src="public/logo/icons/1024x1024.png" alt="Oorty" width="128" height="128" />
</div>
<p align="center">
  <a href="https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=47ag983c-8fcb-4d6d-814b-5395193a712c&amp;qr_code=true">Feishu community</a> ·
  <a href="https://discord.gg/z9aBcQXZQ3">Discord</a>
</p>
<p align="center">
  <a href="README.md">简体中文</a> | English
</p>

Oorty is an AI coding workspace with desktop, browser, and terminal interfaces. This repository contains the clients, backend services, shared UI, and Agent CLI and runtime source code.

## Updates

- 2026-9-23: Updated to Oorty v3.14.

## Setup

Install Git, Node.js **24.14.0**, and pnpm **10.33.2**. [mise.toml](mise.toml) is the source of truth for tool versions. Run all development and packaging commands below from the repository root.

```bash
pnpm bootstrap
```

`pnpm bootstrap` installs workspace dependencies, prepares local desktop runtime assets, and runs `build:bootstrap`.

The Agent CLI and runtime source code lives in [apps/oorty-cli/](apps/oorty-cli/) as a regular directory included when you clone this repository. No separate checkout or Git submodule initialization is required.

Additional setup and build commands:

| Command                        | Purpose                                                                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                 | Install dependencies                                                                                                                |
| `pnpm prepare:desktop-runtime` | Prepare desktop runtime assets, including remote assets by default                                                                  |
| `pnpm prepare:remote-assets`   | Prepare remote runtime assets separately                                                                                            |
| `pnpm bootstrap:with-remote`   | Set up dependencies and local and remote assets, then build the relevant packages sequentially; skip the desktop application bundle |
| `pnpm build`                   | Recursively run each workspace package's build script, including its asset preparation steps                                        |

The default `bootstrap` skips remote asset preparation and is suitable for local desktop development. Run the corresponding preparation command when working with remote workspaces or validating remote distribution assets.

## Development and Usage

### Desktop

```bash
pnpm dev:desktop

# Use the test environment
pnpm dev:desktop:test
```

`pnpm dev:desktop` defaults to `pnpm dev:desktop:prod` and uses production service configuration. The startup script prepares local runtime assets, builds the desktop Agent, then starts Electron and source watchers.

Set `OORTY_DATA_BASE_DIR` to use a separate development data directory. For example, on macOS / Linux:

```bash
OORTY_DATA_BASE_DIR="$HOME/.oorty-dev-home" pnpm dev:desktop:test
```

### Web Development

Use development mode when editing Web or backend source code:

```bash
pnpm dev:web

# Set the backend workspace (macOS / Linux)
OORTY_SERVER_WORKSPACE=/path/to/project pnpm dev:web
```

This starts both the Web development server (default: `http://localhost:5173`) and the backend (default: `http://localhost:3030`). Open the Web development server in your browser. `/ws` and general `/api` requests are proxied to the local backend; `/api/v1/oauth/token` is proxied separately to the configured product service.

After changing Agent source code, run `pnpm --filter @oorty/cli... build` and restart the service. To validate the complete distribution, extract and run it as described under Packaging → Oorty CLI distribution below.

### Oorty CLI distribution

The command-line distribution includes the TUI, Web client, and Agent behind one `oorty` command. With no arguments it starts the TUI; a leading `--web` starts Web mode; all other arguments go to the existing Agent CLI. Both modes run locally without Electron.

```bash
# Start the terminal UI by default
oorty

# Start the Web interface
oorty --web

# Set the project and port without opening a browser automatically
oorty --web --workspace /path/to/project --port 3030 --no-open

# Show CLI or Web options
oorty --help
oorty --web --help
```

In Web mode, it uses the current directory as the workspace, listens on `127.0.0.1` without token authentication by default, selects an available port, and opens a browser. Use the URL printed in the terminal and press `Ctrl+C` to stop the service. For LAN access, use `--host 0.0.0.0`; listening on a non-local address generates an access token by default. Use the token-bearing URL printed in the terminal. Set a token with `--token`, or disable token authentication with `--no-token`.

When starting the general Web service's HTTP entry directly, configure API/WebSocket authentication with `OORTY_SERVER_AUTH_TOKEN`. When creating the service programmatically, use the `authToken` option.

See Packaging below for build instructions. `pnpm build:oorty` only creates the distribution; it does not replace an existing `oorty` on `PATH`. If the command still points to an older installation or another checkout, check it with `command -v oorty` on macOS / Linux or `where.exe oorty` on Windows.

### CLI Source Development

Use the source entry when developing the TUI or Agent:

```bash
pnpm --filter @oorty/cli dev --help
pnpm --filter @oorty/cli dev

# Build the CLI and its workspace dependencies
pnpm --filter @oorty/cli... build
node apps/oorty-cli/packages/cli/dist/oorty.cjs --help
```

This entry runs the Agent CLI directly and does not handle the distribution's `--web` switch. Use `pnpm dev:web` for Web development, or the extracted `bin/oorty.mjs` shown below to test the unified command.

## Configuration

The root [.env.example](.env.example) provides sample service URLs and build configuration. Copy it to `.env` as needed and place local overrides in `.env.local`. Select the Desktop development environment with `dev:desktop:test` or `dev:desktop:prod`.

| Setting                              | Purpose                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------- |
| `ZCODE_DATA_BASE_DIR`                | Base directory for application data, stored under its `.zcode/` subdirectory            |
| `OORTY_SERVER_WORKSPACE`             | Workspace path for the Web backend                                                      |
| `OORTY_BUILTIN_PROVIDER_CONFIG_FILE` | Path to a local provider configuration file; uses the built-in configuration when unset |
| `OORTY_DIST_BASE_URL`                | Download base URL used by the CLI distribution installer                                |

Runtime variables can be set explicitly in the environment of the startup command. See [config/README.md](config/README.md) for the default configuration shipped with the client.

## Packaging

See [third-party/README.md](third-party/README.md) for notice generation, distribution checks, and where the notices are included in each distribution.

### Desktop

```bash
pnpm bundle:desktop

# Set the target platform and CPU architecture
pnpm bundle:desktop -- --os win --arch x64

pnpm bundle:desktop -- --help
```

The default target is macOS arm64, and the default output directory is `packages/desktop/dist/`. `--os` accepts `mac`, `win`, or `linux`; `--arch` accepts `x64` or `arm64`. Packaging and signing require the tools and configuration for the target platform.

Release bundles are built with `OORTY_ENV=production`; without it the packaged app falls back to the `test` backend environment and ships test provider configuration. Use `pnpm build:linux` or `pnpm build:linux:appimage` for a production Linux AppImage.

#### Linux AppImage requires libfuse2

The Linux AppImage uses the AppImageKit runtime, which mounts through **FUSE 2** (`libfuse.so.2`). Recent distributions ship only FUSE 3, so the image fails to start with `dlopen(): error loading libfuse.so.2` or `Cannot mount AppImage, please check your FUSE setup.`

Install the compatibility package:

```bash
sudo pacman -S fuse2          # Arch Linux, CachyOS
sudo apt install libfuse2     # Ubuntu 22.04+, Debian 12+
sudo dnf install fuse         # Fedora (fuse2 package)
```

Arch-family distributions no longer ship `fuse2` in the official repositories. On those systems, extract and run the image instead of installing anything:

```bash
./Oorty-<version>-linux-x86_64.AppImage --appimage-extract-and-run
```

The `deb`, `rpm`, and `pacman` packages built alongside the AppImage have no FUSE dependency and are the better choice on these distributions.

### Oorty CLI distribution

Run `pnpm build:oorty` to build the CLI/TUI, backend, and Web client, collect the TUI native libraries, workers, and runtime dependencies, then assemble the distribution. Running the distribution still requires Node.js; use the version specified in `mise.toml`.

Before packaging, set the download base URL with `OORTY_DIST_BASE_URL` in `.env`, `.env.local`, or the process environment, or pass it through `--base-url`. The URL below is a placeholder; replace it with your hosting URL when publishing:

```bash
pnpm build:oorty --base-url https://downloads.example.com/oorty/

# When OORTY_DIST_BASE_URL is already configured
pnpm build:oorty

# Repackage existing Agent, backend, and Web build outputs
pnpm build:oorty --skip-build

# Show options for the version, output directory, and more
pnpm build:oorty --help
```

The version defaults to the root `package.json` version. Output is written to `dist/oorty/`:

- `releases/<version>/oorty-<version>.tar.gz`: runtime package.
- `releases/<version>/sha256.txt`: checksum file.
- `latest.json` and `install.sh`: version index and installer.

Upload the entire directory to the configured download base URL. The installer downloads the runtime package from that URL, installs it to `~/.zcode/runtime` by default, and creates the `zcode` command in `~/.local/bin`. Override these directories with `ZCODE_DIST_HOME` and `ZCODE_DIST_BIN_DIR`, respectively.

Existing Lite users should switch to the new build command, environment variables, and installer. Installation does not remove old Lite directories or migrate/delete session data.

To test a packaged build locally, extract and run it directly without uploading or installing it:

```bash
oorty_version=$(node -p "require('./dist/oorty/latest.json').version")
mkdir -p dist/oorty/debug
tar -xzf "dist/oorty/releases/$oorty_version/oorty-$oorty_version.tar.gz" \
  -C dist/oorty/debug
# Start the TUI by default
node dist/oorty/debug/oorty/bin/oorty.mjs

# Start Web mode
node dist/oorty/debug/oorty/bin/oorty.mjs --web \
  --workspace "$PWD" --port 3030 --no-open
```

Open `http://127.0.0.1:3030` to validate the complete flow, with one backend serving the Web pages and running the Agent. The port must be available; if `pnpm dev:web` is already running, choose another `--port`.

## Repository Structure

| Directory                                            | Responsibility                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `packages/desktop`                                   | Electron Main, Host, Renderer, and desktop packaging                                    |
| `packages/web`                                       | Web client                                                                              |
| `packages/server`                                    | HTTP / WebSocket services and remote connections                                        |
| `packages/oorty-server-cli`                          | Standalone server startup and process management                                        |
| `packages/ui`                                        | Shared React components, hooks, and Zustand state                                       |
| `packages/services`                                  | Business services and persistence                                                       |
| `packages/shared`, `packages/rpc`, `packages/client` | Shared protocols and types, RPC framework, and Agent client SDK                         |
| `packages/provider`, `packages/provider-node`        | Common provider capabilities and Node implementations                                   |
| `apps/oorty-cli`                                     | Agent CLI, TUI, runtime, and tools                                                      |
| `scripts`, `config`, `third-party`                   | Build and maintenance scripts, built-in configuration, and third-party notice materials |

## Terminal CLI Agent Frontend

Oorty can act as a clean graphical frontend for running terminal CLI agents (such as Opencode, Commandcode, or Oorty CLI). Run the agent in your terminal; Oorty connects via background stdio streams and displays formatted text, markdown, and diffs cleanly without visual terminal clutter:

```bash
# 1. Run your CLI agent with --stdio in terminal:
opencode app-server --stdio     # or: commandcode app-server --stdio
# 2. Open Oorty to interact with the agent via a polished graphical interface.
```

## Sole Developer & Attribution

Oorty is solely developed by **Ayush Pal** and published by **Sednium Technologies** (https://sednium.com).
Official support, bug reporting, and feedback: **support@sednium.com**.

## Project Notice

See [NOTICE.md](NOTICE.md) for feature and promotion scope, maintenance policy, execution and data risks, licensing, and third-party copyright information.
