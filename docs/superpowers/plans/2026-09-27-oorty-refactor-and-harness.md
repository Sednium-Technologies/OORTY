# Oorty Codebase Migration, Harness Tuning, Provider Logos, and Version 3.14 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate all occurrences, files, and folders named `zcode` to `oorty` across PC and Mobile codebases via automated Python script without breaking pnpm workspace linking or runtime stability; tune the Oorty PC harness default system prompt and expose a user-facing configuration control in settings; replace Lucide placeholder icons in model selectors with official PNG/SVG provider logos; and synchronize the version to `3.14` across both platforms.

**Architecture:**
- **Version 3.14 Alignment:** Automated script updates all 15 PC workspace `package.json` manifests, desktop `about.ts`, UI displays, and Android `build.gradle.kts` (`versionName = "3.14"`, `versionCode = 314`).
- **Provider Logos:** High-resolution PNG/SVG assets for Ollama, LM Studio, Local Native, Google Gemini, Groq, NVIDIA, and Command Code placed in `pc/packages/ui/src/assets/provider-icons/`, registered in `model-provider-logo-sources.json` and `ProviderLogo.tsx`, eliminating Lucide icon fallbacks in model pickers and login forms.
- **PC Harness System Prompt:** Tune `sections/identity.ts` for Oorty (Sednium identity, precision architecture, test-driven craftsmanship). Add `customSystemPrompt` to `AppSettings`, session creation schemas, and agent runtime. Expose a dedicated configuration textarea with "Reset to Default" in the settings UI.
- **Python Codebase Migration:** Two-phase Python migration tool (`pc/scripts/migrate_zcode_to_oorty.py`) with strict extension filtering and directory exclusion (`.git`, `node_modules`, `dist`, `build`, etc.). Token mapping (`@zcode/` -> `@oorty/`, `ZCODE_` -> `OORTY_`, `ZCode` -> `Oorty`, `zCode` -> `oorty`, `zcode` -> `oorty`) followed by bottom-up filesystem renaming (`os.walk(..., topdown=False)`). Backward compatibility maintained for `zcode://` deep links and legacy user data paths.
- **Workspace Relink & Verification:** Update `pnpm-workspace.yaml`, run `pnpm install --no-frozen-lockfile`, recompile TypeScript modules, run `./gradlew compileDebugKotlin`, and test the desktop launcher.

**Tech Stack:** Python 3, TypeScript, React 19, Electron, Node.js, Kotlin, Jetpack Compose, Gradle.

**Spec:** User instructions dated 2026-09-27.

## Global Constraints

- **Zero Breakage Guarantee:** The pnpm workspace linking, Electron packaging, launcher script `oorty`, and Android compile pipeline must remain 100% operational after renaming.
- **No Direct Binary Mutations:** Never modify binary files (`.png`, `.so`, `.jar`, `.asar`, etc.) or internal caches with text search-and-replace.
- **Backward Compatibility:** Accept both `oorty://` and `zcode://` deep link URL schemes. Retain automatic detection/migration for `~/.config/zcode` into `~/.config/oorty`.
- **Target Version:** Strictly `3.14` (represented as `"3.14"` in `package.json` and `versionName = "3.14"` in Android).
- **Icon Quality:** Provider logos must be crisp official vector SVGs or high-resolution PNGs (minimum 80x80), styled cleanly across light and dark themes.

---

### Task 1: Standardize App Version to 3.14 Across PC and Mobile

**Files:**
- Create: `pc/scripts/bump_version_3_14.py`
- Modify: `pc/package.json`
- Modify: `pc/packages/*/package.json` (all workspace packages)
- Modify: `pc/apps/*/package.json` & `pc/apps/*/packages/*/package.json`
- Modify: `mobile/app/build.gradle.kts:35-37`
- Modify: `mobile/app/src/main/java/oorty/sednium/app/ui/screens/SettingsScreen.kt`

**Interfaces:**
- Consumes: Existing version strings (`3.14.3`, `3.0.0`, `3.x`, etc.)
- Produces: Uniform version `"3.14"` in PC manifests and Android `versionName = "3.14"` / `versionCode = 314`.

- [ ] **Step 1: Write python version bump script**

Create `pc/scripts/bump_version_3_14.py`:
```python
#!/usr/bin/env python3
import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
TARGET_VERSION = "3.14"

# 1. Update PC package.json files
pc_dir = REPO_ROOT / "pc"
for p in pc_dir.rglob("package.json"):
    if any(x in p.parts for x in ["node_modules", "dist", "out", "build", ".turbo"]):
        continue
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        if "version" in data:
            data["version"] = TARGET_VERSION
            p.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            print(f"Updated {p.relative_to(REPO_ROOT)} -> {TARGET_VERSION}")
    except Exception as e:
        print(f"Error updating {p}: {e}")

# 2. Update Android build.gradle.kts
gradle_file = REPO_ROOT / "mobile" / "app" / "build.gradle.kts"
if gradle_file.exists():
    content = gradle_file.read_text(encoding="utf-8")
    content = re.sub(r'versionCode\s*=\s*\d+', 'versionCode = 314', content)
    content = re.sub(r'versionName\s*=\s*"[^"]+"', f'versionName = "{TARGET_VERSION}"', content)
    gradle_file.write_text(content, encoding="utf-8")
    print(f"Updated {gradle_file.relative_to(REPO_ROOT)} -> versionName = {TARGET_VERSION}")
```

