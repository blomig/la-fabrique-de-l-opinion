#!/usr/bin/env python3
"""Construit le site statique dans dist/."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(BASE, "site")
BUILD = os.path.join(BASE, "build")
DIST = os.path.join(BASE, "dist")

MOIS = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]


def liste_fr(noms: list[str]) -> str:
    if not noms:
        return ""
    if len(noms) == 1:
        return noms[0]
    return ", ".join(noms[:-1]) + " et " + noms[-1]


def empreinte(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()[:10]


def date_fr(iso: str) -> str:
    if not iso:
        return ""
    year, month, day = iso.split("-")
    return f"{int(day)} {MOIS[int(month) - 1]} {year}"


def main() -> int:
    data_path = os.path.join(BUILD, "donnees.json")
    if not os.path.isfile(data_path):
        print("build/donnees.json est absent. Lancez d'abord scripts/preparer_donnees.py", file=sys.stderr)
        return 1
    with open(data_path, encoding="utf-8") as f:
        data = json.load(f)
    meta = data["meta"]

    if os.path.isdir(DIST):
        shutil.rmtree(DIST)
    shutil.copytree(SITE, DIST)
    os.makedirs(os.path.join(DIST, "data"), exist_ok=True)
    shutil.copy2(data_path, os.path.join(DIST, "data", "donnees.json"))
    with open(os.path.join(DIST, ".nojekyll"), "w", encoding="utf-8") as f:
        f.write("")

    index_path = os.path.join(DIST, "index.html")
    with open(index_path, encoding="utf-8") as f:
        html = f.read()
    replacements = {
        "{{GENERE_LE}}": date_fr(meta["genere_le"]),
        "{{GENERE_LE_ISO}}": meta["genere_le"],
        "{{DERNIER_TERRAIN}}": date_fr(meta["dernier_terrain"]),
        "{{DERNIER_TERRAIN_ISO}}": meta["dernier_terrain"],
        "{{PREMIER_TERRAIN}}": date_fr(meta["premier_terrain"]),
        "{{NB_SONDAGES}}": str(meta["sondages"]),
        "{{NB_INSTITUTS}}": str(meta["instituts"]),
        "{{NB_CANDIDATS}}": str(meta["candidats"]),
        "{{NB_HYPOTHESES}}": str(meta["hypotheses"]),
        "{{NB_DUELS}}": str(meta["duels"]),
        "{{NB_SONDAX}}": str(meta["sondax_sondages"]),
        "{{PERSONNALITES_NON_CANDIDATES}}": liste_fr(meta.get("personnalites_non_candidates") or []),
    }
    for key, value in replacements.items():
        html = html.replace(key, value)
    if "{{" in html:
        print("Des variables du modèle HTML n'ont pas été remplacées", file=sys.stderr)
        return 1
    css_path = os.path.join(DIST, "assets", "style.css")
    js_path = os.path.join(DIST, "assets", "app.js")
    json_path = os.path.join(DIST, "data", "donnees.json")
    json_v = empreinte(json_path)
    with open(js_path, encoding="utf-8") as f:
        js = f.read()
    ancien = 'fetch("data/donnees.json")'
    if ancien not in js:
        print("Le chargement de data/donnees.json est introuvable dans app.js", file=sys.stderr)
        return 1
    js = js.replace(ancien, f'fetch("data/donnees.json?v={json_v}")', 1)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write(js)

    css_v = empreinte(css_path)
    js_v = empreinte(js_path)
    html = html.replace('href="assets/style.css"', f'href="assets/style.css?v={css_v}"')
    html = html.replace('src="assets/app.js"', f'src="assets/app.js?v={js_v}"')
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    print("Site construit dans dist/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
