#!/usr/bin/env python3
"""Safely normalize SVG basenames and keep every textual path reference in sync.

The runtime catalogue (src/svg-catalog.js) is authoritative. Russian category
folders are intentionally preserved; only SVG basenames are transliterated.
The default mode is a read-only check. File moves require the explicit --apply.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import tempfile
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SVG_ROOT = ROOT / "svg"
CATALOG = ROOT / "src" / "svg-catalog.js"
CATALOG_RE = re.compile(
    r"(?P<prefix>window\.SB_SVG_CATALOG\s*=\s*)(?P<data>\[.*\])(?P<suffix>\s*;)",
    re.S,
)
TEXT_SUFFIXES = {".js", ".html", ".md", ".json", ".csv", ".yml", ".yaml", ".py", ".sh", ".txt"}
SKIP_DIRS = {".git", "node_modules", ".venv", "__pycache__"}

_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e",
    "ё": "yo", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k",
    "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r",
    "с": "s", "т": "t", "у": "u", "ф": "f", "х": "kh", "ц": "ts",
    "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y", "ь": "",
    "э": "e", "ю": "yu", "я": "ya",
}
_TRANSLIT.update({key.upper(): value.capitalize() for key, value in list(_TRANSLIT.items())})


def normalize_svg_filename(filename: str) -> str:
    """Return a stable ASCII basename without changing the .svg extension."""
    path = Path(filename)
    stem = unicodedata.normalize("NFKC", path.stem).translate(str.maketrans(_TRANSLIT))
    stem = stem.replace("×", "x").replace("Х", "X").replace("х", "x")
    stem = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode("ascii")
    stem = re.sub(r"[\s,]+", "_", stem)
    stem = re.sub(r"[^A-Za-z0-9._+-]", "_", stem)
    stem = re.sub(r"_+", "_", stem).strip("_.- ")
    return (stem or "svg") + ".svg"


def read_catalog(path: Path = CATALOG) -> tuple[str, list[dict], str]:
    text = path.read_text(encoding="utf-8")
    match = CATALOG_RE.search(text)
    if not match:
        raise ValueError(f"Cannot find SB_SVG_CATALOG JSON array in {path}")
    return match.group("prefix"), json.loads(match.group("data")), match.group("suffix")


def build_rename_plan(root: Path = ROOT) -> tuple[dict[str, str], list[str], int]:
    svg_root = root / "svg"
    if not svg_root.is_dir():
        return {}, [f"SVG directory not found: {svg_root}"], 0

    files = sorted(p for p in svg_root.rglob("*.svg") if p.is_file())
    sources = {p.relative_to(root).as_posix() for p in files}
    plan: dict[str, str] = {}
    errors: list[str] = []

    for source in files:
        target = source.with_name(normalize_svg_filename(source.name))
        old_rel = source.relative_to(root).as_posix()
        new_rel = target.relative_to(root).as_posix()
        if old_rel != new_rel:
            plan[old_rel] = new_rel

    destinations: dict[str, str] = {}
    for old_rel, new_rel in plan.items():
        key = new_rel.casefold()
        if key in destinations and destinations[key] != old_rel:
            errors.append(f"Name collision: {destinations[key]} and {old_rel} -> {new_rel}")
        destinations[key] = old_rel
        target = root / new_rel
        if target.exists() and new_rel not in plan:
            errors.append(f"Name collision: target already exists and is not part of this migration: {new_rel}")

    return plan, errors, len(files)


def validate_catalog(root: Path, entries: list[dict], plan: dict[str, str]) -> list[str]:
    errors: list[str] = []
    owners: dict[str, tuple[str, str]] = {}

    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            errors.append(f"Catalog entry {index} is not an object")
            continue
        path = entry.get("path")
        category = entry.get("category")
        manufacturer = entry.get("manufacturer")
        if not isinstance(path, str) or not path.startswith("svg/") or ".." in Path(path).parts:
            errors.append(f"Catalog entry {index} has an unsafe path: {path!r}")
            continue

        target_rel = plan.get(path, path)
        target = root / target_rel
        if not target.is_file() and path not in plan:
            errors.append(f"Catalog entry {index} points to a missing SVG: {path}")
        if not isinstance(category, str) or not category.strip():
            errors.append(f"Catalog entry {index} has no category: {path}")
        elif len(Path(path).parts) != 3 or Path(path).parts[1] != category:
            errors.append(f"Catalog category does not match its folder: {path}")
        if not isinstance(manufacturer, str) or not manufacturer.strip():
            errors.append(f"Catalog entry {index} has no manufacturer: {path}")

        owner = (str(category or ""), str(manufacturer or ""))
        previous = owners.get(target_rel)
        # Multiple models may intentionally share one drawing. Such aliases are
        # valid only when they remain in the same category and manufacturer.
        if previous and previous != owner:
            errors.append(f"Conflicting aliases for {target_rel}: {previous} vs {owner}")
        else:
            owners[target_rel] = owner

    return errors


def _atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as stream:
            stream.write(content)
        os.replace(temp_name, path)
    finally:
        if os.path.exists(temp_name):
            os.unlink(temp_name)


def apply_migration(root: Path, plan: dict[str, str]) -> int:
    svg_root = root / "svg"
    staged: list[tuple[Path, Path]] = []

    # Stage every source before writing any destination; this makes swaps safe.
    for number, (old_rel, new_rel) in enumerate(sorted(plan.items()), start=1):
        source = root / old_rel
        fd, temp_name = tempfile.mkstemp(prefix=f".svg-normalize-{number:04d}-", suffix=".svg", dir=svg_root)
        os.close(fd)
        temp = Path(temp_name)
        os.unlink(temp)
        os.replace(source, temp)
        staged.append((temp, root / new_rel))

    for temp, target in staged:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(temp, target)

    changed_files = 0
    for path in root.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        updated = content
        for old_rel, new_rel in plan.items():
            updated = updated.replace(old_rel, new_rel)
        if updated != content:
            _atomic_write(path, updated)
            changed_files += 1
    return changed_files


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT, help="repository root (defaults to this checkout)")
    parser.add_argument("--apply", action="store_true", help="move SVGs and update references; default is read-only check")
    args = parser.parse_args()
    root = args.root.resolve()

    try:
        _, entries, _ = read_catalog(root / "src" / "svg-catalog.js")
        plan, errors, svg_count = build_rename_plan(root)
        errors.extend(validate_catalog(root, entries, plan))
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"ERROR: {error}")
        return 1

    if errors:
        for error in errors:
            print(f"ERROR: {error}")
        return 1

    if plan and not args.apply:
        print(f"Migration required for {len(plan)} SVG filename(s); no files were changed.")
        for old_rel, new_rel in list(sorted(plan.items()))[:30]:
            print(f"  {old_rel} -> {new_rel}")
        if len(plan) > 30:
            print(f"  ... and {len(plan) - 30} more")
        print("Review the plan, then run: python tools/normalize_svg_names.py --apply")
        return 1

    changed_references = 0
    if args.apply and plan:
        changed_references = apply_migration(root, plan)
        _, entries, _ = read_catalog(root / "src" / "svg-catalog.js")
        remaining, remaining_errors, svg_count = build_rename_plan(root)
        remaining_errors.extend(validate_catalog(root, entries, remaining))
        if remaining or remaining_errors:
            for error in remaining_errors:
                print(f"ERROR: {error}")
            print(f"ERROR: {len(remaining)} SVG filename(s) still need normalization")
            return 1

    print(
        f"SVG integrity OK: {svg_count} files, {len(entries)} catalog entries, "
        f"{len(plan)} planned rename(s), {changed_references} text file(s) updated."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