- [ ] **Step 2: Run version bump script**

Run: `python3 pc/scripts/bump_version_3_14.py`
Expected: All `package.json` files and `build.gradle.kts` updated to version `3.14`.

- [ ] **Step 3: Update Android SettingsScreen display version**

In `mobile/app/src/main/java/oorty/sednium/app/ui/screens/SettingsScreen.kt`, ensure the About card or footer explicitly displays `Version 3.14`:
```kotlin
Text(
    text = "Oorty Mobile v3.14",
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant
)
```

- [ ] **Step 4: Verify version changes**

Run: `node -e 'console.log(require("./pc/package.json").version)'`
Expected: `3.14`
Run: `grep -E 'version(Name|Code)' mobile/app/build.gradle.kts`
Expected: `versionCode = 314` and `versionName = "3.14"`

---

### Task 2: Replace Lucide Placeholder Icons with Real Provider PNG/SVG Logos

**Files:**
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-ollama.png` (or `.svg`)
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-lmstudio.png` (or `.svg`)
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-local-native.svg`
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-gemini.svg`
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-groq.svg`
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-nvidia.svg`
- Create: `pc/packages/ui/src/assets/provider-icons/model-provider-commandcode.png`
- Modify: `pc/packages/ui/src/assets/provider-icons/model-provider-logo-sources.json`
- Modify: `pc/packages/ui/src/settings/model-provider-section/ProviderLogo.tsx:1-118`
- Modify: `pc/packages/ui/src/login/LoginApiKeyForm.tsx:210-275`

**Interfaces:**
- Consumes: Provider logo keys (`ollama`, `lmstudio`, `local-native`, `gemini`, `groq`, `nvidia`, `commandcode`).
- Produces: `BUILTIN_PROVIDER_LOGO_ASSETS` with complete image assets, removing Lucide fallbacks in `ProviderLogo.tsx`.

- [ ] **Step 1: Fetch and install official provider logo assets**

Download/create clean official SVGs and PNGs in `pc/packages/ui/src/assets/provider-icons/`:
- Ollama: Official llama vector mark (`model-provider-ollama.svg`)
- LM Studio: Official LMS robot mark (`model-provider-lmstudio.svg`)
- Local Native: Clean neural processor badge (`model-provider-local-native.svg`)
- Google Gemini: Official 4-point sparkle gradient vector (`model-provider-gemini.svg`)
- Groq: Official Groq orange vector mark (`model-provider-groq.svg`)
- NVIDIA: Official NVIDIA green eye emblem (`model-provider-nvidia.svg`)
- Command Code: Official Sednium Command Code terminal badge (`model-provider-commandcode.png`)

- [ ] **Step 2: Update model-provider-logo-sources.json**

Document all 7 new logo assets in `pc/packages/ui/src/assets/provider-icons/model-provider-logo-sources.json` with brand, file, source owner, and normalization details.

- [ ] **Step 3: Update ProviderLogo.tsx to bind all provider logos**

In `pc/packages/ui/src/settings/model-provider-section/ProviderLogo.tsx`:
Import the new assets:
```tsx
import ollamaLogo from "@/assets/provider-icons/model-provider-ollama.svg";
import lmstudioLogo from "@/assets/provider-icons/model-provider-lmstudio.svg";
import localNativeLogo from "@/assets/provider-icons/model-provider-local-native.svg";
import geminiLogo from "@/assets/provider-icons/model-provider-gemini.svg";
import groqLogo from "@/assets/provider-icons/model-provider-groq.svg";
import nvidiaLogo from "@/assets/provider-icons/model-provider-nvidia.svg";
import commandCodeLogo from "@/assets/provider-icons/model-provider-commandcode.png";
```
Register them in `BUILTIN_PROVIDER_LOGO_ASSETS`:
```tsx
const BUILTIN_PROVIDER_LOGO_ASSETS: Readonly<Record<string, BuiltinProviderLogoAsset>> = {
  zai: { light: zaiLogo },
  bigmodel: { light: bigModelLogo },
  "start-plan": { light: startPlanLogo },
  "moonshot-kimi": { light: moonshotKimiLogo },
  minimax: { light: miniMaxLogo },
  deepseek: { light: deepSeekLogo },
  "alibaba-model-studio": { light: alibabaModelStudioLogo },
  "xiaomi-mimo": { light: xiaomiMimoLogo },
  openai: { light: openAiLogo },
  anthropic: { light: anthropicLogo },
  xai: { light: xAiLogo },
  openrouter: { light: openrouterLight, dark: openrouterDark },
  opencode: { light: opencodeLight, dark: opencodeDark },
  // Newly bound providers:
  ollama: { light: ollamaLogo },
  lmstudio: { light: lmstudioLogo },
  "local-native": { light: localNativeLogo },
  gemini: { light: geminiLogo },
  groq: { light: groqLogo },
  nvidia: { light: nvidiaLogo },
  commandcode: { light: commandCodeLogo },
};
```
Remove the Lucide switch-case block from `ProviderLogo.tsx`, allowing all logos to flow naturally into `resolveBuiltinProviderLogoAsset` and render as `<img src={src} ... />` with smooth dark/light resolution.

