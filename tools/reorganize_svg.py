#!/usr/bin/env python3
"""Recover Visio-exported SVG filenames and organize the library by equipment archetype."""
from __future__ import annotations
import csv
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SVG_ROOT = ROOT / "svg"
INDEX = SVG_ROOT / "_index.csv"
RECOVERY_RE = re.compile(r"экспорт\s+SVG\s+(.+?)\s+Page-1\s*-->", re.I | re.S)

# Order matters: specific equipment types must win over generic words.
RULES = [
    ("Дифавтоматы", [r"авдт", r"дифавтомат", r"автомат дифференциальн", r"\bд(ифф|иф)[ -]?авт", r"\brcbo\b", r"ад\d"]),
    ("УЗО", [r"узо", r"вдт", r"вд[13]-63", r"дифференциальн.*выключател", r"дифференциального тока", r"rccb"]),
    ("УЗИП", [r"узип", r"риф-э", r"стример", r"opv", r"импульсных напряжен", r"spd", r"ограничител.*перенапряж", r"грозозащит"]),
    ("Устройства_защиты", [r"уздп", r"узм", r"tovpd", r"рн tomzn", r"дугов.*пробо", r"защит.*дугов", r"ограничител.*мощност"]),
    ("Автоматы", [r"автомат", r"ав ", r"^ав", r"abb basic m", r"mcb", r"mccb", r"acb", r"nxzm"]),
    ("Выключатели_нагрузки", [r"выключател.*нагруз", r"масляный выключател", r"мастер-выключател", r"ms-63", r"пакетный выключател", r"разъединител", r"рубильник", r"^вн ", r"sd20[0-9]", r"shd20[0-9]", r"switch.?disconnector"]),
    ("Контакторы", [r"контактор", r"конт\.", r"contactor"]),
    ("Реле", [r"реле", r"relay", r"e290", r"fs6", r"таймер", r"рмм", r"ср-721"]),
    ("Счетчики", [r"сч[её]тчик", r"\bmeter\b"]),
    ("Трансформаторы_тока", [r"трансформатор", r"current transformer", r"\bтт\b"]),
    ("Измерительные_приборы", [r"амперметр", r"вольтметр", r"мультиметр", r"измерител", r"индикатор"]),
    ("Блоки_питания", [r"блок.*питан", r"power.?supply", r"\bpsu\b"]),
    ("Контроллеры", [r"контроллер", r"plc", r"alpha.*hub", r"умная электроника", r"блок управления", r"wb-bushub"]),
    ("Модули_автоматики", [r"модул", r"преобразовател", r"logo", r"am2", r"modbus", r"wb-m", r"io[- ]?\d", r"расширен.*ввод", r"расширен.*вывод"]),
    ("Датчики", [r"датчик", r"\bsensor\b"]),
    ("Клеммы", [r"клемм", r"перемычк", r"terminal", r"nk_s", r"pek_s", r"m4_6", r"ma2.5"]),
    ("Шины", [r"шин", r"busbar", r"изолятор.*шин"]),
    ("Распределительные_блоки", [r"распределител", r"блок.*распредел", r"\bpdb\b"]),
    ("Кабельная_инфраструктура", [r"кабел", r"провод", r"жгут", r"наконечник", r"витая пара", r"pen", r"земля вдоль", r"перфокороб", r"короб", r"лоток", r"шлейф", r"кабельн.*канал", r"коннектор.*rj"]),
    ("Корпуса_щитов", [r"шкаф", r"щит", r"корпус", r"панел", r"пульт", r"ящик", r"дверц", r"пластрон", r"основание.*mistral", r"рама.*дин", r"optibox"]),
    ("Аксессуары_щитов", [r"din.?рейк", r"din.?rail", r"динрейк", r"с метками", r"держател", r"креп[её]ж", r"заглуш", r"наклад", r"замок", r"ручк", r"маркиров", r"крышк", r"ввод", r"наклейк", r"болт", r"ограничител.*лев"]),
    ("Сигнальные_устройства", [r"ламп", r"светодиод", r"сигнализатор", r"зуммер", r"buzzer", r"led strip"]),
    ("Регуляторы", [r"светорегулятор", r"диммер", r"dimmer", r"терморегулятор", r"термостат"]),
    ("Коммутационные_устройства", [r"переключател", r"кнопк", r"пост кнопочн", r"пускател.*ручн", r"пускател", r"розетк", r"блокировк", r"вки-\d", r"svn \d", r"sw2c", r"sft \d"]),
    ("Условные_обозначения", [r"условн.*обознач", r"символ", r"пиктограмм", r"графическ.*обознач", r"gost-21614", r"semiolog", r"резистор", r"линейка", r"елка"]),
]

def is_bad_name(name: str):
    return "\\ufffd" in name or any(0xDC80 <= ord(ch) <= 0xDCFF for ch in name)

def safe_text(value: str):
    return value.encode("utf-8", "backslashreplace").decode("utf-8")

