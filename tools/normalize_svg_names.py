#!/usr/bin/env python3
"""Normalize every SVG filename to characteristics_manufacturer_model.svg."""
from __future__ import annotations

import csv
import os
import re
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SVG_ROOT = ROOT / "svg"
INDEX = SVG_ROOT / "_index.csv"

# Match complete manufacturer names at the end of a current filename.
BRANDS = [
    ("systeme electric", "Systeme_Electric"),
    ("schneider electric", "Schneider_Electric"),
    ("schneider-electric", "Schneider_Electric"),
    ("ekf proxima", "EKF_Proxima"),
    ("te connectivity", "TE_Connectivity"),
    ("mean well", "MeanWell"),
    ("meanwell", "MeanWell"),
    ("no name", "NoName"),
    ("schrack", "Schrack"),
    ("schneider", "Schneider_Electric"),
    ("промрукав", "Promrukav"),
    ("эталон щит", "Эталон_щит"),
    ("овен", "ОВЕН"),
    ("экотех", "Экотех"),
    ("экотеx", "Экотех"),
    ("promrukav", "Promrukav"),
    ("rostokelectro", "Rostokelectro"),
    ("energomera", "Energomera"),
    ("voltmark", "Voltmark"),
    ("wirenboard", "WirenBoard"),
    ("smart elec", "Smart_Elec"),
    ("umnaya elektronika", "Smart_Elec"),
    ("novatek", "Novatek"),
    ("mercury", "Mercury"),
    ("klemsan", "Klemsan"),
    ("domalogica", "Domalogica"),
    ("doma logica", "Domalogica"),
    ("siemens", "Siemens"),
    ("legrand", "Legrand"),
    ("hager", "Hager"),
    ("chint", "Chint"),
    ("geya", "GEYA"),
    ("dekraft", "DEKraft"),
    ("systeme", "Systeme_Electric"),
    ("meandr", "Meandr"),
    ("tekfor", "Tekfor"),
    ("welrok", "Welrok"),
    ("tomzn", "Tomzn"),
    ("mean", "MeanWell"),
    ("tdm", "TDM"),
    ("abb", "ABB"),
    ("iek", "IEK"),
    ("ekf", "EKF"),
    ("dkc", "DKC"),
    ("keaz", "KEAZ"),
    ("owen", "ОВЕН"),
    ("eti", "ETI"),
    ("elvert", "Elvert"),
    ("innel", "Innel"),
    ("resanta", "Ресанта"),
    ("стример", "Стример"),
    ("streamer", "Стример"),
    ("радий", "Радий"),
    ("timvisio", "TimVisio"),
    ("no name", "NoName"),
    ("noname", "NoName"),
]
BRANDS.sort(key=lambda x: len(x[0]), reverse=True)

BRAND_PREFIX = {
    "schneider-electric": "Schneider_Electric",
    "systeme electric": "Systeme_Electric",
    "umnaya-elektronika-smart-elec": "Smart_Elec",
    "no name(разное)": "NoName",
    "noname(разное)": "NoName",
    "gost-21614-elektrika": "GOST",
    "кабельный журнал с условно графическими изображениями": "NoName",
    "ff": "FF",
}
for alias, canonical in BRANDS:
    BRAND_PREFIX.setdefault(alias.replace(" ", "-"), canonical)
    BRAND_PREFIX.setdefault(alias, canonical)

FEATURE_PATTERNS = [
    re.compile(r"(?<![\w])\d+\s*[PР]\s*\+\s*N(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+\s*[PР](?![\w])", re.I),
    re.compile(r"(?<![\w])[BCZK]\s*\d+(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*(?:kA|кА)(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*[-–]\s*\d+(?:[.,]\d+)?\s*(?:A|А)(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*mA(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*A(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*А(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*V(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*В(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+(?:[.,]\d+)?\s*mA(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+\s*мм(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+\s*(?:мод(?:ул(?:ей|я|и)?)?)(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+\s*(?:НО|НЗ)(?![\w])", re.I),
    re.compile(r"(?<![\w])\d+[xх×]\d+(?:[xх×]\d+)?(?:\s*мм)?(?![\w])", re.I),
    re.compile(r"(?<![\w])(?:I|II|III)\s*\+\s*(?:I|II|III)(?![\w])", re.I),
]

