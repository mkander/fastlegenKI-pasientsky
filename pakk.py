#!/usr/bin/env python3
"""Lager en zip som kan lastes opp i Chrome Web Store.

Bruk:  python3 pakk.py

- Tar med bare filene utvidelsen trenger (manifest, skript, sider, CSS, ikoner).
- Fjerner «key» fra manifestet: butikken avviser den ved første opplasting og
  gir utvidelsen sin egen ID. (Feltet blir stående i repoet, så utviklerversjonen
  beholder sin faste ID.)
- Stopper hvis noe butikken krever, mangler eller er for langt.

Resultat: dist/fastlegeki-pasientsky-<versjon>.zip
"""

import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"

# Filer som skal med (alt annet – README, store/, testfiler, ikonets SVG-kilde – utelates)
INCLUDE = ["manifest.json", "*.js", "*.html", "*.css", "*.json", "icons/*.png"]
EXCLUDE = {"pakk.py"}


def fail(msg):
    sys.exit(f"Stopper: {msg}")


def referenced_files(m):
    """Filer manifestet og bakgrunnsskriptet viser til – alle må finnes i pakken."""
    files = set(m.get("icons", {}).values())
    files |= set(m.get("action", {}).get("default_icon", {}).values())
    for key in ("default_popup",):
        if m.get("action", {}).get(key):
            files.add(m["action"][key])
    if m.get("options_page"):
        files.add(m["options_page"])
    files.add(m["background"]["service_worker"])
    for cs in m.get("content_scripts", []):
        files |= set(cs.get("js", [])) | set(cs.get("css", []))
    # Innholdsskript som registreres dynamisk (hotstrings)
    bg = (ROOT / m["background"]["service_worker"]).read_text(encoding="utf-8")
    files |= set(re.findall(r'"([\w-]+\.(?:js|css))"', bg))
    return files


def main():
    m = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = m["version"]

    # Krav i Chrome Web Store
    if len(m["name"]) > 75:
        fail(f"navnet er {len(m['name'])} tegn (maks 75)")
    if len(m.get("description", "")) > 132:
        fail(f"beskrivelsen er {len(m['description'])} tegn (maks 132)")
    if "128" not in m.get("icons", {}):
        fail("mangler ikon på 128×128 i manifestet")
    if not re.fullmatch(r"\d+(\.\d+){0,3}", version):
        fail(f"ugyldig versjonsnummer: {version}")

    files = []
    for pattern in INCLUDE:
        files += [p for p in sorted(ROOT.glob(pattern)) if p.is_file() and p.name not in EXCLUDE]
    names = {p.relative_to(ROOT).as_posix() for p in files}
    missing = sorted(f for f in referenced_files(m) if f not in names)
    if missing:
        fail("disse filene mangler: " + ", ".join(missing))

    store_manifest = {k: v for k, v in m.items() if k != "key"}

    DIST.mkdir(exist_ok=True)
    out = DIST / f"fastlegeki-pasientsky-{version}.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(store_manifest, ensure_ascii=False, indent=2) + "\n")
        for p in files:
            rel = p.relative_to(ROOT).as_posix()
            if rel != "manifest.json":
                z.write(p, rel)

    print(f"Laget {out.relative_to(ROOT)} ({out.stat().st_size // 1024} kB, {len(files)} filer, versjon {version}).")
    print("Husk: versjonsnummeret må være høyere enn forrige opplasting i butikken.")


if __name__ == "__main__":
    main()