def read_catalog():
    path = SVG_ROOT / "!spisok.txt"
    result = {}
    if not path.exists():
        return result
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        for row in csv.reader(f, delimiter=";", quotechar='"'):
            if not row:
                continue
            label = row[0].strip()
            desc = row[1].strip() if len(row) > 1 else ""
            result.setdefault(label.casefold(), desc)
    return result

def embedded_name(path: Path):
    try:
        with path.open("r", encoding="utf-8-sig", errors="replace") as f:
            head = f.read(12000)
    except OSError:
        return None
    match = RECOVERY_RE.search(head)
    if not match:
        return None
    name = match.group(1).strip().strip('"').strip("'")
    name = Path(name.replace("\\\\", "/")).name
    if not name.lower().endswith(".svg"):
        name += ".svg"
    return name if name and name not in {".svg", "..svg"} else None

def classify(label, desc, filename):
    haystack = " ".join((label, desc, filename)).casefold().replace("ё", "е")
    for category, patterns in RULES:
        if any(re.search(p, haystack, re.I) for p in patterns):
            return category, "keyword"
    return "На_проверку", "no confident archetype keyword"

def unique_path(directory: Path, filename: str):
    candidate = directory / filename
    if not candidate.exists():
        return candidate
    stem, suffix = candidate.stem, candidate.suffix
    n = 1
    while True:
        candidate = directory / f"{stem}__{n}{suffix}"
        if not candidate.exists():
            return candidate
        n += 1

def main():
    if not SVG_ROOT.is_dir():
        raise SystemExit("svg directory not found")
    catalog = read_catalog()
    files = sorted(p for p in SVG_ROOT.glob("*.svg") if p.is_file())
    if not files and INDEX.exists():
        print("No root-level SVG files; preserving the existing organized index.")
        return
    rows = []
    staged = []

    # First recover names in place. This phase avoids overwriting collisions.
    for src in files:
        old_rel = safe_text(src.relative_to(ROOT).as_posix())
        original_name = src.name
        recovered = embedded_name(src) if is_bad_name(src.name) else None
        target_name = recovered or original_name
        if target_name != original_name:
            tmp = src.with_name(src.name + ".recover-tmp")
            os.replace(src, tmp)
            staged.append((tmp, src.with_name(target_name), old_rel, target_name, True))
        else:
            staged.append((src, src, old_rel, target_name, False))

    # Resolve duplicate recovered names without touching source content.
    occupied = {p.name.casefold() for p in files if not is_bad_name(p.name)}
    resolved = []
    for src, target, old_rel, target_name, was_recovered in staged:
        if was_recovered:
            if target_name.casefold() in occupied:
                stem, ext = Path(target_name).stem, Path(target_name).suffix
                i = 1
                while f"{stem}__recovered_{i}{ext}".casefold() in occupied:
                    i += 1
                target_name = f"{stem}__recovered_{i}{ext}"
                target = SVG_ROOT / target_name
            occupied.add(target_name.casefold())
            os.replace(src, target)
            src = target
        resolved.append((src, old_rel, target_name, was_recovered))

    for src, old_rel, filename, was_recovered in resolved:
        label = Path(filename).stem
        desc = catalog.get(label.casefold(), "")
        if not desc:
            base_label = re.sub(r"_\d+$", "", label)
            desc = catalog.get(base_label.casefold(), "")
        # Catalog names can differ from the SVG export title; match by normalized prefix too.
        if not desc:
            norm = re.sub(r"[_\s]+", " ", label).casefold()
            candidates = [(k, v) for k, v in catalog.items()
                          if re.sub(r"[_\s]+", " ", k).casefold() == norm]
            if candidates:
                desc = candidates[0][1]
        category, reason = classify(label, desc, filename)
        dest_dir = SVG_ROOT / category
        dest_dir.mkdir(exist_ok=True)
        dest = unique_path(dest_dir, filename)
        shutil.move(str(src), str(dest))
        rows.append({
            "old_path": old_rel,
            "new_path": dest.relative_to(ROOT).as_posix(),
            "filename": safe_text(filename),
            "catalog_description": desc,
            "archetype": category,
            "classification": reason,
            "name_recovered_from_svg": "yes" if was_recovered else "no",
        })

    rows.sort(key=lambda r: (r["archetype"], r["filename"].casefold()))
    with INDEX.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()) if rows else
                                ["old_path", "new_path", "filename", "catalog_description",
                                 "archetype", "classification", "name_recovered_from_svg"])
        writer.writeheader()
        writer.writerows(rows)

    counts = {}
    for row in rows:
        counts[row["archetype"]] = counts.get(row["archetype"], 0) + 1
    print(f"Processed {len(rows)} SVG files; recovered names: {sum(r['name_recovered_from_svg']=='yes' for r in rows)}")
    for category, count in sorted(counts.items()):
        print(f"{category}: {count}")
    print(f"Index: {INDEX.relative_to(ROOT)}")

if __name__ == "__main__":
    main()