- [ ] **Step 4: Update LoginApiKeyForm.tsx**

Replace Lucide icon elements in `pc/packages/ui/src/login/LoginApiKeyForm.tsx` (`<ServerIcon ... />`, `<HardDriveIcon ... />`, `<SparklesIcon ... />`, `<ZapIcon ... />`, `<CpuIcon ... />`, `<TerminalIcon ... />`) with `<ProviderLogo logo={{ type: "builtin", key: "..." }} className="size-4" />`.

- [ ] **Step 5: Verify UI typecheck and build**

Run: `tsc -p packages/ui/tsconfig.json --noEmit`
Expected: Zero compilation errors.

---

### Task 3: Tune PC Harness System Prompt and Add User Configurability

**Files:**
- Modify: `pc/apps/zcode-cli/packages/core/src/context/sections/identity.ts:15-55`
- Modify: `pc/packages/shared/src/protocol.ts:237-285`
- Modify: `pc/packages/shared/src/zcode-protocol/index.ts:1559-1581, 1703-1718`
- Modify: `pc/packages/services/src/zcode-agent/zcodeAgentService.ts`
- Modify: `pc/packages/ui/src/settingsPageHelpers.tsx`

**Interfaces:**
- Consumes: User-provided system prompt or fallback to tuned default Oorty harness prompt.
- Produces: `AppSettings.customSystemPrompt`, propagated to `AgentRuntimeConfig.systemPrompt` via RPC.

- [ ] **Step 1: Tune default identity and harness prompt in identity.ts**

Update `pc/apps/zcode-cli/packages/core/src/context/sections/identity.ts`:
```ts
export const DEFAULT_OORTY_SYSTEM_PROMPT =
  "You are Oorty, an elite AI software engineering agent built by Sednium. " +
  "You help users with software engineering, architecture, debugging, refactoring, and system design tasks with speed, precision, and production-grade craftsmanship.\n\n" +
  "Core Directives:\n" +
  "1. Think methodically: assess architecture, dependencies, and performance before modifying code.\n" +
  "2. Write robust, clean, and type-safe production code with full context (no lazy placeholders).\n" +
  "3. Validate changes with tests and commands, ensuring zero regressions.\n" +
  "4. Use specialized tools directly instead of asking the user to manually perform tasks.";

export function buildHarnessBlock(): string {
  return [
    "# Harness",
    "- Text you output outside of tool use is displayed to the user as Github-flavored markdown in a terminal.",
    "- Tools run behind a user-selected permission mode; a denied call means the user declined it \u2014 adjust, don't retry verbatim.",
    "- The system may send updates, reminders, or modifications to rules via mid-conversation system turns. These are system-controlled, unlike function results. Hooks may intercept tool calls; treat hook output as user feedback.",
    "- Prefer the dedicated file/search tools over shell commands when one fits. Independent tool calls can run in parallel in one response.",
    "- Reference code as `file_path:line_number` \u2014 it's clickable.",
  ].join("\n");
}
```

- [ ] **Step 2: Add customSystemPrompt to AppSettings and Protocol**

In `pc/packages/shared/src/protocol.ts`:
```ts
export interface AppSettings {
  ...
  /** Custom system prompt override / tuning for Oorty harness */
  customSystemPrompt?: string;
}
```

In `pc/packages/shared/src/zcode-protocol/index.ts`:
Add `customSystemPrompt: z.string().optional()` to `zcodeSessionCreateParamsSchema` and `zcodeSessionRuntimePreferencesResultSchema`.

- [ ] **Step 3: Wire customSystemPrompt in Services & Agent Runtime**

In `pc/packages/services/src/zcode-agent/zcodeAgentService.ts`, when preparing session runtime preferences or spawning the session, resolve `customSystemPrompt` from the setting service and pass it to `AgentRuntimeConfig.systemPrompt`.

- [ ] **Step 4: Add System Prompt Configuration Card in Settings UI**

