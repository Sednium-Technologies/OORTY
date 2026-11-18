#!/usr/bin/env bash
set -euo pipefail

# Oorty PC - Arch Linux Packaging Helper
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

echo "=== Oorty: Building Arch Linux Package ==="
cd "${REPO_ROOT}"
export ZCODE_ENV=production

# Step 1: Ensure workspace build with runtime assets (agent bundle and native tools)
echo "-> Preparing runtime assets and building UI..."
pnpm --filter @zcode/desktop build

# Step 2: Build pacman package via electron-builder
echo "-> Packaging pacman (.pkg.tar.zst) artifact via electron-builder..."
pnpm --filter @zcode/desktop exec electron-builder --config electron-builder.config.js --linux pacman --x64

echo "=== Build Complete! ==="
echo "Artifact location: packages/desktop/dist/"
ls -la packages/desktop/dist/*.pkg.tar.zst 2>/dev/null || echo "Check packages/desktop/dist for generated packages."
