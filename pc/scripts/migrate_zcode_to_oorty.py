#!/usr/bin/env python3
"""
migrate_zcode_to_oorty.py
=========================
Comprehensive, safe migration script that renames every reference, package name,
file, and directory from `zcode` to `oorty` across PC and Mobile codebases.

Usage:
    python3 migrate_zcode_to_oorty.py --dry-run     # preview changes
    python3 migrate_zcode_to_oorty.py --execute      # apply changes

The script performs two phases:
  Phase 1 — Content replacement inside text files (token-by-token in strict precedence).
  Phase 2 — Bottom-up file and directory renaming (children before parents).

Backward Compatibility:
  - Deep link URLs containing `zcode://` are NOT blindly renamed. Instead, lines
    containing `zcode://` are left untouched unless the surrounding code clearly
    shows it should be renamed (e.g. the main protocol registration adds `oorty://`
    alongside the legacy `zcode://`). The script uses a PROTECT list for these.
  - Data paths like `.zcode/` (user data dirs) are similarly protected.
"""

import argparse
import os
import re
import sys
from pathlib import Path

# ─── Configuration ──────────────────────────────────────────────────────────

# Directories to skip entirely
SKIP_DIRS = {
    ".git",
    "node_modules",
    "dist",
    "dist-types",
    "out",
    "build",
    ".gradle",
    "cache",
    ".turbo",
    ".next",
    ".superpowers",
}

# Binary extensions to skip
BINARY_EXTS = {
    ".png", ".jpg", ".jpeg", ".webp", ".ico", ".bin", ".so", ".jar",
    ".asar", ".ttf", ".woff", ".woff2", ".zip", ".tar", ".gz", ".bz2",
    ".xz", ".7z", ".exe", ".dll", ".dylib", ".pdf", ".svg", ".mp3",
    ".mp4", ".wav", ".ogg", ".flac", ".avi", ".mov", ".lock",
}

# Text extensions we DO process
TEXT_EXTS = {
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml",
    ".yml", ".md", ".kt", ".kts", ".xml", ".gradle", ".sh", ".env",
    ".toml", ".css", ".html", ".properties", ".cfg", ".ini", ".txt",
    ".gitignore", ".editorconfig",
}

# Token replacements in strict precedence order (most specific first).
# Each tuple: (old, new)
TOKEN_REPLACEMENTS = [
    ("@zcode/",  "@oorty/"),
    ("ZCODE_",   "OORTY_"),
    ("ZCode",    "Oorty"),
    ("zCode",    "oorty"),
    ("zcode-",   "oorty-"),
    ("zcode",    "oorty"),
]

# ─── Protected patterns (backward compatibility) ────────────────────────────
# Lines matching any of these regexes will NOT have content replacement applied.
# This preserves deep link backward compatibility and user data paths.
PROTECT_LINE_PATTERNS = [
    # Deep link URLs — keep zcode:// for backward compat
    re.compile(r'zcode://'),
    # User data directories — keep .zcode/ paths for backward compat
    re.compile(r'\.zcode[/"]'),
    # Module tags like "bootstrap.zcode_protocol" — these are runtime log identifiers
    re.compile(r'module:\s*["\'].*zcode'),
    # zcodeCaptureId — runtime tag key
    re.compile(r'zcodeCaptureId'),
    # com.zcode/ — namespace in metadata
    re.compile(r'com\.zcode/'),
]


def should_skip_dir(dirname: str) -> bool:
    return dirname in SKIP_DIRS


def is_text_file(filepath: Path) -> bool:
    """Check if a file should be processed based on extension."""
    ext = filepath.suffix.lower()
    name = filepath.name.lower()

    if ext in BINARY_EXTS:
        return False

    # Match .env, .env.local, .env.production etc.
    if name.startswith(".env"):
        return True

    # Match known text extensions
    if ext in TEXT_EXTS:
        return True

    # Files without extension that are known text (like Makefile, Dockerfile, etc.)
    if name in {".gitignore", ".editorconfig", ".npmrc", ".nvmrc", "makefile", "dockerfile"}:
        return True

    # Extensionless files in specific directories — skip them (likely binaries)
    if not ext:
        return False

    return False


def line_is_protected(line: str) -> bool:
    """Return True if this line should NOT have content replacement."""
    for pattern in PROTECT_LINE_PATTERNS:
        if pattern.search(line):
            return True
    return False


def replace_tokens_in_line(line: str) -> str:
    """Apply token replacements in strict precedence order."""
    if line_is_protected(line):
        return line

    result = line
    for old, new in TOKEN_REPLACEMENTS:
        result = result.replace(old, new)
    return result


def collect_text_files(root: Path) -> list[Path]:
    """Walk the tree and collect all text files to process."""
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        # Prune skipped directories in-place
        dirnames[:] = [d for d in dirnames if not should_skip_dir(d)]

        for fname in filenames:
            fpath = Path(dirpath) / fname
            if is_text_file(fpath):
                files.append(fpath)
    return files


def collect_renameable_paths(root: Path) -> list[Path]:
    """
    Walk the tree bottom-up and collect files/dirs whose names contain 'zcode' or 'ZCode'.
    Bottom-up ensures children are renamed before parents.
    """
    paths = []
    for dirpath, dirnames, filenames in os.walk(root, topdown=False):
        dp = Path(dirpath)

        # Prune skipped dirs
        if any(part in SKIP_DIRS for part in dp.parts):
            continue

        # Files first (they're in the deepest dirs)
        for fname in filenames:
            lower = fname.lower()
            if "zcode" in lower:
                paths.append(dp / fname)

        # Then the directory itself
        dirname = dp.name
        lower = dirname.lower()
        if "zcode" in lower:
            paths.append(dp)

    return paths


