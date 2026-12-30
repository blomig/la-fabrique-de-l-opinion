#!/usr/bin/env python3
"""Contrôles du pipeline sur un jeu de sources locales."""
from __future__ import annotations

import json
import os
import subprocess
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run(args: list[str]) -> None:
    print("+", " ".join(args))
    subprocess.check_call(args, cwd=BASE)


def main() -> int:
    sources = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BASE, "raw")
    run([sys.executable, "scripts/telecharger.py", "--depuis", sources])
    run([sys.executable, "scripts/preparer_donnees.py"])
    run([sys.executable, "scripts/construire.py"])

    with open(os.path.join(BASE, "build", "donnees.json"), encoding="utf-8") as f:
        data = json.load(f)
    meta = data["meta"]
    ids = {s["id"] for s in data["sondages"]}
    errors = []
    if meta["sondax_sondages"] != 69:
        errors.append(f"Sondax devrait compter 69 sondages, obtenu {meta['sondax_sondages']}")
    if meta["sondages"] != 71:
        errors.append(f"Après séparation, 71 sondages attendus, obtenu {meta['sondages']}")
    if meta["instituts"] != 9:
        errors.append(f"9 instituts attendus, obtenu {meta['instituts']}")
    if meta["candidats"] != 33:
        errors.append(f"33 candidats affichés attendus, obtenu {meta['candidats']}")
    ids_affiches = {c["id"] for c in data["candidats"]}
    for cid in ("bardella", "hollande", "knafo", "faure", "lagarde", "royal", "le-maire", "darmanin", "lecornu", "guedj", "maurel"):
        if cid in ids_affiches:
            errors.append(f"Personnalité non candidate encore affichée : {cid}")
    for cid in ("bouamrane", "cazeneuve", "ruffin", "tondelier"):
        if cid not in ids_affiches:
            errors.append(f"Candidature retirée absente : {cid}")
    if not any(cid == "knafo" for s in data["sondages"] for h in s["hypotheses"] for cid, _ in h["scores"]):
        errors.append("Les scores publiés de Sarah Knafo ont été retirés des hypothèses")
    if meta["hypotheses"] != 306:
        errors.append(f"306 hypothèses attendues, obtenu {meta['hypotheses']}")
    if meta["duels"] != 138:
        errors.append(f"138 duels attendus, obtenu {meta['duels']}")
    for sid in (
        "opinionway-cnews-2026-11-26",
        "opinionway-rcf-2026-11-26",
        "opinionway-presitrack-2026-10-14",
        "opinionway-cnews-2026-10-14",
    ):
        if sid not in ids:
            errors.append(f"Sondage séparé manquant : {sid}")
    if "opinionway-2026-11-26" in ids or "opinionway-2026-10-14" in ids:
        errors.append("Les sondages OpinionWay fusionnés sont encore présents")
    if any(s["critere"] != "non communiqué" for s in data["sondages"]):
        errors.append("Sans critère saisi, tous les sondages doivent afficher « non communiqué »")
    index = open(os.path.join(BASE, "dist", "index.html"), encoding="utf-8").read()
    if "La fabrique de l'opinion" not in index:
        errors.append("Le titre du site est absent de dist/index.html")
    if not os.path.isfile(os.path.join(BASE, "dist", "data", "donnees.json")):
        errors.append("dist/data/donnees.json est absent")
    if 'assets/style.css?v=' not in index or 'assets/app.js?v=' not in index:
        errors.append("Les empreintes de cache manquent dans dist/index.html")
    js = open(os.path.join(BASE, "dist", "assets", "app.js"), encoding="utf-8").read()
    if 'data/donnees.json?v=' not in js:
        errors.append("L'empreinte de cache manque pour dist/data/donnees.json")
    if errors:
        print("Échecs :")
        for err in errors:
            print(" -", err)
        return 1
    print("Contrôles réussis.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
