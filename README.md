# La fabrique de l'opinion

Site statique : [https://blomig.github.io/la-fabrique-de-l-opinion/](https://blomig.github.io/la-fabrique-de-l-opinion/)

Qui les instituts testent, qui ils écartent, et ce que disent les sondages de la présidentielle 2027.

Le site est en français, sans tracker ni cookie. Il est reconstruit tous les 3 jours à partir des sources publiques, puis publié sur GitHub Pages.

## Contenu

- courbes d'intentions de vote par candidat, un point par sondage, forme selon l'institut ;
- moyenne récente des hypothèses principales ;
- redistribution des voix entre deux hypothèses d'un même sondage ;
- duels de second tour ;
- matrice sondage × candidat : testé dans toutes les hypothèses, dans certaines, ou jamais ;
- vue par institut ;
- colonne « critère annoncé », « non communiqué » par défaut ;
- note de méthode, sources et licence.

## Construire le site en local

Prérequis : Python 3.12 et PyYAML.

```bash
pip install pyyaml
python scripts/telecharger.py
python scripts/preparer_donnees.py
python scripts/construire.py
python -m http.server --directory dist 8080
```

Le build ajoute une empreinte de cache aux adresses de `assets/style.css`, `assets/app.js` et `data/donnees.json`. Elle est calculée à partir du contenu du fichier, donc elle change dès que le style, le script ou les données changent, y compris lors de la mise à jour tous les 3 jours.

Pour rejouer la préparation sur un jeu de sources déjà téléchargé :

```bash
python scripts/telecharger.py --depuis /chemin/vers/raw
python scripts/tester.py /chemin/vers/raw
```

Le dossier `raw/` attend :

- `sondages-presidentielle-2027.csv`
- `wiki_candidatures.txt`
- `jlesavais-sondages-presidentielle-2027.csv`

## Fichiers éditables à la main

### `candidats_reference.csv`

Liste de référence des candidats, avec le statut Wikipédia, la date de déclaration, la précision de cette date et la date de retrait.

Colonnes :

- `candidat_id` : identifiant stable, le même que dans le CSV Sondax
- `candidat` : prénom et nom
- `parti` : sigle ou nom court
- `statut_wikipedia` : `déclaré`, `candidature retirée`, `pressenti`, ou `non listé comme déclaré`
- `date_declaration` : `AAAA-MM-JJ`, ou vide
- `precision_date` : `jour`, `mois` ou `imprécise`
- `date_retrait` : `AAAA-MM-JJ`, ou vide
- `source_note` : phrase courte affichée dans le tableau des candidats

Pour ajouter un candidat nouvellement déclaré, ajoutez une ligne. Pour corriger une date, modifiez la ligne existante. Si Sondax teste un identifiant absent de ce fichier, la préparation s'arrête et indique le nom à ajouter.

Le site n'affiche comme candidats que les lignes dont `statut_wikipedia` vaut `déclaré` ou `candidature retirée`. Les lignes `pressenti` ou `non listé comme déclaré` restent dans le fichier, pour documenter une personnalité testée, mais elles n'apparaissent dans aucune liste du site : sélecteurs, légende, courbes, moyenne, matrice, instituts, vue avec ou sans, liste de référence. Les candidatures retirées restent affichées, avec leur date de retrait. Les hypothèses, le nombre de sondages et les scores publiés ne sont pas modifiés.

Si une nouvelle personnalité est testée sans être déclarée, ajoutez-la avec le statut `non listé comme déclaré` ou `pressenti`. La mise à jour tous les 3 jours l'écartera alors des listes, sans la retirer des données de sondage.

La page Wikipédia est retéléchargée tous les 3 jours pour vérifier qu'elle est toujours lisible. Elle n'écrase pas ce fichier : les dates restent sous contrôle manuel.

### `criteres.yml`

Critères annoncés par les instituts. Tant qu'aucune entrée ne correspond, le site affiche « non communiqué ».

```yaml
criteres:
  - institut: Ifop
    critere: "Texte court du critère"
    source: "https://exemple.fr/source"
    date: "2027-01-15"
    # sondage_id: ifop-2026-12-16   # facultatif, pour un seul sondage
```

### `corrections.yml`

Corrections manuelles, dont la séparation des sondages OpinionWay fusionnés par Sondax.

Sondax compte un sondage là où deux notices existent le même jour :

- 14 octobre 2026 : Présitrack Les Echos / Radio Classique (notice 10318) et CNews (notice 10319)
- 26 novembre 2026 : CNews (notice 10400) et RCF-La Vie (notice 10406)

Si Sondax cesse de fusionner ces sondages, ou en fusionne d'autres, mettez à jour `corrections.yml`. La préparation échoue si un `sondage_id` à séparer n'existe plus, afin de ne pas publier un découpage devenu faux.

Le même fichier traduit les noms d'instituts (`Harris` → `Toluna Harris Interactive`, `Ipsos` → `Ipsos BVA`).

## Mise à jour tous les 3 jours

Le workflow `.github/workflows/pages.yml` :

- tourne tous les 3 jours vers 6 h UTC, et peut être lancé à la main (`workflow_dispatch`) ;
- retélécharge le CSV Sondax, la page Wikipédia des candidatures et le CSV des notices ;
- régénère les données et le site ;
- publie sur GitHub Pages avec `actions/deploy-pages`.

Il se lance aussi à chaque push sur `main`. Les pull requests construisent le site sans le publier.

Si une source est indisponible ou si son format change, le workflow s'arrête avant la publication. Le site déjà en ligne reste alors inchangé. Les données régénérées ne sont pas recommitées dans le dépôt.

## Réglage manuel de GitHub Pages

Dans le dépôt : **Settings → Pages → Build and deployment → Source : GitHub Actions**.

Sans ce réglage, le workflow de déploiement échoue, même si la construction réussit.

## Sources et licence

- Résultats : [Sondax](https://sondax.fr/donnees.html), « Sondax, d'après Wikipédia », [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr)
- Candidatures : [Wikipédia](https://fr.wikipedia.org/wiki/Candidatures_%C3%A0_l%27%C3%A9lection_pr%C3%A9sidentielle_fran%C3%A7aise_de_2027), CC BY-SA 4.0
- Notices : Commission des sondages, via le jeu publié sur data.gouv.fr

Les données dérivées de ce site sont diffusées sous la même licence, avec attribution à Sondax, d'après Wikipédia, et à Wikipédia.

La police Inter est auto-hébergée sous licence SIL Open Font License.
