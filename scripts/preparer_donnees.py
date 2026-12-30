#!/usr/bin/env python3
"""Prépare les données du site « La fabrique de l'opinion ».

Entrées :
  - raw/sondages-presidentielle-2027.csv
  - raw/jlesavais-sondages-presidentielle-2027.csv
  - raw/wiki_candidatures.txt
  - candidats_reference.csv
  - corrections.yml
  - criteres.yml

Sortie :
  - build/donnees.json
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import os
import sys
from collections import Counter, OrderedDict, defaultdict

import yaml

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(BASE, "raw")
BUILD = os.path.join(BASE, "build")

SONDAX_COLS = {
    "sondage_id", "institut", "terrain_debut", "terrain_fin", "echantillon",
    "tour", "configuration", "configuration_principale", "candidat_id",
    "candidat", "parti", "score", "source", "url_source",
}


class DataError(Exception):
    pass


def read_csv(path: str) -> list[dict]:
    if not os.path.isfile(path):
        raise DataError(f"Fichier manquant : {path}")
    with open(path, encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        raise DataError(f"Fichier vide : {path}")
    return rows


def read_yaml(path: str) -> dict:
    if not os.path.isfile(path):
        raise DataError(f"Fichier manquant : {path}")
    with open(path, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    if not isinstance(data, dict):
        raise DataError(f"YAML invalide : {path}")
    return data


def parse_score(value: str) -> float:
    try:
        score = float(str(value).replace(",", "."))
    except ValueError as exc:
        raise DataError(f"Score illisible : {value!r}") from exc
    if score < 0 or score > 100:
        raise DataError(f"Score hors bornes : {score}")
    return score


def parse_date(value: str, field: str) -> str:
    try:
        dt.date.fromisoformat(value)
    except ValueError as exc:
        raise DataError(f"Date invalide dans {field} : {value!r}") from exc
    return value


def match_rule(row: dict, rules: list[dict] | None) -> bool:
    if not rules:
        return False
    for rule in rules:
        if str(row["tour"]) != str(rule.get("tour", row["tour"])):
            continue
        configs = [str(c) for c in rule.get("configurations", [])]
        if str(row["configuration"]) in configs:
            return True
    return False


def apply_splits(rows: list[dict], splits: list[dict]) -> list[dict]:
    by_id = {s["sondage_id"]: s for s in splits}
    out = []
    used = set()
    for row in rows:
        row = dict(row)
        row["notice"] = ""
        split = by_id.get(row["sondage_id"])
        if split:
            assigned = False
            for part in split.get("parties", []):
                seulement = part.get("seulement")
                sauf = part.get("sauf")
                if seulement and match_rule(row, seulement):
                    row["sondage_id"] = part["id"]
                    row["notice"] = str(part.get("notice") or "")
                    assigned = True
                    break
                if sauf and not match_rule(row, sauf):
                    row["sondage_id"] = part["id"]
                    row["notice"] = str(part.get("notice") or "")
                    assigned = True
                    break
            if not assigned:
                raise DataError(
                    f"La séparation de {split['sondage_id']} ne couvre pas "
                    f"tour {row['tour']} configuration {row['configuration']}"
                )
            used.add(split["sondage_id"])
        out.append(row)
    missing = set(by_id) - used
    if missing:
        raise DataError(
            "Sondages à séparer introuvables dans le CSV Sondax : "
            + ", ".join(sorted(missing))
        )
    return out


def declared_on(ref: dict, day: str) -> bool:
    if ref.get("statut_wikipedia") not in ("déclaré", "candidature retirée"):
        return False
    start = ref.get("date_declaration") or ""
    if not start or start > day:
        return False
    end = ref.get("date_retrait") or ""
    if end and end <= day:
        return False
    return True


def criterion_for(criteres: list[dict], institut: str, sondage_id: str) -> dict:
    specific = None
    general = None
    for item in criteres:
        if item.get("institut") != institut:
            continue
        if item.get("sondage_id") == sondage_id:
            specific = item
        elif not item.get("sondage_id"):
            general = item
    chosen = specific or general
    if not chosen:
        return {"critere": "non communiqué", "source": "", "date": ""}
    return {
        "critere": chosen.get("critere") or "non communiqué",
        "source": chosen.get("source") or "",
        "date": chosen.get("date") or "",
    }


def wiki_declared_names(path: str) -> list[str]:
    if not os.path.isfile(path):
        raise DataError(f"Fichier manquant : {path}")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if "== Candidats déclarés ==" not in text:
        raise DataError("La page Wikipédia n'a plus la section des candidats déclarés")
    return []


def prepare() -> dict:
    sondax_path = os.path.join(RAW, "sondages-presidentielle-2027.csv")
    notices_path = os.path.join(RAW, "jlesavais-sondages-presidentielle-2027.csv")
    wiki_path = os.path.join(RAW, "wiki_candidatures.txt")
    ref_path = os.path.join(BASE, "candidats_reference.csv")

    sx = read_csv(sondax_path)
    missing_cols = SONDAX_COLS - set(sx[0])
    if missing_cols:
        raise DataError("Colonnes Sondax manquantes : " + ", ".join(sorted(missing_cols)))

    notices_rows = read_csv(notices_path)
    wiki_declared_names(wiki_path)
    ref = read_csv(ref_path)
    corrections = read_yaml(os.path.join(BASE, "corrections.yml"))
    criteres_file = read_yaml(os.path.join(BASE, "criteres.yml"))
    criteres = criteres_file.get("criteres") or []
    if not isinstance(criteres, list):
        raise DataError("criteres.yml : la clé criteres doit être une liste")

    refby = {}
    for row in ref:
        cid = row.get("candidat_id")
        if not cid:
            raise DataError("candidats_reference.csv : candidat_id vide")
        if cid in refby:
            raise DataError(f"candidats_reference.csv : identifiant en double ({cid})")
        refby[cid] = row

    instituts_map = corrections.get("instituts") or {}
    rows = apply_splits(sx, corrections.get("separations") or [])

    notices = OrderedDict()
    for row in notices_rows:
        notices.setdefault(row["notice"], row)

    def notices_for(institut: str, fin: str) -> list[dict]:
        found = []
        for item in notices.values():
            other = item["institut"]
            if item["terrain_fin"] == fin and (
                other == institut or other.startswith(institut) or institut.startswith(other)
            ):
                found.append(item)
        return found

    polls = OrderedDict()
    for row in rows:
        polls.setdefault(row["sondage_id"], row)

    sondages = []
    for sid, row in polls.items():
        inst = instituts_map.get(row["institut"], row["institut"])
        url = (row.get("url_source") or "").replace(
            "http://www.commission-des-sondages",
            "https://www.commission-des-sondages",
        )
        notice = row.get("notice") or ""
        commanditaire = ""
        url_institut = url if url and "commission-des-sondages" not in url else ""
        if notice and notice in notices:
            url = notices[notice]["url_notice"]
            commanditaire = notices[notice].get("commanditaire") or ""
        else:
            matched = notices_for(inst, row["terrain_fin"])
            if len(matched) == 1:
                notice = matched[0]["notice"]
                commanditaire = matched[0].get("commanditaire") or ""
                if not url or "commission-des-sondages" not in url:
                    url_institut = url_institut or url
                    url = matched[0]["url_notice"]
        if not notice:
            import re
            found = re.search(r"/(\d{5})-", url or "")
            if found:
                notice = found.group(1)
        sondages.append({
            "id": sid,
            "institut": inst,
            "commanditaire": commanditaire,
            "debut": parse_date(row["terrain_debut"], "terrain_debut"),
            "fin": parse_date(row["terrain_fin"], "terrain_fin"),
            "echantillon": int(row["echantillon"]) if row.get("echantillon") else None,
            "notice": notice,
            "url": url,
            "url_institut": url_institut,
            "source": row.get("source") or "",
        })
    sondages.sort(key=lambda s: (s["fin"], s["institut"], s["id"]))
    sinfo = {s["id"]: s for s in sondages}

    cfgs = OrderedDict()
    names = {}
    parties = {}
    for row in rows:
        key = (row["sondage_id"], row["tour"], row["configuration"])
        cfg = cfgs.setdefault(key, {
            "sondage_id": row["sondage_id"],
            "tour": row["tour"],
            "configuration": row["configuration"],
            "principale": row.get("configuration_principale") == "1",
            "candidats": [],
            "scores": {},
        })
        cid = row["candidat_id"]
        if cid in cfg["scores"]:
            raise DataError(f"Candidat en double dans {key}: {cid}")
        cfg["candidats"].append(cid)
        cfg["scores"][cid] = parse_score(row["score"])
        names[cid] = row["candidat"]
        if row.get("parti"):
            parties[cid] = row["parti"]

    for sondage in sondages:
        t1 = [c for k, c in cfgs.items() if k[0] == sondage["id"] and k[1] == "1"]
        if not t1:
            raise DataError(f"Sondage sans hypothèse de premier tour : {sondage['id']}")
        if not any(c["principale"] for c in t1):
            max(t1, key=lambda c: len(c["candidats"]))["principale"] = True
        sondage["hypotheses"] = []
        for cfg in t1:
            sondage["hypotheses"].append({
                "n": int(cfg["configuration"]),
                "principale": bool(cfg["principale"]),
                "scores": [[cid, cfg["scores"][cid]] for cid in cfg["candidats"]],
            })
        sondage["hypothese_principale"] = next(
            h["n"] for h in sondage["hypotheses"] if h["principale"]
        )
        crit = criterion_for(criteres, sondage["institut"], sondage["id"])
        sondage["critere"] = crit["critere"]
        sondage["critere_source"] = crit["source"]
        sondage["critere_date"] = crit["date"]

    second = []
    for key, cfg in cfgs.items():
        if key[1] != "2" or len(cfg["candidats"]) != 2:
            continue
        a, b = cfg["candidats"]
        second.append({
            "sondage_id": key[0],
            "a": a,
            "sa": cfg["scores"][a],
            "b": b,
            "sb": cfg["scores"][b],
        })
    by_poll_duels = defaultdict(list)
    for duel in second:
        by_poll_duels[duel["sondage_id"]].append([duel["a"], duel["sa"], duel["b"], duel["sb"]])
    for sondage in sondages:
        sondage["duels"] = by_poll_duels.get(sondage["id"], [])

    tested = Counter()
    for key, cfg in cfgs.items():
        if key[1] == "1":
            for cid in cfg["candidats"]:
                tested[cid] += 1

    declared_ids = [
        r["candidat_id"] for r in ref
        if r["statut_wikipedia"] in ("déclaré", "candidature retirée")
    ]
    universe = list(dict.fromkeys(declared_ids + sorted(tested, key=lambda c: -tested[c])))
    missing = [c for c in tested if c not in refby]
    if missing:
        raise DataError(
            "Candidats présents dans Sondax mais absents de candidats_reference.csv : "
            + ", ".join(missing)
            + ". Ajoutez-les dans ce fichier, puis relancez la préparation."
        )

    # Seuls les candidats déclarés ou retirés sont affichés.
    # Les statuts « pressenti » et « non listé comme déclaré » restent dans le CSV
    # et dans les scores publiés, mais sortent des listes du site.
    statuts_affiches = {"déclaré", "candidature retirée"}
    candidats = []
    masques = []
    for cid in universe:
        row = refby[cid]
        fiche = {
            "id": cid,
            "nom": row.get("candidat") or names.get(cid) or cid,
            "parti": row.get("parti") or parties.get(cid) or "",
            "statut": row.get("statut_wikipedia") or "",
            "declaration": row.get("date_declaration") or "",
            "precision": row.get("precision_date") or "",
            "retrait": row.get("date_retrait") or "",
            "note": row.get("source_note") or "",
            "teste": tested.get(cid, 0),
        }
        if fiche["statut"] in statuts_affiches:
            candidats.append(fiche)
        elif tested.get(cid, 0):
            masques.append(fiche["nom"])
    masques.sort(key=lambda n: n.casefold())

    matrice = []
    for sondage in sondages:
        t1 = sondage["hypotheses"]
        day = sondage["fin"]
        for cand in candidats:
            n = sum(1 for h in t1 if any(cid == cand["id"] for cid, _ in h["scores"]))
            statut = "toutes" if n == len(t1) else ("certaines" if n else "jamais")
            decl = declared_on(refby[cand["id"]], day)
            matrice.append({
                "sondage_id": sondage["id"],
                "candidat_id": cand["id"],
                "statut": statut,
                "n": n,
                "h": len(t1),
                "declare": decl,
            })

    instituts = []
    by_inst = defaultdict(list)
    for sondage in sondages:
        by_inst[sondage["institut"]].append(sondage)
    for inst, group in sorted(by_inst.items()):
        hyps = [h for s in group for h in s["hypotheses"]]
        ids = {s["id"] for s in group}
        ecartes = Counter()
        declares = Counter()
        for cell in matrice:
            if cell["sondage_id"] in ids and cell["declare"]:
                declares[cell["candidat_id"]] += 1
                if cell["statut"] == "jamais":
                    ecartes[cell["candidat_id"]] += 1
        instituts.append({
            "nom": inst,
            "sondages": len(group),
            "hypotheses": len(hyps),
            "candidats_par_hypothese": round(
                sum(len(h["scores"]) for h in hyps) / len(hyps), 1
            ) if hyps else 0,
            "ecartes": [
                {"id": cid, "jamais": ecartes[cid], "declares": declares[cid]}
                for cid in sorted(ecartes, key=lambda c: (-ecartes[c], c))
            ],
            "premier": min(s["fin"] for s in group),
            "dernier": max(s["fin"] for s in group),
            "critere": criterion_for(criteres, inst, "")["critere"],
        })

    fins = [s["fin"] for s in sondages]
    payload = {
        "meta": {
            "genere_le": dt.date.today().isoformat(),
            "dernier_terrain": max(fins) if fins else "",
            "premier_terrain": min(fins) if fins else "",
            "sondages": len(sondages),
            "instituts": len(instituts),
            "candidats": len(candidats),
            "personnalites_non_candidates": masques,
            "hypotheses": sum(len(s["hypotheses"]) for s in sondages),
            "duels": len(second),
            "sondax_sondages": len({r["sondage_id"] for r in sx if r["tour"] == "1"}),
            "licence": "CC BY-SA 4.0",
            "sources": {
                "sondax": "https://sondax.fr/donnees.html",
                "wikipedia_candidatures": (
                    "https://fr.wikipedia.org/wiki/"
                    "Candidatures_%C3%A0_l%27%C3%A9lection_pr%C3%A9sidentielle_fran%C3%A7aise_de_2027"
                ),
                "notices": (
                    "https://www.data.gouv.fr/datasets/"
                    "sondages-de-la-presidentielle-2027-intentions-de-vote-au-premier-tour-et-duels-de-second-tour"
                ),
            },
        },
        "candidats": candidats,
        "sondages": sondages,
        "instituts": instituts,
        "matrice": matrice,
        "criteres": criteres,
    }

    if payload["meta"]["sondages"] < 20:
        raise DataError("Trop peu de sondages après préparation")
    if payload["meta"]["hypotheses"] < 20:
        raise DataError("Trop peu d'hypothèses après préparation")

    os.makedirs(BUILD, exist_ok=True)
    out = os.path.join(BUILD, "donnees.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(
        "sondages", payload["meta"]["sondages"],
        "instituts", payload["meta"]["instituts"],
        "candidats", payload["meta"]["candidats"],
        "hypothèses", payload["meta"]["hypotheses"],
        "duels", payload["meta"]["duels"],
    )
    return payload


def main() -> int:
    try:
        prepare()
    except DataError as exc:
        print(f"Échec de la préparation : {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
