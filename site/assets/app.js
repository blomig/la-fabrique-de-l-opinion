(() => {
  const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const MOIS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const FORMES = ["cercle", "carré", "triangle", "losange", "triangle inversé", "croix", "plus", "pentagone", "carré tourné"];
  const COULEURS = ["#3d4f66", "#5c6b4a", "#6b5344", "#4a5c6b", "#6b4a55", "#4a5560", "#5a4f6b", "#4f5e58", "#6b5e45"];
  // Palette qualitative inspirée d'Okabe-Ito, légèrement désaturée et assez sombre
  // pour rester lisible sur le fond clair. Elle ne reprend pas les couleurs de parti.
  const COULEURS_CANDIDATS = [
    "#1f5f8b", "#a35412", "#1b7358", "#7d4f7a", "#6b4a38",
    "#8a6a12", "#b84328", "#176270", "#8d4e68", "#4f6b32",
  ];
  const TIRETS_CANDIDATS = ["", "6 3", "2 2.5", "8 3 2 3"];

  const state = {
    periode: "tout",
    institut: "tous",
    colonnes: "testes",
    candidat: "principaux",
    focus: "",
    legendesPretes: false,
    retire: "",
    paire: "",
    duel: "",
  };

  let DATA = null;
  let CAND = {};
  let INST = [];

  const $ = (id) => document.getElementById(id);
  const nom = (id) => (CAND[id] ? CAND[id].nom : id);
  const court = (id) => {
    const parts = nom(id).split(" ");
    if (parts.length >= 2 && /^(Le|La|de|du)$/i.test(parts[parts.length - 2])) {
      return parts.slice(-2).join(" ");
    }
    return parts[parts.length - 1];
  };
  const fr = (v, dec = 1) => v.toFixed(dec).replace(".", ",").replace(/,0$/, "");
  const pct = (v) => fr(v) + " %";
  const dateCourte = (iso) => {
    const [, m, d] = iso.split("-");
    return String(Number(d)) + " " + MOIS[Number(m) - 1];
  };
  const dateLongue = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-");
    return String(Number(d)) + " " + MOIS_LONG[Number(m) - 1] + " " + y;
  };
  const dateDecl = (c) => {
    if (!c.declaration) return "—";
    if (c.precision === "mois") return MOIS_LONG[Number(c.declaration.slice(5, 7)) - 1] + " " + c.declaration.slice(0, 4);
    if (c.precision === "imprécise") return "début " + c.declaration.slice(0, 4);
    return dateLongue(c.declaration);
  };
  const statutLabel = (s) =>
    s === "déclaré" ? "déclaré" : s === "candidature retirée" ? "candidature retirée" : s === "pressenti" ? "pressenti" : "testé, non déclaré";

  function declareLe(c, jour) {
    if (c.statut !== "déclaré" && c.statut !== "candidature retirée") return false;
    if (!c.declaration || c.declaration > jour) return false;
    if (c.retrait && c.retrait <= jour) return false;
    return true;
  }

  function jourNum(iso) {
    return Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse("2026-01-01T00:00:00Z")) / 86400000);
  }

  function pollsFiltres() {
    const dernier = DATA.meta.dernier_terrain;
    const recentMin = addDays(dernier, -30);
    return DATA.sondages.filter((p) => {
      if (state.institut !== "tous" && p.institut !== state.institut) return false;
      if (state.periode === "juillet") return p.fin >= "2026-07-01";
      if (state.periode === "novembre") return p.fin >= "2026-11-01";
      if (state.periode === "recent") return p.fin >= recentMin;
      return true;
    });
  }

  function addDays(iso, n) {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function statutDe(p, cid) {
    const k = p.hypotheses.filter((h) => h.scores.some(([id]) => id === cid)).length;
    return { st: k === 0 ? "jamais" : k === p.hypotheses.length ? "toutes" : "certaines", k, n: p.hypotheses.length };
  }

  function scoreDe(p, cid) {
    const principale = p.hypotheses.find((h) => h.principale) || p.hypotheses[0];
    const inP = principale.scores.find(([id]) => id === cid);
    if (inP) return { v: inP[1], principale: true, hyp: principale.n };
    let best = null;
    for (const h of p.hypotheses) {
      if (h.scores.some(([id]) => id === cid) && (!best || h.scores.length > best.scores.length)) best = h;
    }
    if (!best) return null;
    return { v: best.scores.find(([id]) => id === cid)[1], principale: false, hyp: best.n };
  }

  function testes() {
    return DATA.candidats
      .filter((c) => DATA.sondages.some((p) => statutDe(p, c.id).k > 0))
      .sort((a, b) => {
        const ta = DATA.sondages.filter((p) => statutDe(p, a.id).k > 0).length;
        const tb = DATA.sondages.filter((p) => statutDe(p, b.id).k > 0).length;
        return tb - ta || a.nom.localeCompare(b.nom, "fr");
      });
  }

  function svgEl(name, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    return el;
  }

  function marqueur(instIndex, x, y, r, fill, stroke, hollow) {
    const g = svgEl("g");
    const color = stroke;
    const f = hollow ? "#ffffff" : fill;
    const k = instIndex % 9;
    if (k === 0) g.append(svgEl("circle", { cx: x, cy: y, r, fill: f, stroke: color, "stroke-width": 1.4 }));
    else if (k === 1) g.append(svgEl("rect", { x: x - r, y: y - r, width: 2 * r, height: 2 * r, fill: f, stroke: color, "stroke-width": 1.4 }));
    else if (k === 2) g.append(svgEl("polygon", { points: `${x},${y - r - 0.6} ${x + r + 0.6},${y + r} ${x - r - 0.6},${y + r}`, fill: f, stroke: color, "stroke-width": 1.4 }));
    else if (k === 3) g.append(svgEl("polygon", { points: `${x},${y - r - 0.8} ${x + r + 0.8},${y} ${x},${y + r + 0.8} ${x - r - 0.8},${y}`, fill: f, stroke: color, "stroke-width": 1.4 }));
    else if (k === 4) g.append(svgEl("polygon", { points: `${x},${y + r + 0.6} ${x + r + 0.6},${y - r} ${x - r - 0.6},${y - r}`, fill: f, stroke: color, "stroke-width": 1.4 }));
    else if (k === 5) {
      g.append(svgEl("line", { x1: x - r, y1: y - r, x2: x + r, y2: y + r, stroke: color, "stroke-width": 2 }));
      g.append(svgEl("line", { x1: x - r, y1: y + r, x2: x + r, y2: y - r, stroke: color, "stroke-width": 2 }));
    } else if (k === 6) {
      g.append(svgEl("line", { x1: x - r - 0.5, y1: y, x2: x + r + 0.5, y2: y, stroke: color, "stroke-width": 2 }));
      g.append(svgEl("line", { x1: x, y1: y - r - 0.5, x2: x, y2: y + r + 0.5, stroke: color, "stroke-width": 2 }));
    } else if (k === 7) {
      const pts = [0, 1, 2, 3, 4].map((j) => {
        const a = -Math.PI / 2 + (j * 2 * Math.PI) / 5;
        return `${x + (r + 0.8) * Math.cos(a)},${y + (r + 0.8) * Math.sin(a)}`;
      }).join(" ");
      g.append(svgEl("polygon", { points: pts, fill: f, stroke: color, "stroke-width": 1.4 }));
    } else {
      g.append(svgEl("rect", { x: x - r, y: y - r, width: 2 * r, height: 2 * r, transform: `rotate(45 ${x} ${y})`, fill: f, stroke: color, "stroke-width": 1.4 }));
    }
    return g;
  }

  function miniMarqueur(instIndex) {
    const svg = svgEl("svg", { width: 14, height: 14, "aria-hidden": "true" });
    svg.append(marqueur(instIndex, 7, 7, 3.6, "#3d4f66", "#3d4f66", false));
    return svg;
  }

  function ordreCouleurs() {
    const tetes = moyenneRecente().slice(0, 6).map((r) => r.id);
    const reste = testes().map((c) => c.id).filter((id) => !tetes.includes(id));
    return tetes.concat(reste);
  }

  function styleCandidat(id) {
    const ordre = ordreCouleurs();
    const i = Math.max(0, ordre.indexOf(id));
    return {
      couleur: COULEURS_CANDIDATS[i % COULEURS_CANDIDATS.length],
      tiret: TIRETS_CANDIDATS[Math.floor(i / COULEURS_CANDIDATS.length) % TIRETS_CANDIDATS.length],
    };
  }

  function idsCourbe() {
    if (state.candidat === "principaux") return moyenneRecente().slice(0, 6).map((r) => r.id);
    if (state.candidat === "tous") return testes().map((c) => c.id);
    return [state.candidat];
  }

  function lisser(points) {
    if (!points.length) return [];
    if (points.length === 1) return [{ t: points[0].t, v: points[0].v }];
    const rayon = 15;
    const sortie = [];
    const debut = points[0].t;
    const fin = points[points.length - 1].t;
    for (let t = debut; t <= fin; t += 2) {
      const voisins = points.filter((p) => Math.abs(p.t - t) <= rayon);
      if (!voisins.length) continue;
      let sw = 0, sy = 0;
      for (const p of voisins) {
        const u = Math.abs(p.t - t) / rayon;
        const w = Math.pow(1 - u * u * u, 3);
        sw += w;
        sy += w * p.v;
      }
      if (sw <= 0) continue;
      sortie.push({ t, v: sy / sw });
    }
    if (!sortie.length || sortie[sortie.length - 1].t !== fin) {
      const last = points[points.length - 1];
      sortie.push({ t: last.t, v: last.v });
    }
    return sortie;
  }

  function segmentsTestes(polls, cid) {
    const segments = [];
    let cur = [];
    for (const p of polls) {
      const s = scoreDe(p, cid);
      if (s) cur.push({ t: jourNum(p.fin), v: s.v });
      else if (cur.length) {
        segments.push(cur);
        cur = [];
      }
    }
    if (cur.length) segments.push(cur);
    return segments;
  }

  function candidatMisEnAvant(ids) {
    if (state.focus && ids.includes(state.focus)) return state.focus;
    if (ids.length === 1) return ids[0];
    return "";
  }

  function remplirLegende(el, polls) {
    el.innerHTML = "";
    const presents = INST.filter((n) => polls.some((p) => p.institut === n));
    for (const n of presents) {
      const i = INST.indexOf(n);
      const span = document.createElement("span");
      span.append(miniMarqueur(i), document.createTextNode(n + " (" + FORMES[i % 9] + ")"));
      el.append(span);
    }
    const a = document.createElement("span");
    a.innerHTML = '<svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="3.6" fill="#fff" stroke="#6a6a6a" stroke-width="1.3" stroke-dasharray="2 1.5"/></svg>non testé';
    const b = document.createElement("span");
    b.innerHTML = '<svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.4" fill="#fff" stroke="#7a3b32" stroke-width="1.7"/><circle cx="7" cy="7" r="2.2" fill="#fff" stroke="#6a6a6a" stroke-width="1.1" stroke-dasharray="2 1.5"/></svg>non testé alors que déclaré';
    el.append(a, b);
  }

  function dessinerCourbes(polls) {
    const host = $("chart-courbes");
    host.innerHTML = "";
    const ids = idsCourbe();
    if (state.focus && !ids.includes(state.focus)) state.focus = "";
    const avant = candidatMisEnAvant(ids);
    const etroit = window.matchMedia("(max-width: 720px)").matches;
    const montrerNoms = ids.length <= 8;
    const W = etroit ? 680 : 1080;
    const L = etroit ? 108 : 132;
    const R = montrerNoms ? (etroit ? 92 : 128) : 24;
    const T = 18;
    const plotH = etroit ? 340 : 390;
    const fs = etroit ? 13 : 11;
    const bandeTop = T + plotH + 16;
    const rowH = ids.length > 12 ? 13 : 16;
    const H = bandeTop + ids.length * rowH + 30;
    const t0 = polls.length ? Math.min(...polls.map((p) => jourNum(p.fin))) - 4 : jourNum("2026-02-20");
    const t1 = polls.length ? Math.max(...polls.map((p) => jourNum(p.fin))) + 4 : jourNum("2026-12-24");
    const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const vals = ids.flatMap((cid) => polls.map((p) => scoreDe(p, cid)).filter(Boolean).map((s) => s.v));
    const maxV = Math.max(20, Math.ceil((Math.max(0, ...vals) + 2) / 5) * 5);
    const y = (v) => T + plotH - (v / maxV) * plotH;
    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      width: "100%",
      role: "img",
      "aria-label": "Intentions de vote dans le temps, tous les candidats choisis sur les mêmes axes",
    });

    for (let v = 0; v <= maxV; v += 10) {
      svg.append(svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "#e3e0d8" }));
      const lab = svgEl("text", { x: L - 8, y: y(v) + 4, "font-size": fs, "text-anchor": "end", fill: "#6a6a6a" });
      lab.textContent = String(v);
      svg.append(lab);
    }

    const marque = avant ? CAND[avant] : null;
    const markDate = (iso, label) => {
      if (!iso || !iso.startsWith("2026-")) return;
      const t = jourNum(iso);
      if (t < t0 || t > t1) return;
      svg.append(svgEl("line", { x1: x(t), x2: x(t), y1: T, y2: T + plotH, stroke: "#6a6a6a", "stroke-dasharray": "3 3" }));
      const tx = svgEl("text", { x: x(t) + 4, y: T + 12, "font-size": etroit ? 12 : 10, fill: "#6a6a6a" });
      tx.textContent = label;
      svg.append(tx);
    };
    if (marque) {
      markDate(marque.declaration, "déclaration");
      markDate(marque.retrait, "retrait");
    }

    const fins = [];
    ids.forEach((cid) => {
      const c = CAND[cid];
      const style = styleCandidat(cid);
      const g = svgEl("g", { class: "serie" + (avant === cid ? " actif" : ""), "data-cand": cid });
      let dernierLisse = null;
      for (const segment of segmentsTestes(polls, cid)) {
        const courbe = lisser(segment);
        if (courbe.length > 1) {
          const points = courbe.map((q) => x(q.t) + "," + y(q.v)).join(" ");
          g.append(svgEl("polyline", {
            points,
            fill: "none",
            stroke: style.couleur,
            "stroke-width": avant === cid ? 2.6 : 2,
            "stroke-dasharray": style.tiret,
            "stroke-linejoin": "round",
            "stroke-linecap": "round",
          }));
          g.append(svgEl("polyline", {
            points,
            fill: "none",
            stroke: "transparent",
            "stroke-width": 10,
          }));
        }
        if (courbe.length) dernierLisse = courbe[courbe.length - 1];
      }

      for (const p of polls) {
        const s = scoreDe(p, cid);
        if (!s) continue;
        const inst = INST.indexOf(p.institut);
        const st = statutDe(p, cid);
        const pt = svgEl("g", { opacity: 0.55 });
        if (st.st === "certaines") {
          pt.append(svgEl("circle", { cx: x(jourNum(p.fin)), cy: y(s.v), r: 4.6, fill: "#fff", stroke: style.couleur, "stroke-width": 1 }));
        }
        pt.append(marqueur(inst, x(jourNum(p.fin)), y(s.v), 2.7, style.couleur, style.couleur, !s.principale));
        const tip = svgEl("title");
        tip.textContent = `${p.institut}, ${dateCourte(p.fin)} : ${c.nom} ${pct(s.v)}${s.principale ? " (hypothèse principale)" : " (hypothèse n° " + s.hyp + ")"}, testé dans ${st.k} hypothèse${st.k > 1 ? "s" : ""} sur ${st.n}`;
        pt.append(tip);
        g.append(pt);
      }
      if (dernierLisse) fins.push({ cid, y: y(dernierLisse.v), x: x(dernierLisse.t), couleur: style.couleur });
      svg.append(g);
    });

    if (montrerNoms) {
      const labels = fins
        .filter((lab) => !avant || ids.length === 1 || lab.cid === avant)
        .sort((a, b) => a.y - b.y);
      let prev = -20;
      for (const lab of labels) {
        let yy = lab.y;
        if (yy < prev + 14) yy = prev + 14;
        prev = yy;
        const tx = svgEl("text", { x: Math.min(lab.x + 8, W - R + 6), y: yy + 4, "font-size": etroit ? 12 : 11, fill: lab.couleur });
        tx.textContent = court(lab.cid);
        svg.append(tx);
      }
    }

    const bande = svgEl("g", { class: "bande-fond" });
    bande.append(svgEl("line", { x1: L, x2: W - R, y1: bandeTop - 8, y2: bandeTop - 8, stroke: "#cfcabe" }));
    svg.append(bande);

    ids.forEach((cid, i) => {
      const c = CAND[cid];
      const style = styleCandidat(cid);
      const cy = bandeTop + i * rowH + rowH / 2;
      const g = svgEl("g", { class: "serie" + (avant === cid ? " actif" : ""), "data-cand": cid });
      const lab = svgEl("text", { x: L - 8, y: cy + 3.5, "font-size": etroit ? 12 : (ids.length > 12 ? 9 : 10.5), "text-anchor": "end", fill: style.couleur });
      lab.textContent = court(cid);
      g.append(lab);
      for (const p of polls) {
        if (scoreDe(p, cid)) continue;
        const decl = declareLe(c, p.fin);
        const cx = x(jourNum(p.fin));
        if (decl) g.append(svgEl("circle", { cx, cy, r: 4.6, fill: "none", stroke: "#7a3b32", "stroke-width": 1.4 }));
        g.append(svgEl("circle", { cx, cy, r: 2.8, fill: "#fff", stroke: style.couleur, "stroke-width": 1.15, "stroke-dasharray": "2 1.4" }));
        const tip = svgEl("title");
        tip.textContent = `${p.institut}, ${dateCourte(p.fin)} : ${c.nom} non testé${decl ? " (déclaré à cette date)" : ""}`;
        g.append(tip);
      }
      svg.append(g);
    });

    for (let m = 1; m <= 12; m++) {
      const iso = `2026-${String(m).padStart(2, "0")}-01`;
      const t = jourNum(iso);
      if (t < t0 - 3 || t > t1 + 3) continue;
      const tx = svgEl("text", { x: x(Math.max(t, t0)), y: H - 8, "font-size": fs, "text-anchor": "middle", fill: "#6a6a6a" });
      tx.textContent = MOIS[m - 1];
      svg.append(tx);
    }

    host.classList.toggle("isole", Boolean(avant) && ids.length > 1);
    host.append(svg);
    svg.querySelectorAll(".serie").forEach((g) => {
      const cid = g.getAttribute("data-cand");
      g.addEventListener("mouseenter", () => appliquerFocus(cid, false));
      g.addEventListener("mouseleave", () => appliquerFocus(state.focus, false));
      g.addEventListener("click", (ev) => {
        ev.preventDefault();
        state.focus = state.focus === cid ? "" : cid;
        dessinerCourbes(pollsFiltres());
      });
    });

    remplirLegende($("legende-instituts"), polls);
    remplirLegendeCandidats(ids, avant);
    $("courbe-focus").textContent = avant && ids.length > 1
      ? `${nom(avant)} est mis en avant. Les autres candidats sont estompés.`
      : "Survolez ou sélectionnez un candidat pour l'isoler.";

    if (!state.legendesPretes) {
      const bloc = $("legende-candidats-bloc");
      const blocInst = $("legende-instituts-bloc");
      if (etroit) {
        blocInst.removeAttribute("open");
        bloc.setAttribute("open", "");
      } else {
        blocInst.setAttribute("open", "");
        bloc.setAttribute("open", "");
      }
      state.legendesPretes = true;
    }

    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>Sondage</th><th>Candidat</th><th>Score</th><th>Statut</th></tr></thead>";
    const tb = document.createElement("tbody");
    for (const cid of ids) {
      for (const p of polls) {
        const s = scoreDe(p, cid);
        const st = statutDe(p, cid);
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${p.institut}, ${dateCourte(p.fin)}</td><td>${nom(cid)}</td><td class="num">${s ? pct(s.v) : "—"}</td><td>${s ? (st.st === "toutes" ? "toutes les hypothèses" : "certaines hypothèses") : (declareLe(CAND[cid], p.fin) ? "non testé, déclaré" : "non testé")}</td>`;
        tb.append(tr);
      }
    }
    table.append(tb);
    $("table-courbes").innerHTML = "";
    $("table-courbes").append(table);
  }

  function appliquerFocus(cid, verrouiller) {
    const host = $("chart-courbes");
    const ids = idsCourbe();
    const actif = cid && ids.includes(cid) ? cid : "";
    host.classList.toggle("isole", Boolean(actif) && ids.length > 1);
    host.querySelectorAll(".serie").forEach((g) => {
      g.classList.toggle("actif", g.getAttribute("data-cand") === actif);
    });
    if (verrouiller) state.focus = actif;
    $("courbe-focus").textContent = actif && ids.length > 1
      ? `${nom(actif)} est mis en avant. Les autres candidats sont estompés.`
      : "Survolez ou sélectionnez un candidat pour l'isoler.";
    document.querySelectorAll("#legende-candidats button").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.cand === (state.focus || actif)));
    });
  }

  function remplirLegendeCandidats(ids, avant) {
    const el = $("legende-candidats");
    el.innerHTML = "";
    ids.forEach((cid) => {
      const style = styleCandidat(cid);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.cand = cid;
      btn.setAttribute("aria-pressed", String(avant === cid && ids.length > 1));
      const trait = document.createElement("i");
      trait.className = "trait";
      trait.style.borderTopColor = style.couleur;
      trait.style.color = style.couleur;
      if (style.tiret) trait.style.borderTopStyle = "dashed";
      btn.append(trait, document.createTextNode(nom(cid)));
      btn.addEventListener("mouseenter", () => appliquerFocus(cid, false));
      btn.addEventListener("mouseleave", () => appliquerFocus(state.focus, false));
      btn.addEventListener("click", () => {
        state.focus = state.focus === cid ? "" : cid;
        dessinerCourbes(pollsFiltres());
      });
      el.append(btn);
    });
  }

  function moyenneRecente() {
    const min = addDays(DATA.meta.dernier_terrain, -30);
    const recents = DATA.sondages.filter((p) => p.fin >= min);
    return testes().map((c) => {
      const vals = recents.map((p) => {
        const h = p.hypotheses.find((x) => x.principale) || p.hypotheses[0];
        const hit = h.scores.find(([id]) => id === c.id);
        return hit ? hit[1] : null;
      }).filter((v) => v !== null);
      return { id: c.id, n: vals.length, total: recents.length, m: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0 };
    }).filter((r) => r.n > 0).sort((a, b) => b.m - a.m);
  }

  function dessinerMoyenne() {
    const rows = moyenneRecente();
    const min = addDays(DATA.meta.dernier_terrain, -30);
    $("moyenne-caption").textContent = `Moyenne simple des hypothèses principales des sondages dont le terrain s'est achevé entre le ${dateLongue(min)} et le ${dateLongue(DATA.meta.dernier_terrain)}. La mention à droite indique dans combien de ces hypothèses le candidat figurait.`;
    const max = Math.max(10, ...rows.map((r) => r.m));
    $("moyennes").innerHTML = rows.map((r) => `
      <div class="bar-row">
        <div class="bar-name">${nom(r.id)}</div>
        <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${(r.m / max) * 100}%;background:${styleCandidat(r.id).couleur}"></div></div>
        <div class="bar-meta">${pct(r.m)} · ${r.n} / ${r.total}</div>
      </div>`).join("");
  }

  function pairesDe(polls) {
    const out = [];
    for (const p of polls) {
      for (const a of p.hypotheses) {
        for (const b of p.hypotheses) {
          const sa = new Set(a.scores.map(([id]) => id));
          const sb = new Set(b.scores.map(([id]) => id));
          const inclus = [...sa].every((id) => sb.has(id));
          const retires = [...sb].filter((id) => !sa.has(id));
          if (inclus && sa.size < sb.size && sb.size - sa.size <= 2 && retires.every((id) => CAND[id])) {
            out.push({ p, avec: b, sans: a, retires });
          }
        }
      }
    }
    return out;
  }

  function dessinerPaire(polls) {
    const toutes = pairesDe(DATA.sondages);
    const retires = [...new Set(toutes.flatMap((q) => q.retires))].sort((a, b) => nom(a).localeCompare(nom(b), "fr"));
    const sel = $("retire");
    if (!state.retire || !retires.includes(state.retire)) state.retire = retires.includes("philippe") ? "philippe" : (retires[0] || "");
    sel.innerHTML = retires.map((id) => `<option value="${id}">${nom(id)}</option>`).join("");
    sel.value = state.retire;
    const paires = toutes.filter((q) => q.retires.length === 1 && q.retires[0] === state.retire)
      .filter((q) => state.institut === "tous" || q.p.institut === state.institut)
      .sort((a, b) => b.p.fin.localeCompare(a.p.fin));
    const paireSel = $("paire");
    paireSel.innerHTML = paires.map((q) => {
      const key = q.p.id + ":" + q.avec.n + ":" + q.sans.n;
      return `<option value="${key}">${q.p.institut}, ${dateCourte(q.p.fin)} (hypothèses ${q.avec.n} et ${q.sans.n})</option>`;
    }).join("");
    const courante = paires.find((q) => q.p.id + ":" + q.avec.n + ":" + q.sans.n === state.paire) || paires[0];
    if (courante) {
      state.paire = courante.p.id + ":" + courante.avec.n + ":" + courante.sans.n;
      paireSel.value = state.paire;
      dessinerRedistribution(courante);
    } else {
      $("chart-paire").innerHTML = "<p class='caption'>Aucune paire d'hypothèses ne correspond à ces filtres.</p>";
      $("legende-paire").innerHTML = "";
    }

    const gains = testes().map((c) => {
      const vals = paires.filter((q) => c.id !== state.retire).map((q) => {
        const av = q.avec.scores.find(([id]) => id === c.id);
        const ss = q.sans.scores.find(([id]) => id === c.id);
        return av && ss ? ss[1] - av[1] : null;
      }).filter((v) => v !== null);
      return { id: c.id, n: vals.length, m: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0 };
    }).filter((r) => r.n >= 2).sort((a, b) => b.m - a.m);
    $("table-gains").innerHTML = `<table><thead><tr><th>Candidat</th><th>Écart moyen sans ${nom(state.retire)}</th><th>Comparaisons</th></tr></thead><tbody>${
      gains.map((g) => `<tr><td>${nom(g.id)}</td><td class="num">${(g.m > 0 ? "+" : g.m < 0 ? "−" : "") + fr(Math.abs(g.m))}</td><td class="num">${g.n}</td></tr>`).join("")
    }</tbody></table>`;
  }

  function dessinerRedistribution(paire) {
    const rows = paire.avec.scores.filter(([id]) => CAND[id]).map(([id, v]) => {
      const s = paire.sans.scores.find(([cid]) => cid === id);
      return { id, avec: v, sans: s ? s[1] : null, retire: paire.retires.includes(id) };
    }).sort((a, b) => b.avec - a.avec);
    const W = 760, L = 190, R = 90, rh = 30, T = 28;
    const H = T + rows.length * rh + 12;
    const maxV = Math.max(10, Math.ceil(Math.max(...rows.map((r) => Math.max(r.avec, r.sans ?? 0))) / 5) * 5 + 5);
    const x = (v) => L + (v / maxV) * (W - L - R);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Redistribution des voix" });
    for (let v = 0; v <= maxV; v += 10) {
      svg.append(svgEl("line", { x1: x(v), x2: x(v), y1: T - 8, y2: H - 8, stroke: "#e3e0d8" }));
      const lab = svgEl("text", { x: x(v), y: T - 12, "font-size": 10.5, "text-anchor": "middle", fill: "#6a6a6a" });
      lab.textContent = String(v);
      svg.append(lab);
    }
    rows.forEach((r, i) => {
      const y = T + i * rh + rh / 2;
      const label = svgEl("text", { x: L - 12, y: y + 4, "font-size": 12.5, "text-anchor": "end", fill: r.retire ? "#4f4f4f" : "#1c1c1c" });
      label.textContent = nom(r.id);
      svg.append(label);
      if (r.sans !== null) svg.append(svgEl("line", { x1: x(r.avec), x2: x(r.sans), y1: y, y2: y, stroke: "#cfcabe", "stroke-width": 2 }));
      svg.append(svgEl("circle", { cx: x(r.avec), cy: y, r: 5.4, fill: "#2c4456" }));
      if (r.sans !== null) svg.append(svgEl("circle", { cx: x(r.sans), cy: y, r: 5.4, fill: "#8a8175" }));
      else {
        svg.append(svgEl("circle", { cx: x(r.avec), cy: y, r: 9, fill: "none", stroke: "#6a6a6a", "stroke-dasharray": "2 1.5" }));
        const t = svgEl("text", { x: x(r.avec) + 14, y: y + 4, "font-size": 11, fill: "#6a6a6a" });
        t.textContent = "retiré";
        svg.append(t);
      }
      if (r.sans !== null) {
        const d = r.sans - r.avec;
        const t = svgEl("text", { x: W - R + 12, y: y + 4, "font-size": 12, fill: "#4f4f4f" });
        t.textContent = (d > 0 ? "+" : d < 0 ? "−" : "") + fr(Math.abs(d));
        svg.append(t);
      }
      const tip = svgEl("title");
      tip.textContent = `${nom(r.id)} : ${pct(r.avec)} avec, ${r.sans !== null ? pct(r.sans) + " sans" : "retiré"}`;
      svg.append(tip);
    });
    $("chart-paire").innerHTML = "";
    $("chart-paire").append(svg);
    $("legende-paire").innerHTML = `<span><i class="swatch" style="background:#2c4456;border-radius:99px"></i>avec ${paire.retires.map(nom).join(" et ")} (hypothèse n° ${paire.avec.n})</span><span><i class="swatch" style="background:#8a8175;border-radius:99px"></i>sans (hypothèse n° ${paire.sans.n})</span>`;
  }

  function duelsDispo(polls) {
    const m = new Map();
    for (const p of polls) {
      for (const [a, , b] of p.duels) {
        if (!CAND[a] || !CAND[b]) continue;
        const key = [a, b].sort((x, y) => nom(x).localeCompare(nom(y), "fr")).join("|");
        m.set(key, (m.get(key) || 0) + 1);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }

  function dessinerDuels(polls) {
    const dispo = duelsDispo(polls);
    const sel = $("duel");
    if (!state.duel || !dispo.some(([k]) => k === state.duel)) {
      const pref = ["le-pen", "melenchon"].sort((a, b) => nom(a).localeCompare(nom(b), "fr")).join("|");
      state.duel = dispo.some(([k]) => k === pref) ? pref : (dispo[0] ? dispo[0][0] : "");
    }
    sel.innerHTML = dispo.map(([k, n]) => `<option value="${k}">${k.split("|").map(nom).join(" – ")} (${n})</option>`).join("");
    sel.value = state.duel;
    const host = $("chart-duels");
    host.innerHTML = "";
    if (!state.duel) {
      host.innerHTML = "<p class='caption'>Aucun duel dans cette sélection.</p>";
      return;
    }
    const [a, b] = state.duel.split("|");
    const cA = styleCandidat(a).couleur;
    const cB = styleCandidat(b).couleur;
    const pts = [];
    for (const p of polls) {
      for (const [x, sx, y, sy] of p.duels) {
        if (x === a && y === b) pts.push({ p, sa: sx, sb: sy });
        else if (x === b && y === a) pts.push({ p, sa: sy, sb: sx });
      }
    }
    const W = 1080, L = 44, R = 28, T = 16, Hh = 300;
    const H = T + Hh + 28;
    const t0 = polls.length ? Math.min(...polls.map((p) => jourNum(p.fin))) - 4 : jourNum("2026-02-20");
    const t1 = polls.length ? Math.max(...polls.map((p) => jourNum(p.fin))) + 4 : jourNum("2026-12-24");
    const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const y = (v) => T + Hh - ((v - 20) / 60) * Hh;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Duels de second tour" });
    [20, 30, 40, 50, 60, 70, 80].forEach((v) => {
      svg.append(svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: v === 50 ? "#8a8478" : "#e3e0d8", "stroke-dasharray": v === 50 ? "4 3" : "" }));
      const lab = svgEl("text", { x: L - 6, y: y(v) + 4, "font-size": 10.5, "text-anchor": "end", fill: "#6a6a6a" });
      lab.textContent = String(v);
      svg.append(lab);
    });
    if (pts.length > 1) {
      svg.append(svgEl("polyline", { points: pts.map((q) => x(jourNum(q.p.fin)) + "," + y(q.sa)).join(" "), fill: "none", stroke: cA, "stroke-width": 1.5, opacity: 0.45 }));
      svg.append(svgEl("polyline", { points: pts.map((q) => x(jourNum(q.p.fin)) + "," + y(q.sb)).join(" "), fill: "none", stroke: cB, "stroke-width": 1.5, opacity: 0.45 }));
    }
    pts.forEach((q) => {
      const inst = INST.indexOf(q.p.institut);
      const g = svgEl("g");
      g.append(marqueur(inst, x(jourNum(q.p.fin)), y(q.sa), 4, cA, cA, false));
      g.append(marqueur(inst, x(jourNum(q.p.fin)), y(q.sb), 4, cB, cB, false));
      const tip = svgEl("title");
      tip.textContent = `${q.p.institut}, ${dateCourte(q.p.fin)} : ${nom(a)} ${pct(q.sa)}, ${nom(b)} ${pct(q.sb)}`;
      g.append(tip);
      svg.append(g);
    });
    for (let m = 2; m <= 12; m++) {
      const iso = `2026-${String(m).padStart(2, "0")}-01`;
      const t = jourNum(iso);
      if (t < t0 - 3 || t > t1 + 3) continue;
      const lab = svgEl("text", { x: x(Math.max(t, t0)), y: H - 8, "font-size": 11, "text-anchor": "middle", fill: "#6a6a6a" });
      lab.textContent = MOIS[m - 1];
      svg.append(lab);
    }
    host.append(svg);
    $("legende-duel").innerHTML = `<span><i class="swatch" style="background:${cA};border-radius:99px"></i>${nom(a)}</span><span><i class="swatch" style="background:${cB};border-radius:99px"></i>${nom(b)}</span><span>${pts.length} duel${pts.length > 1 ? "s" : ""}</span>`;

    const table = document.createElement("table");
    table.innerHTML = `<thead><tr><th>Sondage</th><th>${nom(a)}</th><th>${nom(b)}</th></tr></thead>`;
    const tb = document.createElement("tbody");
    pts.forEach((q) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${q.p.institut}, ${dateCourte(q.p.fin)}</td><td class="num">${pct(q.sa)}</td><td class="num">${pct(q.sb)}</td>`;
      tb.append(tr);
    });
    table.append(tb);
    $("table-duels").innerHTML = "";
    $("table-duels").append(table);
  }

  function dessinerMatrice(polls) {
    const cols = state.colonnes === "testes" ? testes() : DATA.candidats;
    const desc = [...polls].reverse();
    const table = $("matrice-table");
    const head = `<thead><tr><th class="sticky-col">Sondage</th><th>Hyp.</th>${
      cols.map((c) => `<th class="cand"><span title="${c.nom} — ${statutLabel(c.statut)}">${c.nom}${c.statut === "candidature retirée" ? " *" : ""}</span></th>`).join("")
    }<th>Critère annoncé</th></tr></thead>`;
    const body = desc.map((p) => {
      const cells = cols.map((c) => {
        const st = statutDe(p, c.id);
        const decl = declareLe(c, p.fin);
        let cls = "jamais";
        let label = "non testé";
        if (st.st === "toutes") { cls = "toutes"; label = "testé dans toutes les hypothèses"; }
        else if (st.st === "certaines") { cls = "certaines"; label = `testé dans ${st.k} hypothèse${st.k > 1 ? "s" : ""} sur ${st.n}`; }
        else if (decl) { cls = "declare"; label = "déclaré à la date du terrain, non testé"; }
        return `<td><span class="cell ${cls}" title="${c.nom} — ${p.institut}, ${dateCourte(p.fin)} : ${label}"></span><span class="sr">${label}</span></td>`;
      }).join("");
      const lien = p.url ? `<a href="${p.url}">${p.institut}, ${dateCourte(p.fin)}</a>` : `${p.institut}, ${dateCourte(p.fin)}`;
      return `<tr><td class="sticky-col">${lien}${p.commanditaire ? `<div class="caption">${p.commanditaire}</div>` : ""}</td><td class="num">${p.hypotheses.length}</td>${cells}<td>${p.critere || "non communiqué"}</td></tr>`;
    }).join("");
    table.innerHTML = head + "<tbody>" + body + "</tbody>";
  }

  function dessinerInstituts(polls) {
    const names = [...new Set(polls.map((p) => p.institut))].sort((a, b) => a.localeCompare(b, "fr"));
    const rows = names.map((nm) => {
      const ps = polls.filter((p) => p.institut === nm);
      const hyps = ps.flatMap((p) => p.hypotheses);
      const moy = hyps.length ? hyps.reduce((a, h) => a + h.scores.length, 0) / hyps.length : 0;
      const ecarts = [];
      for (const c of DATA.candidats) {
        const decl = ps.filter((p) => declareLe(c, p.fin));
        const j = decl.filter((p) => statutDe(p, c.id).k === 0).length;
        if (decl.length && j) ecarts.push({ c, j, d: decl.length });
      }
      ecarts.sort((a, b) => b.j / b.d - a.j / a.d || b.j - a.j || a.c.nom.localeCompare(b.c.nom, "fr"));
      const notables = ecarts.filter((e) => DATA.sondages.some((p) => statutDe(p, e.c.id).k > 0));
      const jamais = ecarts.filter((e) => !DATA.sondages.some((p) => statutDe(p, e.c.id).k > 0));
      const crit = ps[0] ? ps[0].critere : "non communiqué";
      return `<tr>
        <td>${nm}</td>
        <td class="num">${ps.length}</td>
        <td class="num">${hyps.length}</td>
        <td class="num">${fr(moy)}</td>
        <td>${notables.length ? notables.map((e) => e.c.nom + " " + e.j + "/" + e.d).join(", ") : "aucun"}</td>
        <td>${jamais.length ? jamais.length + " : " + jamais.map((e) => court(e.c.id)).join(", ") : "aucun"}</td>
        <td>${crit}</td>
      </tr>`;
    }).join("");
    $("table-instituts").innerHTML = `<thead><tr><th>Institut</th><th>Sondages</th><th>Hypothèses</th><th>Candidats par hypothèse</th><th>Déclarés et déjà testés ailleurs, écartés</th><th>Déclarés jamais testés par aucun institut</th><th>Critère annoncé</th></tr></thead><tbody>${rows}</tbody>`;
  }

  function dessinerCandidats() {
    const rows = [...DATA.candidats].sort((a, b) => b.teste - a.teste || a.nom.localeCompare(b.nom, "fr"));
    $("table-candidats").innerHTML = `<thead><tr><th>Candidat</th><th>Parti</th><th>Statut</th><th>Déclaration</th><th>Retrait</th><th>Hypothèses où il est testé</th><th>Précision</th></tr></thead><tbody>${
      rows.map((c) => `<tr><td>${c.nom}</td><td>${c.parti}</td><td>${statutLabel(c.statut)}</td><td>${dateDecl(c)}</td><td>${c.retrait ? dateLongue(c.retrait) : "—"}</td><td class="num">${c.teste}</td><td>${c.note}</td></tr>`).join("")
    }</tbody></table>`;
  }

  function dessinerCriteres() {
    const rows = DATA.instituts.map((i) => `<tr><td>${i.nom}</td><td>${i.critere || "non communiqué"}</td><td>—</td><td>—</td></tr>`).join("");
    $("table-criteres").innerHTML = `<thead><tr><th>Institut</th><th>Critère annoncé</th><th>Source</th><th>Date</th></tr></thead><tbody>${rows}</tbody>`;
    if (DATA.criteres && DATA.criteres.length) {
      $("table-criteres").innerHTML = `<thead><tr><th>Institut</th><th>Critère annoncé</th><th>Source</th><th>Date</th></tr></thead><tbody>${
        DATA.criteres.map((c) => `<tr><td>${c.institut || ""}</td><td>${c.critere || "non communiqué"}</td><td>${c.source ? `<a href="${c.source}">${c.source}</a>` : "—"}</td><td>${c.date || "—"}</td></tr>`).join("")
      }</tbody>`;
    }
  }

  function remplirSelects() {
    $("institut").innerHTML = `<option value="tous">Tous les instituts</option>` + INST.map((n) => `<option value="${n}">${n}</option>`).join("");
    const opts = [
      `<option value="principaux">Six candidats en tête</option>`,
      `<option value="tous">Tous les candidats testés</option>`,
    ].concat(testes().map((c) => `<option value="${c.id}">${c.nom}</option>`));
    $("candidat-courbe").innerHTML = opts.join("");
  }

  function rendre() {
    const polls = pollsFiltres();
    $("filtre-resume").textContent = `${polls.length} sondage${polls.length > 1 ? "s" : ""} affiché${polls.length > 1 ? "s" : ""}.`;
    dessinerCourbes(polls);
    dessinerMoyenne();
    dessinerPaire(polls);
    dessinerDuels(polls);
    dessinerMatrice(polls);
    dessinerInstituts(polls);
  }

  function bind() {
    document.querySelectorAll("[data-periode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.periode = btn.dataset.periode;
        document.querySelectorAll("[data-periode]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        rendre();
      });
    });
    document.querySelectorAll("[data-colonnes]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.colonnes = btn.dataset.colonnes;
        document.querySelectorAll("[data-colonnes]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        dessinerMatrice(pollsFiltres());
      });
    });
    $("institut").addEventListener("change", (e) => { state.institut = e.target.value; rendre(); });
    $("candidat-courbe").addEventListener("change", (e) => { state.candidat = e.target.value; state.focus = ""; dessinerCourbes(pollsFiltres()); });
    $("retire").addEventListener("change", (e) => { state.retire = e.target.value; state.paire = ""; dessinerPaire(pollsFiltres()); });
    $("paire").addEventListener("change", (e) => { state.paire = e.target.value; dessinerPaire(pollsFiltres()); });
    $("duel").addEventListener("change", (e) => { state.duel = e.target.value; dessinerDuels(pollsFiltres()); });
  }

  fetch("data/donnees.json")
    .then((r) => {
      if (!r.ok) throw new Error("données introuvables");
      return r.json();
    })
    .then((data) => {
      DATA = data;
      CAND = Object.fromEntries(data.candidats.map((c) => [c.id, c]));
      INST = [...new Set(data.sondages.map((s) => s.institut))].sort((a, b) => a.localeCompare(b, "fr"));
      remplirSelects();
      bind();
      dessinerCandidats();
      dessinerCriteres();
      rendre();
    })
    .catch((err) => {
      $("filtre-resume").textContent = "Les données n'ont pas pu être chargées.";
      console.error(err);
    });
})();