def slug(value: str) -> str:
    value = unicodedata.normalize("NFKC", value)
    value = value.replace("ё", "е").replace("Ё", "Е")
    value = value.replace(",", ".").replace("×", "x").replace("х", "x").replace("Х", "x")
    value = value.replace("/", "-").replace("\\", "-")
    value = re.sub(r"[^\w.+-]+", "_", value, flags=re.UNICODE)
    value = re.sub(r"_+", "_", value).strip("_.- ")
    return value or "Без_названия"

def canonical_brand(value: str) -> str:
    raw = value.strip().strip('"').strip("'")
    key = raw.casefold()
    if key in BRAND_PREFIX:
        return BRAND_PREFIX[key]
    key = key.replace("_", " ").replace("-", " ")
    for alias, canonical in BRANDS:
        if key == alias:
            return canonical
    # Do not promote generic source names or standards to manufacturers.
    if key.startswith("gost-21614") or key.startswith("gost 21614"):
        return "GOST"
    if "кабельный журнал" in key:
        return "NoName"
    return slug(raw)

def strip_duplicate_suffix(stem: str, desc: str, catalog: dict[str, str], source: Path) -> str:
    match = re.search(r"_(\d{1,2})$", stem)
    if not match:
        return stem
    base = stem[:match.start()]
    if (source.parent / f"{base}.svg").exists():
        return base
    if desc and catalog.get(base.casefold()) == desc:
        return base
    return stem


def remove_brand_tokens(label: str) -> str:
    result = label
    for alias, _ in BRANDS:
        pattern = re.compile(r"(?<![A-Za-z0-9А-Яа-я])" + re.escape(alias).replace(r"\ ", r"[\s_]+") + r"(?=$|[\s_.,()\-])", re.I)
        result = pattern.sub(" ", result)
    return re.sub(r"[\s_]+", " ", result).strip(" _-.,")

def find_brand_suffix(stem: str):
    normalized = re.sub(r"[_\s]+", " ", stem).strip().casefold()
    for alias, canonical in BRANDS:
        if normalized == alias or normalized.endswith(" " + alias):
            cut = len(alias)
            prefix = normalized[:-cut].rstrip()
            # Return the original prefix by slicing an equivalent normalized suffix.
            words = alias.split()
            raw_words = re.split(r"[\s_]+", stem.strip())
            if len(raw_words) >= len(words):
                return " ".join(raw_words[-len(words):]), " ".join(raw_words[:-len(words)]), canonical
    return None, stem, None

def extract_features_and_model(label: str):
    remaining = label
    features = []
    for pattern in FEATURE_PATTERNS:
        matches = list(pattern.finditer(remaining))
        for match in reversed(matches):
            raw = match.group(0)
            feature = re.sub(r"\s+", "", raw).replace(",", ".")
            feature = feature.replace("А", "A").replace("В", "V").replace("Р", "P")
            features.append(feature)
            remaining = remaining[:match.start()] + " " + remaining[match.end():]
    # Keep the user-visible order of characteristics but remove repeats.
    features = list(dict.fromkeys(features))
    model = re.sub(r"[_\s]+", " ", remaining)
    model = re.sub(r"\s+", " ", model).strip(" _-.,")
    model = re.sub(r"\b(?:new|max)\b", "", model, flags=re.I)
    model = re.sub(r"\s+", " ", model).strip(" _-.,")
    return features, model

