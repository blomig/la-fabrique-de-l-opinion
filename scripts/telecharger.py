#!/usr/bin/env python3
"""Télécharge les sources du site, ou copie un jeu local déjà extrait.

Sources :
  - CSV Sondax (CC BY-SA 4.0)
  - wikicode de la page Wikipédia des candidatures
  - CSV des notices, publié sur data.gouv.fr (J'le savais)

En cas d'échec réseau ou de format inattendu, le script s'arrête avec un code
non nul. Rien n'est écrit dans raw/ tant que les trois fichiers n'ont pas été
validés.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
import tempfile
import urllib.error
import urllib.request

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(BASE, "raw")

UA = (
    "LaFabriqueDeLOpinion/1.0 "
    "(https://github.com/blomig/la-fabrique-de-l-opinion; "
    "mise à jour tous les 3 jours d'un site statique)"
)

SONDAX_CSV = "https://sondax.fr/donnees/sondages-presidentielle-2027.csv"
WIKI_RAW = (
    "https://fr.wikipedia.org/w/index.php"
    "?title=Candidatures_%C3%A0_l%27%C3%A9lection_pr%C3%A9sidentielle_fran%C3%A7aise_de_2027"
    "&action=raw"
)
DATAGOUV_API = (
    "https://www.data.gouv.fr/api/1/datasets/"
    "sondages-de-la-presidentielle-2027-intentions-de-vote-au-premier-tour-et-duels-de-second-tour/"
)
NOTICES_FALLBACK = "https://jlesavais.fr/donnees/sondages-presidentielle-2027.csv"

SONDAX_COLS = {
    "sondage_id", "institut", "terrain_debut", "terrain_fin", "echantillon",
    "tour", "configuration", "configuration_principale", "candidat_id",
    "candidat", "parti", "score", "source", "url_source",
}
NOTICES_COLS = {
    "notice", "institut", "commanditaire", "terrain_debut", "terrain_fin",
    "url_notice",
}


class SourceError(Exception):
    pass


def fetch(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if getattr(resp, "status", 200) != 200:
                raise SourceError(f"{url} a répondu {resp.status}")
            data = resp.read()
    except urllib.error.URLError as exc:
        raise SourceError(f"Impossible de télécharger {url} : {exc}") from exc
    if not data:
        raise SourceError(f"{url} est vide")
    return data


def csv_header(data: bytes) -> list[str]:
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    try:
        return next(reader)
    except StopIteration as exc:
        raise SourceError("CSV sans en-tête") from exc


def validate_sondax(data: bytes) -> None:
    header = set(csv_header(data))
    missing = SONDAX_COLS - header
    if missing:
        raise SourceError(
            "Le CSV Sondax n'a plus les colonnes attendues : " + ", ".join(sorted(missing))
        )
    rows = list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))
    if len(rows) < 500:
        raise SourceError(f"Le CSV Sondax est trop court ({len(rows)} lignes)")
    polls = {r["sondage_id"] for r in rows if r.get("tour") == "1"}
    if len(polls) < 20:
        raise SourceError(f"Trop peu de sondages de premier tour ({len(polls)})")


def validate_wiki(data: bytes) -> None:
    text = data.decode("utf-8")
    if "== Candidats déclarés ==" not in text:
        raise SourceError(
            "La page Wikipédia des candidatures n'a plus la section « Candidats déclarés »"
        )
    if len(text) < 5000:
        raise SourceError("La page Wikipédia des candidatures est trop courte")


def validate_notices(data: bytes) -> None:
    header = set(csv_header(data))
    missing = NOTICES_COLS - header
    if missing:
        raise SourceError(
            "Le CSV des notices n'a plus les colonnes attendues : " + ", ".join(sorted(missing))
        )
    rows = list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))
    if len(rows) < 50:
        raise SourceError(f"Le CSV des notices est trop court ({len(rows)} lignes)")


def notices_url() -> str:
    try:
        payload = json.loads(fetch(DATAGOUV_API).decode("utf-8"))
    except (SourceError, json.JSONDecodeError) as exc:
        raise SourceError(f"Catalogue data.gouv.fr illisible : {exc}") from exc
    resources = payload.get("resources") or []
    for res in resources:
        url = res.get("url") or ""
        fmt = (res.get("format") or "").lower()
        title = (res.get("title") or "").lower()
        if fmt == "csv" or url.endswith(".csv") or "csv" in title:
            if url:
                return url
    if resources:
        raise SourceError("Le jeu data.gouv.fr n'expose plus de fichier CSV")
    return NOTICES_FALLBACK


def write_atomic(directory: str, name: str, data: bytes) -> None:
    path = os.path.join(directory, name)
    with open(path, "wb") as f:
        f.write(data)


def copy_local(src_dir: str) -> None:
    mapping = {
        "sondages-presidentielle-2027.csv": validate_sondax,
        "wiki_candidatures.txt": validate_wiki,
        "jlesavais-sondages-presidentielle-2027.csv": validate_notices,
    }
    loaded = {}
    for name, check in mapping.items():
        path = os.path.join(src_dir, name)
        if not os.path.isfile(path):
            raise SourceError(f"Fichier local manquant : {path}")
        with open(path, "rb") as f:
            data = f.read()
        check(data)
        loaded[name] = data
    os.makedirs(RAW, exist_ok=True)
    for name, data in loaded.items():
        write_atomic(RAW, name, data)


def download() -> None:
    sondax = fetch(SONDAX_CSV)
    validate_sondax(sondax)
    wiki = fetch(WIKI_RAW)
    validate_wiki(wiki)
    notices = fetch(notices_url())
    validate_notices(notices)

    os.makedirs(RAW, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BASE) as tmp:
        write_atomic(tmp, "sondages-presidentielle-2027.csv", sondax)
        write_atomic(tmp, "wiki_candidatures.txt", wiki)
        write_atomic(tmp, "jlesavais-sondages-presidentielle-2027.csv", notices)
        for name in (
            "sondages-presidentielle-2027.csv",
            "wiki_candidatures.txt",
            "jlesavais-sondages-presidentielle-2027.csv",
        ):
            os.replace(os.path.join(tmp, name), os.path.join(RAW, name))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--depuis",
        help="Dossier local contenant les trois sources, au lieu de les télécharger",
    )
    args = parser.parse_args()
    try:
        if args.depuis:
            copy_local(args.depuis)
            print("Sources locales copiées et validées dans raw/")
        else:
            download()
            print("Sources téléchargées et validées dans raw/")
    except SourceError as exc:
        print(f"Échec du téléchargement : {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