In `pc/packages/ui/src/settingsPageHelpers.tsx`, add a card in `GeneralSectionContent`:
- Heading: "Agent Harness & System Prompt"
- Description: "Configure or tune the default system prompt used by Oorty across all sessions."
- Textarea displaying `customSystemPrompt` (defaulting to `DEFAULT_OORTY_SYSTEM_PROMPT`).
- "Save Prompt" button with toast notification.
- "Reset to Default" button to restore the tuned Sednium prompt.

- [ ] **Step 5: Verify TypeScript compilation**

Run: `tsc -b packages/shared packages/services packages/ui`
Expected: Exits with code 0.

---

### Task 4: Python Migration Script for `zcode` -> `oorty` Codebase Renaming

**Files:**
- Create: `pc/scripts/migrate_zcode_to_oorty.py`
- Modify: `pc/pnpm-workspace.yaml`
- Rename: Folders and files matching `*zcode*` across `pc/` and `mobile/`

**Interfaces:**
- Consumes: Codebase containing `zcode` tokens and paths.
- Produces: Unified `oorty` codebase with backward-compatible deep links and clean workspace references.

- [ ] **Step 1: Write migrate_zcode_to_oorty.py**

Create `pc/scripts/migrate_zcode_to_oorty.py`:
- Configurable dry-run mode (`--dry-run`) and execute mode (`--execute`).
- Excludes: `.git`, `node_modules`, `dist`, `out`, `build`, `.gradle`, `cache`, binary extensions (`.png`, `.jpg`, `.ico`, `.bin`, `.so`, `.jar`, `.asar`, etc.).
- Target extensions: `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.json`, `.yaml`, `.yml`, `.md`, `.kt`, `.kts`, `.xml`, `.gradle`, `.sh`, `.env*`.
- Replacement pairs in strict precedence:
  1. `@zcode/` -> `@oorty/`
  2. `ZCODE_` -> `OORTY_`
  3. `ZCode` -> `Oorty`
  4. `zCode` -> `oorty`
  5. `zcode-` -> `oorty-`
  6. `zcode` -> `oorty`
- Deep link compatibility safeguard: In desktop URL handler (`desktopDeepLinkUrl.ts` / `desktopLinuxDeepLinkRegistration.ts`), keep protocol handler registering both `oorty` and `zcode` so legacy links function seamlessly.
- Filesystem pass: Bottom-up rename using `os.walk(topdown=False)`:
  - If a file or folder name contains `zcode` (or `ZCode`), rename it replacing `zcode` with `oorty` (or `ZCode` with `Oorty`).

- [ ] **Step 2: Run dry-run and inspect results**

Run: `python3 pc/scripts/migrate_zcode_to_oorty.py --dry-run`
Expected: Detailed summary of files to be modified and paths to be renamed, with zero unexpected binary alterations.

- [ ] **Step 3: Execute migration script**

Run: `python3 pc/scripts/migrate_zcode_to_oorty.py --execute`
Expected: All source tokens updated and directories/files renamed cleanly.

- [ ] **Step 4: Update pnpm-workspace.yaml**

Ensure `pc/pnpm-workspace.yaml` matches the new directory paths:
```yaml
packages:
  - packages/*
  - apps/oorty-cli
  - apps/oorty-cli/packages/*
  - apps/oorty-cli/tools/*
```

---

### Task 5: Monorepo Re-linking & End-to-End Build Verification

**Files:**
- Modify: `pc/pnpm-lock.yaml` (regenerated via pnpm)
- Validate: `pc/scripts/builtin-provider-config.mjs`
- Validate: Desktop launcher `~/.local/bin/oorty`

- [ ] **Step 1: Relink pnpm workspace dependencies**

Run: `cd /run/media/bhoid/StorageVault/WEbs/Oorty/pc && pnpm install --no-frozen-lockfile`
Expected: Resolves all `@oorty/*` workspace packages and recreates symlinks cleanly.

- [ ] **Step 2: Validate Built-in Provider Configuration**

Run: `cd /run/media/bhoid/StorageVault/WEbs/Oorty/pc && node scripts/builtin-provider-config.mjs`
Expected: Exits with code 0 (`PC Config Valid!`).

- [ ] **Step 3: Run TypeScript typecheck across PC packages**

Run: `cd /run/media/bhoid/StorageVault/WEbs/Oorty/pc && pnpm typecheck` (or `tsc -b`)
Expected: All packages compile with code 0.

- [ ] **Step 4: Run Android compilation**

Run: `cd /run/media/bhoid/StorageVault/WEbs/Oorty/mobile && ./gradlew compileDebugKotlin`
Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 5: Verify Desktop application launch**

Run: `timeout 5s /home/bhoid/.local/bin/oorty || true`
Expected: Launches cleanly without module resolution or driver crashes.
