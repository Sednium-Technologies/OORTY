#!/usr/bin/env python3
"""
bump_version_3_14.py

Standardizes version to 3.14 across the PC monorepo and Mobile app:
- Walks all package.json files in pc/ (excluding node_modules, dist, out, build, .turbo, .git).
- If "version" field exists, updates it to "3.14".
- In mobile/app/build.gradle.kts:
  - Updates versionCode = 314
  - Updates versionName = "3.14"
- In mobile/metadata.json:
  - Updates "version": "3.14" if present.
"""

import os
import sys
import json
import re

EXCLUDE_DIRS = {
    "node_modules",
    "dist",
    "out",
    "build",
    ".turbo",
    ".git",
    ".e2e-cache",
    ".e2e-artifacts",
}

def should_exclude_dir(dirname: str) -> bool:
    if dirname in EXCLUDE_DIRS:
        return True
    if dirname.startswith(".e2e-home"):
        return True
    return False

def update_package_json(file_path: str, new_version: str = "3.14") -> tuple[bool, str | None]:
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()
    except Exception as e:
        print(f"[ERROR] Could not read {file_path}: {e}")
        return False, None

    try:
        data = json.loads(content)
    except Exception as e:
        print(f"[ERROR] Invalid JSON in {file_path}: {e}")
        return False, None

    if "version" not in data:
        return False, None

    old_version = data["version"]
    if old_version == new_version:
        return False, old_version

    # Regex replacement to preserve whitespace and formatting
    new_content, count = re.subn(
        r'(^\s*"version"\s*:\s*)"[^"]*"',
        rf'\g<1>"{new_version}"',
        content,
        count=1,
        flags=re.MULTILINE
    )

    if count == 0:
        # Fallback without multiline line start anchor
        new_content, count = re.subn(
            r'("version"\s*:\s*)"[^"]*"',
            rf'\g<1>"{new_version}"',
            content,
            count=1
        )

    # Validate resulting json
    try:
        verified_data = json.loads(new_content)
        if verified_data.get("version") != new_version:
            raise ValueError(f"Version was not updated properly in {file_path}")
    except Exception as e:
        print(f"[ERROR] Verification failed for {file_path}: {e}")
        return False, None

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(new_content)

    return True, old_version

def update_build_gradle(gradle_path: str, new_version_name: str = "3.14", new_version_code: int = 314) -> bool:
    if not os.path.isfile(gradle_path):
        print(f"[WARN] Gradle file not found: {gradle_path}")
        return False

    with open(gradle_path, "r", encoding="utf-8") as f:
        content = f.read()

    new_content = re.sub(r'versionCode\s*=\s*\d+', f'versionCode = {new_version_code}', content)
    new_content = re.sub(r'versionName\s*=\s*"[^"]*"', f'versionName = "{new_version_name}"', new_content)

    if new_content != content:
        with open(gradle_path, "w", encoding="utf-8") as f:
            f.write(new_content)
        print(f"[UPDATED] {gradle_path} -> versionCode = {new_version_code}, versionName = \"{new_version_name}\"")
        return True
    else:
        print(f"[SKIPPED] {gradle_path} already at versionCode = {new_version_code}, versionName = \"{new_version_name}\"")
        return False

def update_mobile_metadata(meta_path: str, new_version: str = "3.14") -> bool:
    if not os.path.isfile(meta_path):
        return False

    with open(meta_path, "r", encoding="utf-8") as f:
        content = f.read()

    try:
        data = json.loads(content)
    except Exception:
        return False

    if "version" in data:
        new_content = re.sub(r'(^\s*"version"\s*:\s*)"[^"]*"', rf'\g<1>"{new_version}"', content, count=1, flags=re.MULTILINE)
        if new_content != content:
            with open(meta_path, "w", encoding="utf-8") as f:
                f.write(new_content)
            print(f"[UPDATED] {meta_path} -> version = \"{new_version}\"")
            return True
    return False

def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    pc_dir = os.path.dirname(script_dir)
    repo_root = os.path.dirname(pc_dir)

    target_version = "3.14"
    target_version_code = 314

    print(f"Standardizing Oorty application version to {target_version}...")
    print(f"Scanning PC monorepo directory: {pc_dir}")

    updated_count = 0
    checked_count = 0

    for root, dirs, files in os.walk(pc_dir):
        # Prune excluded directories
        dirs[:] = [d for d in dirs if not should_exclude_dir(d)]

        for filename in files:
            if filename == "package.json":
                package_path = os.path.join(root, filename)
                checked_count += 1
                updated, old_ver = update_package_json(package_path, target_version)
                if updated:
                    rel_path = os.path.relpath(package_path, repo_root)
                    print(f"[UPDATED] {rel_path}: {old_ver} -> {target_version}")
                    updated_count += 1

    print(f"\nPC package.json scan completed: checked {checked_count} packages, updated {updated_count}.")

    # Mobile Gradle build script
    gradle_path = os.path.join(repo_root, "mobile", "app", "build.gradle.kts")
    update_build_gradle(gradle_path, target_version, target_version_code)

    # Mobile metadata.json (if present)
    meta_path = os.path.join(repo_root, "mobile", "metadata.json")
    update_mobile_metadata(meta_path, target_version)

    print("\nVersion standardization to 3.14 complete.")

if __name__ == "__main__":
    main()