def main():
    if not INDEX.exists():
        raise SystemExit("svg/_index.csv not found")

    with INDEX.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        fields = list(reader.fieldnames or [])

    catalog: dict[str, str] = {}
    catalog_path = SVG_ROOT / "!spisok.txt"
    if catalog_path.exists():
        with catalog_path.open("r", encoding="utf-8-sig", newline="") as f:
            for item in csv.reader(f, delimiter=";", quotechar='"'):
                if len(item) >= 2:
                    catalog[item[0].strip().casefold()] = item[1].strip()

    planned = []
    for row in rows:
        current_rel = row["new_path"]
        source = ROOT / current_rel
        if not source.is_file():
            raise SystemExit(f"SVG missing from index: {current_rel}")

        stem = source.stem
        archetype = row["archetype"]
        desc = row.get("catalog_description", "") or ""
        manufacturer = None
        features = []
        model = ""

        # Resolve the 24 previously ambiguous items from their actual SVG titles
        # and equipment documentation rather than leaving them in a review bucket.
        if row.get("manufacturer") and row.get("model") and "characteristics" in row:
            manufacturer = row["manufacturer"]
            # Re-parse the original readable filename when available; this keeps
            # characteristic ranges intact on later runs and removes old brand suffixes.
            old_name = Path(row.get("old_path", "")).stem
            if old_name and "\\udc" not in old_name and "\\ufffd" not in old_name and row.get("classification") != "manual":
                label = strip_duplicate_suffix(old_name, desc, catalog, source)
                _, without_brand, suffix_brand = find_brand_suffix(label)
                if suffix_brand:
                    manufacturer = suffix_brand
                    label = without_brand
                label = remove_brand_tokens(label)
                features, model = extract_features_and_model(label)
            else:
                features = [x for x in row.get("characteristics", "").split(";") if x]
                model = remove_brand_tokens(row["model"])
            if not model and "коробка распределительная" in desc.casefold():
                model = "Коробка"
            if not model and "серии домовой" in desc.casefold():
                model = "Домовой"
            if not model:
                d = desc.casefold()
                if "серии mbn, mcn" in d:
                    model = "MBN_MCN"
                elif "изи9" in d or "easy9" in d:
                    model = "Easy9_v2" if "v.2" in d else "Easy9"
                elif "d6-63" in d:
                    model = "D6-63"
                elif "optidin d63" in d:
                    model = "OptiDin_D63"
            if not model:
                model = "Без_модели"
        elif re.fullmatch(r"(?:4|6|8|10|12|14|16|18|20|22|24)_[12]", stem):
            modules, variant = stem.split("_")
            n = int(modules)
            word = "модуля" if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else "модулей"
            if n % 10 == 1 and n % 100 != 11:
                word = "модуль"
            archetype = "Аксессуары_щитов"
            desc = "TimVisio_Дин-рейка (Scale), размерная шкала для DIN-рейки"
            manufacturer = "TimVisio"
            features = ["DIN-рейка", f"{modules}{word}"]
            model = f"Вариант-{variant}"
        elif stem.casefold() == "c метками 18 мм":
            archetype = "Аксессуары_щитов"
            desc = "TimVisio_Дин-рейка (Scale), шкала с метками 18 мм"
            manufacturer = "TimVisio"
            features = ["DIN-рейка", "18мм"]
            model = "С_метками"
        elif stem.casefold() in {"ук-вк_02", "ук-вк-02"}:
            archetype = "Коммутационные_устройства"
            desc = "Радий_Устройство коммутационное УК-ВК/02, 2 канала, 12 В, 10 А"
            manufacturer = "Радий"
            features = ["2канала", "12V", "10A"]
            model = "УК-ВК-02"
        elif not (row.get("manufacturer") and row.get("model") and "characteristics" in row):
            # Recover the most reliable label from the catalogue, if available.
            label = stem
            clean_stem = strip_duplicate_suffix(stem, desc, catalog, source)
            if clean_stem != stem:
                label = clean_stem

            # A manufacturer suffix in the actual SVG filename takes precedence
            # over a catalogue namespace, which can be a library/source prefix.
            _, without_brand, suffix_brand = find_brand_suffix(label)
            if suffix_brand:
                manufacturer = suffix_brand
                label = without_brand

            if not manufacturer and desc:
                prefix = desc.split("_", 1)[0].strip()
                manufacturer = canonical_brand(prefix) if prefix else None

            if not manufacturer:
                manufacturer = "NoName"

            label = remove_brand_tokens(label)
            features, model = extract_features_and_model(label)
            if not model and "коробка распределительная" in desc.casefold():
                model = "Коробка"
            if not model:
                d = desc.casefold()
                if "серии mbn, mcn" in d:
                    model = "MBN_MCN"
                elif "изи9" in d or "easy9" in d:
                    model = "Easy9_v2" if "v.2" in d else "Easy9"
                elif "d6-63" in d:
                    model = "D6-63"
                elif "optidin d63" in d:
                    model = "OptiDin_D63"
            if not model:
                model = "Без_модели"

        # Correct two catalog false positives discovered during manual review.
        if "коробка распределительная" in desc.casefold():
            archetype = "Распределительные_блоки"
            if not model or model == "Без_модели":
                model = "Коробка"
        if "держатель наклеек" in desc.casefold() or stem.casefold().startswith(("крепеж", "планка")):
            archetype = "Аксессуары_щитов"
        features = [slug(x) for x in features if x]
        model = slug(model)
        manufacturer = slug(manufacturer)
        # Characteristics first, then manufacturer, then the model identifier.
        parts = features + [manufacturer, model]
        filename = "_".join(p for p in parts if p)
        filename = filename[:190].rstrip("_.- ") + ".svg"

        row["archetype"] = archetype
        row["catalog_description"] = desc
        row["manufacturer"] = manufacturer
        row["characteristics"] = ";".join(features)
        row["model"] = model
        row["filename"] = filename
        row["classification"] = "manual" if stem in {"УК-ВК_02", "c метками 18 мм"} or re.fullmatch(r"(?:4|6|8|10|12|14|16|18|20|22|24)_[12]", stem) else row.get("classification", "")
        target_rel = (Path("svg") / archetype / filename).as_posix()
        planned.append((source, target_rel, row))

    # Resolve duplicate names deterministically without losing any SVG.
    used = set()
    for _, target_rel, row in planned:
        key = target_rel.casefold()
        if key in used:
            path = Path(target_rel)
            n = 2
            while True:
                candidate = path.with_name(f"{path.stem}__{n:02d}{path.suffix}").as_posix()
                if candidate.casefold() not in used:
                    target_rel = candidate
                    break
                n += 1
            row["filename"] = Path(target_rel).name
            row["model"] = f'{row["model"]}__{n:02d}'
        used.add(target_rel.casefold())
        row["new_path"] = target_rel

    # Stage all sources first, so cross-folder moves and name swaps cannot collide.
    staging = []
    for n, (source, target_rel, row) in enumerate(planned, start=1):
        temp = SVG_ROOT / f".normalize_tmp_{n:04d}.svg"
        os.replace(source, temp)
        staging.append((temp, ROOT / row["new_path"], row))

    for temp, target, row in staging:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(temp, target)

    extra_fields = ["manufacturer", "characteristics", "model"]
    for field in extra_fields:
        if field not in fields:
            fields.append(field)

    rows.sort(key=lambda r: (r["archetype"], r["filename"].casefold()))
    with INDEX.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    by_category = Counter(row["archetype"] for row in rows)
    by_brand = Counter(row["manufacturer"] for row in rows)
    unknown = sum(row["manufacturer"] == "NoName" for row in rows)
    print(f"Normalized {len(rows)} SVG filenames.")
    print(f"Unknown manufacturer labels: {unknown}")
    print("Categories:")
    for category, count in sorted(by_category.items()):
        print(f"  {category}: {count}")
    print("Most common manufacturers:")
    for brand, count in by_brand.most_common(20):
        print(f"  {brand}: {count}")
    print("Sample normalized paths:")
    for row in rows[:30]:
        print(f'  {row["new_path"]}')

if __name__ == "__main__":
    main()
