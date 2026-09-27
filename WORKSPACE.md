# Oorty Monorepo Workspace

This repository is the unified Oorty monorepo, housing both desktop and mobile platforms under a single versioned codebase:

- `pc/` — Oorty PC (Electron desktop, agent harness runtime, provider services, and LAN sync bridge)
- `mobile/` — Oorty Mobile (Android app with offline GGUF/LiteRT on-device inference, live voice, and remote sync)

## Local Development

Run each platform from its dedicated workspace:

### Oorty PC
```bash
cd pc
pnpm install
pnpm dev:desktop
```

### Oorty Mobile (Android)
```bash
cd mobile
./gradlew assembleDebug
```

The PC and Android platforms communicate over trusted-LAN pairing with end-to-end authenticated encryption.