def compute_new_name(name: str) -> str:
    """Apply token replacement to a file/directory name."""
    result = name
    for old, new in TOKEN_REPLACEMENTS:
        result = result.replace(old, new)
    return result


# ─── Phase 1: Content Replacement ───────────────────────────────────────────

def phase1_content_replacement(root: Path, execute: bool) -> dict:
    """Replace zcode tokens inside text files."""
    stats = {"files_scanned": 0, "files_modified": 0, "lines_changed": 0, "errors": []}

    text_files = collect_text_files(root)
    stats["files_scanned"] = len(text_files)

    for fpath in text_files:
        try:
            with open(fpath, "r", encoding="utf-8", errors="replace") as f:
                original_lines = f.readlines()
        except (OSError, UnicodeDecodeError) as e:
            stats["errors"].append(f"Read error {fpath}: {e}")
            continue

        new_lines = []
        changed = False
        for line in original_lines:
            new_line = replace_tokens_in_line(line)
            if new_line != line:
                changed = True
                stats["lines_changed"] += 1
            new_lines.append(new_line)

        if changed:
            stats["files_modified"] += 1
            if execute:
                try:
                    with open(fpath, "w", encoding="utf-8") as f:
                        f.writelines(new_lines)
                except OSError as e:
                    stats["errors"].append(f"Write error {fpath}: {e}")

    return stats


# ─── Phase 2: File/Directory Renaming ────────────────────────────────────────

def phase2_rename(root: Path, execute: bool) -> dict:
    """Rename files and directories containing 'zcode' in their names (bottom-up)."""
    stats = {"renames": [], "errors": []}

    renameable = collect_renameable_paths(root)

    for old_path in renameable:
        old_name = old_path.name
        new_name = compute_new_name(old_name)

        if old_name == new_name:
            continue

        new_path = old_path.parent / new_name
        stats["renames"].append((str(old_path), str(new_path)))

        if execute:
            try:
                if new_path.exists():
                    stats["errors"].append(f"Target already exists: {new_path}")
                    continue
                old_path.rename(new_path)
            except OSError as e:
                stats["errors"].append(f"Rename error {old_path} -> {new_path}: {e}")

    return stats


# ─── Main ────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(
        description="Migrate zcode references to oorty across the Oorty monorepo."
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dry-run", action="store_true", help="Preview changes without writing")
    group.add_argument("--execute", action="store_true", help="Apply changes")
    parser.add_argument(
        "--root",
        type=str,
        default=None,
        help="Root directory to process (defaults to repo root, two levels up from this script)"
    )
    args = parser.parse_args()

    if args.root:
        root = Path(args.root).resolve()
    else:
        # Script is at pc/scripts/migrate_zcode_to_oorty.py
        # Repo root is two levels up: pc/ -> repo root
        root = Path(__file__).resolve().parent.parent.parent

    if not root.exists():
        print(f"Error: root directory does not exist: {root}", file=sys.stderr)
        sys.exit(1)

    mode = "EXECUTE" if args.execute else "DRY-RUN"
    print(f"{'='*60}")
    print(f"  zcode → oorty migration — mode: {mode}")
    print(f"  root: {root}")
    print(f"{'='*60}")

    # Phase 1: Content replacement (only inside pc/ since mobile has no zcode refs)
    pc_root = root / "pc"
    print(f"\n▸ Phase 1: Content replacement in {pc_root}")
    p1_stats = phase1_content_replacement(pc_root, execute=args.execute)
    print(f"  Files scanned:  {p1_stats['files_scanned']}")
    print(f"  Files modified: {p1_stats['files_modified']}")
    print(f"  Lines changed:  {p1_stats['lines_changed']}")
    if p1_stats["errors"]:
        print(f"  Errors: {len(p1_stats['errors'])}")
        for err in p1_stats["errors"][:10]:
            print(f"    ⚠ {err}")

    # Phase 2: File/directory renaming (bottom-up)
    print(f"\n▸ Phase 2: File/directory renaming in {pc_root}")
    p2_stats = phase2_rename(pc_root, execute=args.execute)
    print(f"  Renames planned: {len(p2_stats['renames'])}")
    if args.dry_run and p2_stats["renames"]:
        print("  Preview (first 30):")
        for old, new in p2_stats["renames"][:30]:
            # Show relative paths for readability
            old_rel = os.path.relpath(old, root)
            new_rel = os.path.relpath(new, root)
            print(f"    {old_rel}  →  {new_rel}")
        if len(p2_stats["renames"]) > 30:
            print(f"    ... and {len(p2_stats['renames']) - 30} more")
    if p2_stats["errors"]:
        print(f"  Errors: {len(p2_stats['errors'])}")
        for err in p2_stats["errors"][:10]:
            print(f"    ⚠ {err}")

    # Summary
    total_errors = len(p1_stats["errors"]) + len(p2_stats["errors"])
    print(f"\n{'='*60}")
    if args.dry_run:
        print(f"  DRY-RUN complete. {p1_stats['files_modified']} files would be modified,")
        print(f"  {len(p2_stats['renames'])} paths would be renamed.")
        print(f"  Errors: {total_errors}")
        print(f"  Re-run with --execute to apply.")
    else:
        print(f"  EXECUTE complete. {p1_stats['files_modified']} files modified,")
        print(f"  {len(p2_stats['renames'])} paths renamed.")
        print(f"  Errors: {total_errors}")
    print(f"{'='*60}")

    sys.exit(1 if total_errors > 0 else 0)


if __name__ == "__main__":
    main()
