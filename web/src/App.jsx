import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as echarts from "echarts";

const C = { bleu: "#4C8DFF", cyan: "#2BB8F0", vert: "#2EE6A0", rouge: "#FF5C6C", orange: "#FFA41B",
  jaune: "#FFF275", texte: "#E8ECF8", doux: "#8E9AC0", trait: "rgba(91,200,255,.14)" };
function appliquerTheme(t) {
  const clair = t === "clair";
  Object.assign(C, clair ? { texte: "#14213D", doux: "#5A6688", trait: "rgba(30,60,120,.13)", jaune: "#C58B00", vert: "#0F9D6B", fond: "#FFFFFF" }
    : { texte: "#E8ECF8", doux: "#8E9AC0", trait: "rgba(91,200,255,.14)", jaune: "#FFF275", vert: "#2EE6A0", fond: "#0A1238" });
  Object.assign(infobulle, { backgroundColor: clair ? "#FFFFFF" : "#0D1850", textStyle: { color: C.texte, fontSize: 12 } });
  document.documentElement.dataset.theme = t;
}
const PALETTE = ["#FFF275", "#5BC8FF", "#2EE6A0", "#FFA41B", "#FF5C6C", "#B08CFF", "#8A93A6"];

/* ---------- langue ---------- */
const LANG = (() => { try { return localStorage.getItem("langue") === "en" ? "en" : "fr"; } catch { return "fr"; } })();
const L = (fr, en) => LANG === "en" ? en : fr;
document.cookie = `langue=${LANG}; path=/; SameSite=Strict`;   // le serveur rédige dans la même langue
document.documentElement.lang = LANG;
const LOC = L("fr-FR", "en-GB"), MD = L(" M$", " $M");
const changerLangue = l => { try { localStorage.setItem("langue", l); } catch { /* stockage indisponible */ } location.reload(); };
const SCENAR = { favorable: "Upside", central: "Baseline", adverse: "Adverse", "sévère": "Severe", severe: "Severe" };
const nomSc = s => LANG === "en" ? SCENAR[s] || s : s;
const Drapeau = ({ l }) => l === "fr"
  ? <svg viewBox="0 0 3 2" className="drapeau"><path fill="#0055A4" d="M0 0h1v2H0z" /><path fill="#fff" d="M1 0h1v2H1z" /><path fill="#EF4135" d="M2 0h1v2H2z" /></svg>
  : <svg viewBox="0 0 60 40" className="drapeau"><path fill="#012169" d="M0 0h60v40H0z" /><path stroke="#fff" strokeWidth="8" d="M0 0l60 40M60 0L0 40" /><path stroke="#C8102E" strokeWidth="3.5" d="M0 0l60 40M60 0L0 40" /><path stroke="#fff" strokeWidth="13" d="M30 0v40M0 20h60" /><path stroke="#C8102E" strokeWidth="8" d="M30 0v40M0 20h60" /></svg>;

/* ---------- formats ---------- */
const nf = (x, d = 1) => x == null || !isFinite(x) ? "–" :
  x.toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d });
const M = (x, d = 1) => LANG === "en" ? `$${nf(x / 1e6, d)}M` : `${nf(x / 1e6, d)} M$`;
const PC = L(" %", "%");
const mm = v => LANG === "en" ? "$" + nf(v) + "M" : nf(v) + " M$";
const usd = (x, d = 0) => LANG === "en" ? "$" + nf(x, d) : `${nf(x, d)} $`;
const signe = (x, d = 1) => (x > 0 ? "+" : "") + nf(x, d);

const NOMS = LANG === "en" ? { car: "Car", credit_card: "Credit card", debt_consolidation: "Debt consolidation", home_improvement: "Home improvement",
  house: "House purchase", major_purchase: "Major purchase", medical: "Medical", moving: "Moving", other: "Other", renewable_energy: "Renewable energy",
  small_business: "Small business", vacation: "Vacation", wedding: "Wedding", educational: "Education", RENT: "Renting", OWN: "Owns outright",
  MORTGAGE: "Mortgage", OTHER: "Other", NONE: "None", ANY: "Not specified" } : { car: "Voiture", credit_card: "Carte de crédit", debt_consolidation: "Regroupement de dettes", home_improvement: "Travaux",
  house: "Achat immobilier", major_purchase: "Gros achat", medical: "Santé", moving: "Déménagement", other: "Autre objet",
  renewable_energy: "Énergie renouvelable", small_business: "Petite entreprise", vacation: "Vacances", wedding: "Mariage", educational: "Études",
  RENT: "Locataire", OWN: "Propriétaire sans prêt", MORTGAGE: "Propriétaire avec prêt", OTHER: "Autre", NONE: "Aucun", ANY: "Non précisé",
  "Current": "À jour", "In Grace Period": "Période de grâce", "Late (16-30 days)": "Retard 16 à 30 j", "Late (31-120 days)": "Retard 31 à 120 j",
  "Default": "Défaut", "Charged Off": "Passé en perte", "Fully Paid": "Remboursé",
  "Verified": "Vérifié", "Not Verified": "Non vérifié", "Source Verified": "Source vérifiée" };
const DIMS_EN = { grade: "Grade", purpose: "Loan purpose", home_ownership: "Housing", verification_status: "Income verification", stage: "Stage", loan_status: "Payment status" };
const dims = init => LANG === "en" ? DIMS_EN : init.dims;
const nomSeg = (dim, s) => dim === "grade" ? "Grade " + s : dim === "stage" ? "Stage " + s : NOMS[s] || s;
const AIDE = LANG === "en" ? { grade: "Grade: risk rating assigned by Lending Club, from A (lowest risk) to G (highest risk).",
  stage: "IFRS 9 stage: 1 performing, 2 increased risk, 3 defaulted.", purpose: "Loan purpose: the reason stated by the borrower.",
  home_ownership: "Housing: the situation declared by the borrower.", verification_status: "Verification: whether Lending Club checked the declared income.",
  loan_status: "Payment status at the reporting date: current, late or in default." } : { grade: "Grade : note de risque attribuée par Lending Club, de A (le moins risqué) à G (le plus risqué).",
  stage: "Stage IFRS 9 : 1 sain, 2 risque en hausse, 3 en défaut.",
  purpose: "Objet du prêt : la raison déclarée par l'emprunteur.",
  home_ownership: "Logement : la situation déclarée par l'emprunteur.",
  verification_status: "Vérification : indique si Lending Club a contrôlé le revenu déclaré.",
  loan_status: "Statut de paiement à la date d'arrêté : à jour, en retard ou en défaut." };
const EXPLIQUE = {
  [L("Exposition", "Exposure")]: L("Capital restant dû : ce qui serait perdu si personne ne remboursait (EAD).", "Outstanding principal: what would be lost if nobody repaid (EAD)."),
  [L("Exposition (M$)", "Exposure ($M)")]: L("Capital restant dû, en millions de dollars (EAD).", "Outstanding principal, in millions of dollars (EAD)."),
  [L("Prêts", "Loans")]: L("Nombre de prêts retenus.", "Number of loans retained."),
  [L("Provision centrale", "Baseline provision")]: L("Perte de crédit attendue (ECL) dans le scénario central.", "Expected credit loss (ECL) in the baseline scenario."),
  [L("Provision (M$)", "Provision ($M)")]: L("Perte de crédit attendue (ECL), scénario central.", "Expected credit loss (ECL), baseline scenario."),
  [L("Provision pondérée", "Weighted provision")]: L("Moyenne des ECL des scénarios, pondérée par leurs probabilités.", "Average of scenario ECLs, weighted by their probabilities."),
  ["Provision"]: L("Perte de crédit attendue sur ce prêt (ECL).", "Expected credit loss on this loan (ECL)."),
  [L("Couverture centrale", "Baseline coverage")]: L("Provision divisée par l'exposition.", "Provision divided by exposure."),
  [L("Couverture (%)", "Coverage (%)")]: L("Provision divisée par l'exposition.", "Provision divided by exposure."),
  [L("PD moyenne (%)", "Average PD (%)")]: L("Probabilité de défaut à l'octroi, pondérée par l'exposition.", "Probability of default at origination, exposure-weighted."),
  [L("PD à l'octroi", "PD at origination")]: L("Probabilité de défaut estimée au moment de l'accord du prêt.", "Probability of default estimated when the loan was granted."),
  [L("Taux d'intérêt (%)", "Interest rate (%)")]: L("Taux brut moyen payé par les emprunteurs, pondéré par l'exposition.", "Average gross rate paid by borrowers, exposure-weighted."),
  [L("Score FICO moyen", "Average FICO score")]: L("Note de crédit américaine : plus elle est haute, mieux c'est.", "US credit score: the higher, the better."),
  [L("Endettement (%)", "Debt-to-income (%)")]: L("Charges de dette divisées par le revenu (DTI).", "Debt payments divided by income (DTI)."),
  [L("Montant moyen ($)", "Average amount ($)")]: L("Montant financé moyen par prêt.", "Average funded amount per loan."),
  [L("Stage 3 (% expo)", "Stage 3 (% exposure)")]: L("Part de l'exposition en défaut ou en retard de plus de 30 jours.", "Share of exposure in default or more than 30 days past due."),
  [L("Risque du top 10 % (%)", "Top 10% risk share (%)")]: L("Part de la provision portée par les 10 % de prêts les plus provisionnés.", "Share of the provision carried by the 10% most provisioned loans."),
  [L("Scénario sévère", "Severe scenario")]: L("Provision si l'économie se dégrade fortement.", "Provision if the economy deteriorates sharply."),
  [L("AUC test 2015", "AUC, 2015 test")]: L("Capacité à classer les bons et les mauvais payeurs : 0,5 = hasard, 1 = parfait.", "Ability to rank good and bad payers: 0.5 = random, 1 = perfect."),
  ["KS"]: L("Écart maximal entre les distributions des bons et des mauvais payeurs.", "Maximum gap between the distributions of good and bad payers."),
  [L("PD prédite", "Predicted PD")]: L("Taux de défaut annoncé par le modèle, à comparer à l'observé.", "Default rate announced by the model, to compare with the observed one."),
  [L("PSI du score 2015", "2015 score PSI")]: L("Stabilité de la population : sous 0,1, pas de dérive notable.", "Population stability: below 0.1, no significant drift."),
  [L("recall@5, recherche simple", "recall@5, simple retrieval")]: L("Part des paragraphes attendus retrouvés dans les 5 premiers résultats.", "Share of expected paragraphs found in the top 5 results."),
};
const GLOSSAIRE = LANG === "en" ? [["ECL", "Expected Credit Loss: the provision."], ["PD", "Probability of Default."], ["LGD", "Loss Given Default: share lost if the borrower defaults."], ["EAD", "Exposure At Default: amount at risk at the time of default."], ["Stage 1", "No significant increase in risk: 12-month expected loss."], ["Stage 2", "Significant increase in credit risk (SICR): lifetime expected loss."], ["Stage 3", "Credit-impaired asset: default or serious delinquency."], ["SICR", "Significant Increase in Credit Risk: what moves a loan from stage 1 to stage 2."], ["Coverage", "Provision divided by exposure."], ["Grade", "Lending Club risk rating, from A (lowest risk) to G (highest risk)."], ["DTI", "Debt To Income: debt payments relative to income."], ["FICO", "US credit score, usually between 300 and 850."], ["SHAP", "Method that splits a score between variables to explain it."], ["Backtest", "Comparison between what the model predicted and what happened."], ["PSI", "Population Stability Index: measures drift between two populations."], ["Vintage", "Loans issued in the same period."], ["HHI", "Herfindahl-Hirschman index: sum of squared shares, measures concentration."]] : [
  ["ECL", "Expected Credit Loss : perte de crédit attendue, c'est la provision."],
  ["PD", "Probability of Default : probabilité de défaut."],
  ["LGD", "Loss Given Default : part perdue en cas de défaut."],
  ["EAD", "Exposure At Default : montant exposé au moment du défaut."],
  ["Stage 1", "Pas de hausse significative du risque : perte attendue à 12 mois."],
  ["Stage 2", "Hausse significative du risque (SICR) : perte attendue sur la durée de vie."],
  ["Stage 3", "Actif déprécié : défaut avéré ou retard important."],
  ["SICR", "Significant Increase in Credit Risk : ce qui fait passer un prêt du stage 1 au stage 2."],
  ["Couverture", "Provision divisée par l'exposition."],
  ["Grade", "Note de risque de Lending Club, de A (le moins risqué) à G (le plus risqué)."],
  ["DTI", "Debt To Income : charges de dette rapportées au revenu."],
  ["FICO", "Score de crédit américain, généralement entre 300 et 850."],
  ["SHAP", "Méthode qui répartit un score entre les variables pour l'expliquer."],
  ["Backtest", "Comparaison entre ce que le modèle prévoyait et ce qui s'est passé."],
  ["PSI", "Population Stability Index : mesure la dérive entre deux populations."],
  ["Vintage", "Génération de prêts émis à la même période."],
  ["HHI", "Indice de Herfindahl-Hirschman : somme des carrés des parts, il mesure la concentration."],
];
const LIRE = LANG === "en" ? {"plateforme": "Set a lending policy on the left: the screen compares the current portfolio with what it would have been under these rules.", "comite": "The figures to present to a committee, and the points that need a decision.", "portefeuille": "Spot the segments whose coverage is above average.", "stress": "Change the scenario weights or the LGD and watch the provision.", "pret": "Pick a loan: its risk, the reasons and how its provision is computed.", "simulateur": "Edit an application: the model recomputes the probability of default.", "qualite": "Automatic data checks before trusting the figures.", "validation": "What the model predicted compared with what happened.", "rag": "Measured results of the assistant on the standard."} : {
  plateforme: "Réglez une politique d'octroi à gauche : l'écran compare le portefeuille actuel à ce qu'il aurait été avec ces règles.",
  comite: "Les chiffres à présenter à un comité, et les points qui demandent une décision.",
  portefeuille: "Repérez les segments dont la couverture dépasse la moyenne.",
  stress: "Changez les poids des scénarios ou la LGD et observez la provision.",
  pret: "Choisissez un prêt : son risque, les raisons et le calcul de sa provision.",
  simulateur: "Modifiez un dossier : le modèle recalcule la probabilité de défaut.",
  qualite: "Contrôles automatiques sur les données avant de se fier aux chiffres.",
  validation: "Ce que le modèle prévoyait comparé à ce qui s'est passé.",
  rag: "Résultats mesurés de l'assistant sur la norme.",
};

/* ---------- données ---------- */
async function lire(url, options) {
  const r = await fetch(url, options).catch(e => {
    if (e.name === "AbortError") throw e;
    throw new Error(L("Serveur injoignable : relancez « python cockpit.py », puis actualisez la page", "Server unreachable: restart “python cockpit.py”, then refresh the page"));
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `${L("Erreur", "Error")} ${r.status}`);
  return r.json();
}
function useDonnees(url, delai = 0) {
  const [etat, set] = useState({ data: null, erreur: null, charge: true });
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    set(e => ({ ...e, charge: true }));
    const t = setTimeout(() => lire(url, { signal: stop.signal })
      .then(data => set({ data, erreur: null, charge: false }))
      .catch(e => e.name !== "AbortError" && set({ data: null, erreur: e.message, charge: false })), delai);
    return () => { clearTimeout(t); stop.abort(); };
  }, [url]);
  return etat;
}

/* ---------- briques ---------- */
function Chart({ option, h = 280, onClick }) {
  const ref = useRef(), inst = useRef(), clic = useRef(onClick);
  clic.current = onClick;
  useEffect(() => {
    inst.current = echarts.init(ref.current, null, { renderer: "canvas" });
    inst.current.on("click", p => clic.current && clic.current(p));
    const ro = new ResizeObserver(() => inst.current.resize());
    ro.observe(ref.current);
    return () => { ro.disconnect(); inst.current.dispose(); };
  }, []);
  useEffect(() => {
    inst.current.setOption({ backgroundColor: "transparent", textStyle: { color: C.texte, fontFamily: "Segoe UI, system-ui, sans-serif" },
      animationDuration: 650, animationDurationUpdate: 500, ...option }, { replaceMerge: ["series"] });
  }, [option]);
  return <div ref={ref} className="graphe" style={{ height: h, width: "100%" }} />;
}
const infobulle = { backgroundColor: "#0D1850", borderColor: "#2BB8F0", textStyle: { color: C.texte, fontSize: 12 } };
const axe = (extra = {}) => ({ axisLine: { lineStyle: { color: C.trait } },
  axisLabel: { color: C.doux, ...(extra.type === "value" ? { formatter: v => v.toLocaleString(LOC) } : {}) },
  splitLine: { lineStyle: { color: C.trait } }, nameTextStyle: { color: C.doux }, ...extra });

function Nombre({ v, f }) {
  const [x, set] = useState(v), de = useRef(v);
  useEffect(() => {
    const a = de.current, t0 = performance.now(); let id;
    const pas = t => { const k = Math.min(1, (t - t0) / 450), y = a + (v - a) * (1 - Math.pow(1 - k, 3));
      de.current = y; set(y); if (k < 1) id = requestAnimationFrame(pas); };
    id = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(id);
  }, [v]);
  return <>{f(x)}</>;
}
function Panneau({ titre, children, className = "", droite }) {
  const [plein, setPlein] = useState(false);
  useEffect(() => {
    if (!plein) return;
    const sortir = e => e.key === "Escape" && setPlein(false);
    addEventListener("keydown", sortir); return () => removeEventListener("keydown", sortir);
  }, [plein]);
  return <section className={"panneau " + className + (plein ? " plein" : "")}>
    {titre && <header className="titre"><span>{titre}</span><span className="actions">{droite}
      <button className="icone" onClick={() => setPlein(!plein)} title={plein ? L("Quitter le plein écran (Échap)", "Exit full screen (Esc)") : L("Plein écran", "Full screen")}>{plein ? "✕" : "⛶"}</button></span></header>}
    {children}
  </section>;
}
const Aide = ({ t }) => t ? <i className="aide" tabIndex={0} data-tip={t}>?</i> : null;
const Kpi = ({ titre, v, f, note, ton, aide }) => (
  <div className="kpi"><small>{titre} <Aide t={aide || EXPLIQUE[titre]} /></small><b><Nombre v={v} f={f} /></b>{note && <em className={ton}>{note}</em>}</div>);
function Curseur({ libelle, valeur, min, max, pas, onChange, texte }) {
  const p = max > min ? 100 * (valeur - min) / (max - min) : 0;
  return <label className="curseur"><span>{libelle}<b>{texte}</b></span>
    <input type="range" min={min} max={max} step={pas} value={valeur} style={{ "--p": p + "%" }}
      onChange={e => onChange(+e.target.value)} /></label>;
}
const Segments = ({ options, valeur, onChange }) => (
  <div className="segments">{options.map(([v, t]) =>
    <button key={v} className={v === valeur ? "actif" : ""} onClick={() => onChange(v)}>{t}</button>)}</div>);
function Table({ colonnes, lignes, onLigne }) {
  const [tri, setTri] = useState(null), [q, setQ] = useState("");
  const texte = (c, v) => c.f ? c.f(v) : v;
  const triees = useMemo(() => {
    const n = q.trim().toLowerCase();
    const l = !n ? lignes : lignes.filter(x => colonnes.some((c, i) => String(x[i]).toLowerCase().includes(n)));
    return !tri ? l : [...l].sort((a, b) => {
      const x = a[tri.i], y = b[tri.i];
      return tri.s * (typeof x === "number" ? x - y : String(x).localeCompare(String(y)));
    });
  }, [lignes, tri, q]);
  const csv = () => exporter(L("tableau.csv", "table.csv"), [colonnes.map(c => c.t), ...triees.map(l => colonnes.map((c, i) =>
    typeof l[i] === "number" ? String(l[i]).replace(".", L(",", ".")) : String(l[i] ?? "")))].map(l => l.join(L(";", ","))).join("\n"));
  return <>
    <div className="outils-table"><input placeholder={L("Filtrer…", "Filter…")} aria-label={L("Filtrer le tableau", "Filter table")} value={q} onChange={e => setQ(e.target.value)} />
      <span className="doux">{triees.length} {L("ligne(s)", "row(s)")}</span><button className="bouton petit" onClick={csv}>⤓ CSV</button></div>
    <div className="defile"><table className="table"><thead><tr>{colonnes.map((c, i) =>
      <th key={i} onClick={() => setTri({ i, s: tri?.i === i ? -tri.s : -1 })}>{c.t}{tri?.i === i ? (tri.s > 0 ? " ▲" : " ▼") : ""}</th>)}
    </tr></thead><tbody>{triees.map((l, k) => <tr key={k} className={onLigne ? "cliquable" : ""} onClick={() => onLigne?.(l)}>
      {colonnes.map((c, i) => <td key={i}>{texte(c, l[i])}</td>)}</tr>)}</tbody></table></div>
  </>;
}
function exporter(nom, contenu) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + contenu], { type: "text/plain;charset=utf-8" }));
  a.download = nom; a.click(); URL.revokeObjectURL(a.href);
}

/* ---------- plateforme ---------- */
const TITRES = { pd_max: L("PD maximale acceptée", "Maximum PD accepted"), fico_min: L("Score FICO minimal", "Minimum FICO score"),
  dti_max: L("Taux d'endettement maximal", "Maximum debt-to-income"), montant_max: L("Montant maximal", "Maximum amount") };
const libelle = (c, v) => c === "pd_max" ? (v >= 1 ? L("Sans limite", "No limit") : nf(100 * v, 0) + PC)
  : c === "fico_min" ? (v === 0 ? L("Sans limite", "No limit") : v)
  : c === "dti_max" ? (v >= 1000 ? L("Sans limite", "No limit") : v + " %") : (v >= 50000 ? L("Sans limite", "No limit") : usd(v, 0));
const OUVERTE = { pd_max: 1, fico_min: 0, dti_max: 1000, montant_max: 50000, sans_pe: 0 };
const STRATEGIES = { Prudente: { ...OUVERTE, pd_max: .12, fico_min: 680, dti_max: 25, sans_pe: 1 },
  "Équilibrée": { ...OUVERTE, pd_max: .18 }, Croissance: { ...OUVERTE, pd_max: .30 } };
const MESURES = [[L("Exposition (M$)", "Exposure ($M)"), "exposition", 1, 1e6, 1], [L("Prêts", "Loans"), "prets", 1, 1, 0],
  [L("Provision (M$)", "Provision ($M)"), "provision", -1, 1e6, 1], [L("Couverture (%)", "Coverage (%)"), "couverture", -1, 1, 2],
  [L("PD moyenne (%)", "Average PD (%)"), "pd_moy", -1, 1, 2], [L("Taux d'intérêt (%)", "Interest rate (%)"), "taux", 1, 1, 2],
  [L("Score FICO moyen", "Average FICO score"), "fico", 1, 1, 0], [L("Endettement (%)", "Debt-to-income (%)"), "dti", -1, 1, 1],
  [L("Montant moyen ($)", "Average amount ($)"), "montant", 0, 1, 0], [L("Stage 3 (% expo)", "Stage 3 (% exposure)"), "stage3", -1, 1, 2],
  [L("Risque du top 10 % (%)", "Top 10% risk share (%)"), "top10", -1, 1, 1]];
const AXES = { couverture: L("Couverture (%)", "Coverage (%)"), taux: L("Taux d'intérêt moyen (%)", "Average interest rate (%)"), conservee: L("Exposition conservée (%)", "Exposure kept (%)"), prov: L("Provision (M$)", "Provision ($M)") };

function anneau(liste, ordre, total, dim) {
  const garde = liste.filter(s => ordre.includes(s.segment));
  const autres = liste.filter(s => !ordre.includes(s.segment)).reduce((a, s) => a + s.expo, 0);
  const data = ordre.map((n, i) => ({ name: nomSeg(dim, n), value: garde.find(s => s.segment === n)?.expo || 0, itemStyle: { color: PALETTE[i] } }));
  if (autres > 0) data.push({ name: L("Autres", "Others"), value: autres, itemStyle: { color: PALETTE[6] } });
  return { tooltip: { ...infobulle, formatter: p => `${p.name}<br/><b>${M(p.value)}</b> · ${nf(p.percent)}${PC}` },
    legend: { bottom: 0, textStyle: { color: C.doux }, icon: "circle", itemWidth: 9 },
    title: { text: M(total, 0), left: "center", top: "34%", textStyle: { color: C.texte, fontSize: 19 } },
    series: [{ type: "pie", radius: ["54%", "76%"], center: ["50%", "40%"], label: { show: false }, data,
      itemStyle: { borderColor: C.fond, borderWidth: 2 }, emphasis: { scaleSize: 7 } }] };
}

function Plateforme({ init, etat, setEtat }) {
  const { choix, strategie } = etat;
  const [dim, setDim] = useState("grade");
  const [onglet, setOnglet] = useState("explorer");
  const [axes, setAxes] = useState(["couverture", "taux"]);
  const [mini, setMini] = useState(70);
  const [regroupe, setRegroupe] = useState("grade");
  const charger = (c, s = "perso") => setEtat({ choix: { ...c }, strategie: s });
  const url = "/api/politique?" + new URLSearchParams(choix);
  const { data, charge, erreur } = useDonnees(url, 60);
  const raison = useDonnees("/api/pourquoi?" + new URLSearchParams(choix), 250).data;
  const garde = useRef(null);
  if (data && !data.vide) garde.current = data;
  const A = init.actuel, B = garde.current || A;
  const a = A.profil, b = B.profil;

  const cube = useMemo(() => init.cube.lignes.map(l => Object.fromEntries(init.cube.cols.map((c, i) => [c, l[i]]))), [init]);
  const point = useMemo(() => cube.find(p => Object.keys(OUVERTE).every(k => p[k] === choix[k])), [cube, choix]);
  const ordre = useMemo(() => [...A.dims[dim]].sort((x, y) => y.expo - x.expo).slice(0, dim === "grade" ? 7 : 6).map(s => s.segment).sort(), [dim]);

  const nuage = useMemo(() => ({
    tooltip: { ...infobulle, formatter: p => { const d = p.data.p; return d ? Object.keys(TITRES).map(k => `${TITRES[k]} : <b>${libelle(k, d[k])}</b>`).join("<br/>")
      + `<br/>${L("Couverture", "Coverage")} : ${nf(d.couverture, 2)}${PC}<br/>${L("Taux", "Rate")} : ${nf(d.taux, 2)}${PC}<br/>${L("Conservé", "Kept")} : ${nf(d.conservee)}${PC}` : p.seriesName; } },
    grid: { left: 55, right: 110, top: 30, bottom: 45 },
    xAxis: axe({ type: "value", scale: true, name: AXES[axes[0]], nameLocation: "middle", nameGap: 28 }),
    yAxis: axe({ type: "value", scale: true, name: AXES[axes[1]] }),
    visualMap: { type: "continuous", min: 0, max: 100, dimension: 2, seriesIndex: 0, right: 0, top: "middle", text: ["100 %", "0 %"],
      textStyle: { color: C.doux }, inRange: { color: ["#3B1F6B", "#2B6CB0", "#21A89A", "#B5DE2B", "#FFF275"] } },
    dataZoom: [{ type: "inside", xAxisIndex: 0 }, { type: "inside", yAxisIndex: 0 }],
    series: [
      { type: "scatter", name: L("Politiques", "Policies"), symbolSize: 7, itemStyle: { opacity: .65 }, data: cube.map(p => ({ value: [p[axes[0]], p[axes[1]], p.conservee], p })) },
      ...[[L("Actuel", "Current"), { couverture: a.couverture, taux: a.taux, conservee: 100, prov: a.provision / 1e6 }, C.orange],
        [L("Alternative", "Alternative"), point, C.rouge]].filter(s => s[1]).map(([name, p, color]) => (
        { type: color === C.rouge ? "effectScatter" : "scatter", name, symbol: "diamond", symbolSize: 20, z: 5,
          rippleEffect: { scale: 3, brushType: "stroke" }, itemStyle: { color, borderColor: "#fff", borderWidth: 2 },
          label: { show: true, formatter: name, position: "top", color: C.texte }, data: [{ value: [p[axes[0]], p[axes[1]]] }] })),
    ],
  }), [cube, axes, point]);

  const lignesPos = useMemo(() => {
    const x = A.dims[regroupe], y = B.dims[regroupe];
    const te = s => s.reduce((t, v) => t + v.expo, 0), tp = s => s.reduce((t, v) => t + v.prov, 0);
    const [xe, xp, ye, yp] = [te(x), tp(x), te(y), tp(y)];
    return x.map((s, i) => [nomSeg(regroupe, s.segment), s.expo / 1e6, 100 * s.expo / xe, s.prov / 1e6, 100 * s.prov / xp,
      y[i].expo / 1e6, 100 * y[i].expo / ye, y[i].prov / 1e6, 100 * y[i].prov / yp, (y[i].prov - s.prov) / 1e6]);
  }, [regroupe, B]);
  const colsPos = (LANG === "en" ? ["Segment", "Current exp. ($M)", "weight %", "provision ($M)", "risk %", "Alt. exp. ($M)", "weight %", "provision ($M)", "risk %", "Provision change ($M)"]
    : ["Segment", "Actuel expo (M$)", "poids %", "provision (M$)", "risque %", "Alt. expo (M$)", "poids %", "provision (M$)", "risque %", "Écart provision (M$)"]).map((t, i) => ({ t, f: i ? v => nf(v) : null }));

  const meilleures = useMemo(() => cube.filter(p => p.conservee >= mini)
    .sort((x, y) => x.couverture - y.couverture || y.conservee - x.conservee).slice(0, 10), [cube, mini]);

  return <>
    <div className="grille">
      <Panneau className="reglages">
        <h4>{L("Stratégie d'octroi", "Lending strategy")}</h4>
        <Segments valeur={strategie} onChange={s => charger(STRATEGIES[s], s)} options={Object.keys(STRATEGIES).map(s => [s, L(s, { Prudente: "Prudent", "Équilibrée": "Balanced", Croissance: "Growth" }[s])])} />
        <h4>{L("Composition affichée", "Composition shown")}</h4>
        <select value={dim} onChange={e => setDim(e.target.value)}>
          {Object.entries(dims(init)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <header className="titre"><span>{L("Paramètres", "Parameters")}</span></header>
        {Object.entries(TITRES).map(([k, t]) => {
          const s = init.seuils[k], i = s.indexOf(choix[k]);
          return <Curseur key={k} libelle={t} min={0} max={s.length - 1} pas={1} valeur={i} texte={libelle(k, choix[k])}
            onChange={j => charger({ ...choix, [k]: s[j] })} />;
        })}
        <h4>{L("Petites entreprises", "Small businesses")}</h4>
        <Segments valeur={choix.sans_pe} onChange={v => charger({ ...choix, sans_pe: v })} options={[[0, L("Incluses", "Included")], [1, L("Exclues", "Excluded")]]} />
        <button className="bouton" onClick={() => charger(STRATEGIES["Équilibrée"], "Équilibrée")}>↺ {L("Réinitialiser", "Reset")}</button>
      </Panneau>

      <div className={"centre " + (charge ? "calcul" : "")}>
        <div className="deux">
          <Panneau titre={L("Portefeuille actuel", "Current portfolio")}><Chart h={280} option={anneau(A.dims[dim], ordre, a.exposition, dim)} /></Panneau>
          <Panneau titre={L("Portefeuille alternatif", "Alternative portfolio")}><Chart h={280} option={anneau(B.dims[dim], ordre, b.exposition, dim)} /></Panneau>
        </div>
        {AIDE[dim] && <p className="doux">{AIDE[dim]}</p>}
        <Panneau titre={L("Couverture par génération : actuel contre alternative", "Coverage by vintage: current vs alternative")}>
          <Chart h={250} option={{ tooltip: { ...infobulle, trigger: "axis", valueFormatter: v => nf(v, 2) + PC },
            legend: { top: 0, textStyle: { color: C.doux } }, grid: { left: 45, right: 15, top: 34, bottom: 28 },
            xAxis: axe({ type: "category", data: A.generations.map(g => g.t), boundaryGap: false }),
            yAxis: axe({ type: "value", axisLabel: { color: C.doux, formatter: "{value} %" } }),
            series: [[L("Actuel", "Current"), A, C.bleu], [L("Alternative", "Alternative"), B, C.vert]].map(([name, d, color]) => ({ name, type: "line", smooth: true,
              symbolSize: 7, color, lineStyle: { width: 3, shadowColor: color, shadowBlur: 9 }, areaStyle: { opacity: .1 },
              data: d.generations.map(g => g.couverture) })) }} />
        </Panneau>
      </div>

      <div className="mesures-col">
        {(erreur || data?.vide) && <div className="alerte rouge">{erreur || L("Aucun prêt ne respecte cette politique.", "No loan meets this policy.")}</div>}
        <Panneau>
          <table className="mesures"><thead><tr><th>{L("Mesure", "Measure")}</th><th>{L("Actuel", "Current")}</th><th>{L("Altern.", "Alt.")}</th><th /></tr></thead><tbody>
            {MESURES.map(([t, k, sens, u, d]) => {
              const x = a[k] / u, y = b[k] / u, egal = sens === 0 || nf(x, d) === nf(y, d), bien = (y - x) * sens > 0;
              const ton = egal ? "neutre" : bien ? "bien" : "mal";
              return <tr key={k}><td>{t} <Aide t={EXPLIQUE[t]} /></td><td>{nf(x, d)}</td>
                <td className={ton}><Nombre v={y} f={v => nf(v, d)} /></td><td className={ton}>{egal ? "·" : bien ? "✔" : "✘"}</td></tr>;
            })}
          </tbody></table>
        </Panneau>
        <Panneau titre={L("Messages", "Messages")}>
          <p className="msg">{L("Volume abandonné : ", "Volume given up: ")}<b>{M(a.exposition - b.exposition)}</b> ({nf(100 * (1 - b.exposition / a.exposition))}{PC} {L("de l'exposition", "of exposure")}).</p>
          <p className="msg">{L("Provision évitée : ", "Provision avoided: ")}<b>{M(a.provision - b.provision)}</b>.</p>
          <p className="msg">{L("Analyse rétrospective sur prêts accordés : ce n'est pas une prévision.", "Retrospective analysis on accepted loans: this is not a forecast.")}</p>
          <p className="msg">{L("Taux d'intérêt brut : ni coût de refinancement ni coût d'exploitation.", "Gross interest rate: no funding or operating costs deducted.")}</p>
        </Panneau>
      </div>
    </div>

    <Panneau titre={L("Pourquoi ce résultat", "Why this result")}>
      {raison ? raison.phrases.map(p => <p className="msg" key={p}>{p}</p>) : <p className="doux">{L("Analyse en cours…", "Analysing…")}</p>}
    </Panneau>

    <Panneau>
      <Segments valeur={onglet} onChange={setOnglet} options={[["explorer", L("Explorer les politiques", "Explore policies")], ["positions", "Positions"], ["meilleures", L("Meilleures politiques", "Best policies")]]} />
      {onglet === "explorer" && <>
        <div className="ligne">
          {[0, 1].map(i => <select key={i} value={axes[i]} onChange={e => setAxes(axes.map((v, j) => j === i ? e.target.value : v))}>
            {Object.entries(AXES).map(([k, v]) => <option key={k} value={k}>{(i ? "Vertical : " : L("Horizontal : ", "Horizontal: ")) + v}</option>)}</select>)}
          <span className="doux">{nf(cube.length, 0)} {L("politiques. Cliquez sur un point pour le charger, molette pour zoomer.", "policies. Click a point to load it, scroll to zoom.")}</span>
        </div>
        <Chart h={430} option={nuage} onClick={p => p.data.p && charger(Object.fromEntries(Object.keys(OUVERTE).map(k => [k, p.data.p[k]])))} />
      </>}
      {onglet === "positions" && <>
        <div className="ligne">
          <select value={regroupe} onChange={e => setRegroupe(e.target.value)}>{Object.entries(dims(init)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <Table colonnes={colsPos} lignes={lignesPos} />
      </>}
      {onglet === "meilleures" && <>
        <div className="ligne large"><Curseur libelle={L("Exposition à conserver au minimum", "Minimum exposure to keep")} min={10} max={100} pas={5} valeur={mini} texte={mini + " %"} onChange={setMini} /></div>
        <p className="doux">{L("Cliquez sur une ligne pour charger la politique.", "Click a row to load the policy.")}</p>
        <Table onLigne={l => charger(l[l.length - 1])}
          colonnes={[...Object.entries(TITRES).map(([k, t]) => ({ t, f: v => libelle(k, v) })), { t: L("Petites entreprises", "Small businesses"), f: v => v ? L("Exclues", "Excluded") : L("Incluses", "Included") },
            ...[L("Couverture %", "Coverage %"), L("Taux moyen %", "Avg rate %"), L("Conservé %", "Kept %")].map(t => ({ t, f: v => nf(v, 2) }))]}
          lignes={meilleures.map(p => [p.pd_max, p.fico_min, p.dti_max, p.montant_max, p.sans_pe, p.couverture, p.taux, p.conservee,
            Object.fromEntries(Object.keys(OUVERTE).map(k => [k, p[k]]))])} />
      </>}
    </Panneau>
  </>;
}

/* ---------- autres pages ---------- */
const ponderee = sc => sc.reduce((t, s) => t + s.ecl * s.poids, 0) / sc.reduce((t, s) => t + s.poids, 0);

function barresH(noms, valeurs, couleurs, f = v => nf(v, 2)) {
  return { tooltip: { ...infobulle, formatter: p => `${p.name} : <b>${f(p.value)}</b>` }, grid: { left: 24, right: 30, top: 5, bottom: 20, containLabel: true },
    xAxis: axe({ type: "value" }), yAxis: axe({ type: "category", data: noms, inverse: true }),
    series: [{ type: "bar", data: valeurs.map((v, i) => ({ value: v, itemStyle: { color: couleurs(v, i), borderRadius: 4 } })) }] };
}
function colonnesV(noms, valeurs, couleurs, f = v => nf(v)) {
  return { tooltip: { ...infobulle, formatter: p => `${p.name} : <b>${f(p.value)}</b>` }, grid: { left: 10, right: 10, top: 25, bottom: 5, containLabel: true },
    xAxis: axe({ type: "category", data: noms }), yAxis: axe({ type: "value", axisLabel: { color: C.doux, formatter: v => nf(v, 0) } }),
    series: [{ type: "bar", barMaxWidth: 90, label: { show: true, position: "top", color: C.texte, formatter: p => f(p.value) },
      data: valeurs.map((v, i) => ({ value: v, itemStyle: { color: couleurs(v, i), borderRadius: [6, 6, 0, 0] } })) }] };
}
const TONS = [C.vert, C.bleu, C.orange, C.rouge];

function Comite({ init }) {
  const a = init.actuel.profil, sc = init.scenarios, pond = ponderee(sc), central = a.provision / 1e6;
  const severe = sc[sc.length - 1].ecl, top10 = a.top10;
  const stages = init.actuel.dims.stage, s3 = stages.find(s => s.segment === "3") || { expo: 0, prov: 0 };
  const pire = [...init.actuel.dims.purpose].filter(s => s.prets >= 500).sort((x, y) => y.prov / y.expo - x.prov / x.expo)[0];
  const points = [L(`Concentration : 10 % des prêts portent ${nf(top10, 0)}${PC} de la provision.`, `Concentration: 10% of loans carry ${nf(top10, 0)}% of the provision.`),
    L(`Défauts : le stage 3 représente ${nf(100 * s3.expo / a.exposition)}${PC} de l'exposition mais ${nf(100 * s3.prov / a.provision, 0)}${PC} de la provision.`, `Defaults: stage 3 is ${nf(100 * s3.expo / a.exposition)}% of exposure but ${nf(100 * s3.prov / a.provision, 0)}% of the provision.`),
    L("Modèle : au test 2015, la PD est sous-estimée (13,45 % prédite, 14,89 % observée). La provision est probablement optimiste sur les profils risqués.", "Model: on the 2015 test, PD is underestimated (13.45% predicted, 14.89% observed). The provision is probably optimistic for risky profiles."),
    ...(pire ? [L(`Segment le plus couvert : ${nomSeg("purpose", pire.segment)}, ${nf(100 * pire.prov / pire.expo)}${PC} de couverture.`, `Most covered segment: ${nomSeg("purpose", pire.segment)}, ${nf(100 * pire.prov / pire.expo)}% coverage.`)] : [])];
  const parts = init.actuel.dims.purpose.map(s => s.expo / a.exposition);
  const hhi = parts.reduce((t, x) => t + x * x, 0);
  points.push(L(`Concentration par objet : indice HHI de ${nf(hhi, 2)} (${nf(1 / hhi)} segments équivalents).`, `Concentration by purpose: HHI of ${nf(hhi, 2)} (${nf(1 / hhi)} equivalent segments).`));
  const note = () => exporter(L("note_comite_risques.md", "risk_committee_note.md"), [L("# Note au comité des risques, arrêté du 31/12/2018", "# Risk committee note, reporting date 31/12/2018"), "",
    `- ${L("Exposition", "Exposure")} : ${M(a.exposition)}`, `- ${L("Provision centrale", "Baseline provision")} : ${M(a.provision)}`, `- ${L("Provision pondérée", "Weighted provision")} : ${nf(pond)}${MD}`,
    `- ${L("Scénario sévère", "Severe scenario")} : ${nf(severe)}${MD}`, "", L("## Points d'attention", "## Points of attention"), "", ...points.map(p => "- " + p), "",
    L("Document produit à partir d'un projet d'étude sur données publiques.", "Produced from a study project on public data.")].join("\n"));
  return <>
    <div className="kpis">
      <Kpi titre={L("Exposition", "Exposure")} v={a.exposition / 1e6} f={v => mm(v)} />
      <Kpi titre={L("Provision centrale", "Baseline provision")} v={central} f={v => mm(v)} />
      <Kpi titre={L("Provision pondérée", "Weighted provision")} v={pond} f={v => mm(v)} note={signe(pond - central) + MD} ton="mal" />
      <Kpi titre={L("Couverture centrale", "Baseline coverage")} v={a.couverture} f={v => nf(v, 2) + PC} />
      <Kpi titre={L("Scénario sévère", "Severe scenario")} v={severe} f={v => mm(v)} note={signe(100 * (severe / central - 1), 0) + " %"} ton="mal" />
    </div>
    <Panneau titre={L("Points d'attention", "Points of attention")} droite={<button className="bouton petit" onClick={note}>⤓ {L("Note au comité", "Committee note")}</button>}>
      {points.map(p => <p className="msg" key={p}>{p}</p>)}</Panneau>
    <div className="deux">
      <Panneau titre={L("Exposition et provision par stage", "Exposure and provision by stage")}>
        <Chart option={{ tooltip: { ...infobulle, valueFormatter: v => nf(v) + PC }, legend: { bottom: 0, textStyle: { color: C.doux } },
          grid: { left: 10, right: 20, top: 5, bottom: 35, containLabel: true }, xAxis: axe({ type: "value", max: 100 }),
          yAxis: axe({ type: "category", data: ["Provision", L("Exposition", "Exposure")] }),
          series: stages.map((s, i) => ({ name: "Stage " + s.segment, type: "bar", stack: "t", color: [C.bleu, C.orange, C.rouge][i],
            data: [100 * s.prov / a.provision, 100 * s.expo / a.exposition] })) }} /></Panneau>
      <Panneau titre={L("Courbe de concentration", "Concentration curve")}>
        <Chart option={{ tooltip: { ...infobulle, trigger: "axis" }, grid: { left: 45, right: 20, top: 25, bottom: 45 },
          xAxis: axe({ type: "value", max: 100, name: L("% des prêts, du plus au moins provisionné", "% of loans, most to least provisioned"), nameLocation: "middle", nameGap: 28 }),
          yAxis: axe({ type: "value", max: 100, name: L("% provision", "% of provision") }),
          series: [{ type: "line", smooth: true, symbol: "none", color: C.cyan, areaStyle: { opacity: .3 }, data: init.lorenz.map(p => [+(100 * p[0]).toFixed(1), +(100 * p[1]).toFixed(1)]) },
            { type: "line", symbol: "none", color: C.doux, lineStyle: { type: "dashed" }, data: [[0, 0], [100, 100]] }] }} /></Panneau>
    </div>
  </>;
}

function Portefeuille({ init }) {
  const [dim, setDim] = useState("purpose"), [seuil, setSeuil] = useState(500);
  const moyenne = init.actuel.profil.couverture;
  const pourquoi = useDonnees(`/api/segments?dim=${dim}`).data;
  const t = init.actuel.dims[dim].filter(s => s.prets >= seuil && s.expo > 0)
    .map(s => [nomSeg(dim, s.segment), s.prets, s.expo / 1e6, s.prov / 1e6, 100 * s.prov / s.expo]).sort((x, y) => y[4] - x[4]);
  const objets = [...new Set(init.chaleur.map(c => c[0]))], grades = [...new Set(init.chaleur.map(c => c[1]))].sort();
  const gen = init.actuel.generations;
  return <>
    <Panneau titre={L("Couverture par segment (rouge : au-dessus de la moyenne)", "Coverage by segment (red: above average)")}>
      {AIDE[dim] && <p className="doux">{AIDE[dim]}</p>}
      <div className="ligne">
        <Segments valeur={dim} onChange={setDim} options={Object.entries(dims(init))} />
        <select value={seuil} onChange={e => setSeuil(+e.target.value)}>{[0, 100, 500, 1000, 5000].map(v => <option key={v} value={v}>{L(`Au moins ${v} prêts`, `At least ${v} loans`)}</option>)}</select>
      </div>
      <Chart h={Math.max(220, 30 * t.length)} option={barresH(t.map(l => l[0]), t.map(l => +l[4].toFixed(2)), v => v > moyenne ? C.rouge : C.bleu, v => nf(v, 2) + PC)} />
      <Table colonnes={["Segment", L("Prêts", "Loans"), L("Exposition (M$)", "Exposure ($M)"), L("Provision (M$)", "Provision ($M)"), L("Couverture (%)", "Coverage (%)")].map((x, i) => ({ t: x, f: i ? v => nf(v, i === 1 ? 0 : i === 4 ? 2 : 1) : null }))} lignes={t} />
    </Panneau>
    <Panneau titre={L("Pourquoi ces écarts entre segments", "Why segments differ")}>
      {!pourquoi ? <p className="doux">{L("Analyse en cours…", "Analysing…")}</p> : <>
        <Chart h={Math.max(220, 32 * pourquoi.length)} option={{ tooltip: { ...infobulle, trigger: "axis", valueFormatter: v => signe(v, 2) + " pt" },
          legend: { top: 0, textStyle: { color: C.doux } }, grid: { left: 24, right: 20, top: 30, bottom: 25, containLabel: true },
          xAxis: axe({ type: "value" }), yAxis: axe({ type: "category", inverse: true, data: pourquoi.map(s => nomSeg(dim, s.segment)) }),
          series: [[L("Répartition par stage", "Stage mix"), "stage", C.orange], [L("Risque à stage égal", "Risk within stage"), "risque", C.cyan]].map(([name, k, color]) =>
            ({ name, type: "bar", stack: "e", color, data: pourquoi.map(s => s[k]) })) }} />
        {pourquoi.map(s => <p key={s.segment} className={"msg " + (s.ecart > 0 ? "haut" : "bas")}><b>{nomSeg(dim, s.segment)}.</b> {s.texte}</p>)}
      </>}
    </Panneau>
    <Panneau titre={L("Carte de chaleur : grade et objet du prêt", "Heatmap: grade and loan purpose")}>
      <Chart h={340} option={{ tooltip: { ...infobulle, formatter: p => `Grade ${grades[p.value[1]]} · ${nomSeg("purpose", objets[p.value[0]])}<br/><b>${nf(p.value[2])}${PC}</b>` },
        grid: { left: 10, right: 20, top: 5, bottom: 55, containLabel: true }, xAxis: axe({ type: "category", data: objets.map(o => nomSeg("purpose", o)) }), yAxis: axe({ type: "category", data: grades.map(g => "Grade " + g), inverse: true }),
        visualMap: { min: 0, max: Math.max(...init.chaleur.map(c => c[2])), calculable: true, orient: "horizontal", left: "center", bottom: 0, textStyle: { color: C.doux },
          inRange: { color: ["#122066", "#7B2D8E", "#E0533D", "#FFF275"] } },
        series: [{ type: "heatmap", data: init.chaleur.map(c => [objets.indexOf(c[0]), grades.indexOf(c[1]), c[2]]), itemStyle: { borderColor: C.fond, borderWidth: 2 } }] }} />
    </Panneau>
    <Panneau titre={L("Couverture par trimestre d'émission", "Coverage by issue quarter")}>
      <Chart h={240} option={{ tooltip: { ...infobulle, trigger: "axis" }, grid: { left: 45, right: 15, top: 15, bottom: 28 },
        xAxis: axe({ type: "category", data: gen.map(g => g.t) }), yAxis: axe({ type: "value" }),
        series: [{ type: "line", smooth: true, color: C.cyan, areaStyle: { opacity: .15 }, data: gen.map(g => g.couverture) }] }} />
      <p className="doux">{L("Les générations anciennes sont presque remboursées : les prêts encore ouverts y sont surtout ceux en difficulté, d'où leur couverture élevée.", "Older vintages are almost repaid: the loans still open are mostly the troubled ones, hence their high coverage.")}</p>
    </Panneau>
  </>;
}

function Stress({ init }) {
  const base = init.scenarios;
  const [poids, setPoids] = useState(base.map(s => Math.round(s.poids))), [lgd, setLgd] = useState(Math.round(1000 * init.lgd) / 10);
  const total = poids.reduce((a, b) => a + b, 0), facteur = lgd / (100 * init.lgd);
  const res = total ? base.reduce((t, s, i) => t + s.ecl * poids[i], 0) / total * facteur : 0;
  const ref = ponderee(base), expo = init.actuel.profil.exposition / 1e6;
  const [histo, setHisto] = useState(() => lireStock("simulations"));
  const enregistrer = h => { setHisto(h); ecrireStock("simulations", h); };
  return <>
    <div className="kpis">
      <Kpi titre={L("Provision pondérée simulée", "Simulated weighted provision")} v={res} f={v => total ? mm(v) : "–"} note={total ? signe(res - ref) + L(" M$ par rapport à la base", " $M vs base") : L("Au moins un poids doit être positif", "At least one weight must be positive")} ton={res > ref ? "mal" : "bien"} />
      <Kpi titre={L("Couverture simulée", "Simulated coverage")} v={100 * res / expo} f={v => total ? nf(v, 2) + PC : "–"} />
      <Kpi titre={L("Total des poids saisis", "Total of entered weights")} v={total} f={v => nf(v, 0) + PC} note={total !== 100 ? L("ramenés à 100 % pour le calcul", "rescaled to 100% for the calculation") : ""} />
    </div>
    <div className="deux inegal">
      <Panneau titre={L("Hypothèses", "Assumptions")}>
        {base.map((s, i) => <Curseur key={s.nom} libelle={`${L("Poids", "Weight")} ${nomSc(s.nom)}`} min={0} max={100} pas={1} valeur={poids[i]} texte={poids[i] + " %"}
          onChange={v => setPoids(poids.map((p, j) => j === i ? v : p))} />)}
        <Curseur libelle={L("Perte en cas de défaut (LGD)", "Loss given default (LGD)")} min={50} max={100} pas={0.5} valeur={lgd} texte={nf(lgd) + PC} onChange={setLgd} />
        <p className="doux">{L("IFRS 9 demande une perte pondérée par les probabilités (§ 5.5.17). L'effet de la LGD est supposé proportionnel.", "IFRS 9 requires a probability-weighted loss (§ 5.5.17). The effect of LGD is assumed proportional.")}</p>
      </Panneau>
      <Panneau titre={L("Provision par scénario (M$), ligne : pondérée", "Provision by scenario ($M), line: weighted")}>
        <Chart h={380} option={(() => { const o = colonnesV(base.map(s => nomSc(s.nom)), base.map(s => +(s.ecl * facteur).toFixed(1)), (v, i) => TONS[i]);
          o.series[0].markLine = { symbol: "none", data: [{ yAxis: +res.toFixed(1) }], lineStyle: { color: C.jaune, type: "dashed", width: 2 }, label: { color: C.jaune, formatter: "{c}" } }; return o; })()} />
      </Panneau>
    </div>
    <Sensibilite init={init} />
    <Panneau titre={L("Simulations enregistrées", "Saved simulations")} droite={<button className="bouton petit" disabled={!total}
      onClick={() => enregistrer([...histo, { n: (histo.at(-1)?.n || 0) + 1, poids, lgd, res }].slice(-20))}>+ {L("Enregistrer", "Save")}</button>}>
      {histo.length === 0 ? <p className="doux">{L("Enregistrez vos réglages pour les comparer. Ils restent dans ce navigateur.", "Save your settings to compare them. They stay in this browser.")}</p> : <>
        <Table colonnes={["N°", ...base.map(s => L("Poids ", "Weight ") + nomSc(s.nom)), "LGD (%)", L("Provision (M$)", "Provision ($M)")].map((t, i) => ({ t, f: i ? v => nf(v) : null }))}
          lignes={histo.map(h => [h.n, ...h.poids, h.lgd, h.res])} />
        <button className="bouton petit" onClick={() => enregistrer([])}>{L("Effacer", "Clear")}</button></>}
    </Panneau>
  </>;
}

function Sensibilite({ init }) {
  const [choc, setChoc] = useState(10);
  const st = Object.fromEntries(init.actuel.dims.stage.map(s => [s.segment, s.prov / 1e6]));
  const total = init.actuel.profil.provision / 1e6, sain = (st["1"] || 0) + (st["2"] || 0);
  const k = choc / 100;
  const effets = [["LGD", total * k], ["EAD", total * k], [L("PD (stages 1 et 2)", "PD (stages 1 and 2)"), sain * k]];
  return <Panneau titre={L("Analyse de sensibilité : effet sur la provision (M$)", "Sensitivity analysis: effect on the provision ($M)")}>
    <div className="ligne large"><Curseur libelle={L("Choc appliqué à chaque paramètre", "Shock applied to each parameter")} min={5} max={50} pas={5} valeur={choc} texte={"± " + choc + " %"} onChange={setChoc} /></div>
    <Chart h={220} option={{ tooltip: { ...infobulle, trigger: "axis", valueFormatter: v => signe(v) + MD }, grid: { left: 24, right: 30, top: 5, bottom: 20, containLabel: true },
      xAxis: axe({ type: "value" }), yAxis: axe({ type: "category", data: effets.map(e => e[0]), inverse: true }),
      series: [[-1, L("Baisse", "Decrease"), C.vert], [1, L("Hausse", "Increase"), C.rouge]].map(([sens, name, color]) => ({ name, type: "bar", stack: "s", color, data: effets.map(e => +(sens * e[1]).toFixed(2)) })) }} />
    <p className="doux">{L("Approximation linéaire : la PD n'a pas d'effet sur le stage 3, déjà en défaut.", "Linear approximation: PD has no effect on stage 3, already in default.")}</p>
  </Panneau>;
}
function lireStock(cle) { try { return JSON.parse(localStorage.getItem(cle)) || []; } catch { return []; } }
function ecrireStock(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage indisponible */ } }

function ChoixPret({ stage, setStage, id, setId }) {
  const { data } = useDonnees(`/api/prets?stage=${stage}`);
  const [saisie, setSaisie] = useState("");
  useEffect(() => { if (data?.length && id == null) setId(data[0].id); }, [data]);
  return <div className="ligne">
    {setStage && <Segments valeur={stage} onChange={s => { setSaisie(""); setId(null); setStage(s); }} options={[[1, "Stage 1"], [2, "Stage 2"], [3, "Stage 3"]]} />}
    <select value={id ?? ""} onChange={e => { setSaisie(""); setId(+e.target.value); }}>
      {(data || []).map(p => <option key={p.id} value={p.id}>{L("Prêt", "Loan")} {p.id} · provision {usd(p.provision, 0)}</option>)}
      {id && !(data || []).some(p => p.id === id) && <option value={id}>{L("Prêt", "Loan")} {id}</option>}
    </select>
    <form onSubmit={e => { e.preventDefault(); if (/^\d+$/.test(saisie.trim())) setId(+saisie); }}>
      <input placeholder={L("Autre identifiant puis Entrée", "Another ID, then Enter")} value={saisie} onChange={e => setSaisie(e.target.value)} /></form>
  </div>;
}

function Raisons({ liste, ton, vide }) {
  if (!liste.length) return <p className="doux">{vide}</p>;
  return liste.map(f => <div key={f.titre} className={"raison r-" + ton}>
    <div><b>{f.titre}</b><em>{nf(f.poids, 0)}{PC} {L("du score", "of score")}</em></div>
    <div className="jauge"><i style={{ width: Math.min(100, f.poids * 2) + "%" }} /></div>
    <p>{f.texte}</p></div>);
}
function Diagnostic({ d }) {
  const x = d.diagnostic;
  const fiche = () => exporter(L(`fiche_pret_${d.fiche.id}.md`, `loan_${d.fiche.id}_report.md`), [L(`# Fiche de risque, prêt ${d.fiche.id}`, `# Risk report, loan ${d.fiche.id}`), "", x.resume.texte, "",
    L("## Ce qui augmente le risque", "## What increases the risk"), ...x.aggravants.map(f => `- ${f.titre} (${nf(f.poids, 0)}${PC} ${L("du score", "of score")}). ${f.texte}`), "",
    L("## Ce qui le réduit", "## What reduces it"), ...x.attenuants.map(f => `- ${f.titre} (${nf(f.poids, 0)}${PC} ${L("du score", "of score")}). ${f.texte}`), "",
    L("## Pourquoi cette provision", "## Why this provision"), ...x.provision.map(p => "- " + p), "",
    L("## Précautions", "## Caveats"), ...x.limites.map(p => "- " + p), "", L("Projet d'étude sur données publiques : ce n'est pas une décision de crédit.", "Study project on public data: this is not a credit decision.")].join("\n"));
  return <>
    <Panneau titre={L("Diagnostic : pourquoi ce résultat", "Diagnosis: why this result")} droite={<button className="bouton petit" onClick={fiche}>⤓ {L("Fiche", "Report")}</button>}>
      <p className={"verdict " + x.resume.ton}>{x.resume.texte}</p>
      <div className="deux">
        <div><h4>{L("Ce qui augmente le risque", "What increases the risk")}</h4><Raisons liste={x.aggravants} ton="mal" vide={L("Aucun facteur notable.", "No notable factor.")} /></div>
        <div><h4>{L("Ce qui le réduit", "What reduces it")}</h4><Raisons liste={x.attenuants} ton="bien" vide={L("Aucun facteur notable.", "No notable factor.")} /></div>
      </div>
    </Panneau>
    <div className="deux">
      <Panneau titre={L("Pourquoi ce montant de provision", "Why this provision amount")}>{x.provision.map(p => <p className="msg" key={p}>{p}</p>)}</Panneau>
      <Panneau titre={L("Ce qui ferait baisser la PD selon le modèle", "What would lower the PD, according to the model")}>
        {x.leviers.pistes.length ? <>
          {x.leviers.pistes.map(p => <p className="msg" key={p.texte}>{p.texte}{L(" : ", ": ")}PD {L("à", "of")} <b>{nf(p.apres)}{PC}</b> (<span className="bien">−{nf(p.gain)} pt</span>).</p>)}
          {x.leviers.ensemble != null && <p className="msg">{L("Ces changements ensemble : PD à", "All these changes together: PD of")} <b>{nf(x.leviers.ensemble)}{PC}</b>.</p>}
        </> : <p className="doux">{L("Ramener un point faible à la médiane ne change pas sensiblement la PD.", "Bringing a weak point back to the median does not change the PD much.")}</p>}
        <p className="doux">{L("Exercice sur le modèle, pas un conseil à l'emprunteur.", "A model exercise, not advice to the borrower.")}</p>
      </Panneau>
    </div>
    <div className="alerte">{x.limites.map(p => <div key={p}>⚠ {p}</div>)}</div>
  </>;
}

function Pret({ etat }) {
  const [stage, setStage] = useState(1), [id, setId] = useState(etat.pret ?? null);
  const { data: d, erreur } = useDonnees(id ? `/api/pret/${id}` : null);
  useEffect(() => { if (d) setStage(d.fiche.stage); }, [d]);   // l'onglet suit le prêt ouvert
  return <>
    <Panneau><ChoixPret {...{ stage, setStage, id, setId }} /></Panneau>
    {erreur && <div className="alerte rouge">{erreur}</div>}
    {d && <>
      <div className="kpis">
        <Kpi titre="Stage" v={d.fiche.stage} f={v => nf(v, 0)} note={NOMS[d.fiche.statut] || d.fiche.statut} />
        <Kpi titre={L("PD à l'octroi", "PD at origination")} v={100 * d.fiche.pd_a_l_octroi} f={v => nf(v) + PC} />
        <Kpi titre={L("Plus risqué que", "Riskier than")} v={d.rang} f={v => nf(v, 0) + PC} note={L("du portefeuille", "of the portfolio")} />
        <Kpi titre={L("Exposition", "Exposure")} v={d.fiche.exposition} f={v => usd(v, 0)} note={`${L("montant initial", "initial amount")} ${usd(d.fiche.montant_initial, 0)}`} />
        <Kpi titre="Provision" v={d.fiche.provision} f={v => usd(v, 0)} />
      </div>
      {d.diagnostic && <Diagnostic d={d} />}
      <div className="deux inegal large-gauche">
        <Panneau titre={L("Ce qui pèse sur le score (rouge : augmente le risque)", "What drives the score (red: increases risk)")}>
          <Chart h={380} option={barresH(d.facteurs.map(f => `${f.variable} = ${typeof f.valeur === "number" ? +f.valeur.toFixed(2) : NOMS[f.valeur] || f.valeur}`), d.facteurs.map(f => f.contribution), v => v > 0 ? C.rouge : C.vert, v => nf(v, 3))} />
        </Panneau>
        <Panneau titre={L("Provision selon l'économie ($)", "Provision under economic scenarios ($)")}>
          <Chart h={380} option={colonnesV(d.scenarios.map(s => nomSc(s.scenario)), d.scenarios.map(s => s.provision_scenario), (v, i) => TONS[i], v => nf(v, 0))} />
          <p className="doux">{L("Stage 3 : seul le choc de LGD s'applique. Stages 1 et 2 : variation moyenne des prêts non défaillants (approximation).", "Stage 3: only the LGD shock applies. Stages 1 and 2: average change of non-defaulted loans (approximation).")}</p>
        </Panneau>
      </div>
      <Panneau titre={L("Comment la provision est calculée", "How the provision is computed")}>
        <p className="msg"><b>{L("Classement en stage", "Classified as stage")} {d.calcul.stage}</b> ({L("statut", "status")} : {NOMS[d.calcul.statut] || d.calcul.statut}). {d.calcul.regle}</p>
        <div className="flux">
          <span>EAD {usd(d.calcul.ead, 0)}</span><i>×</i><span>LGD {nf(100 * d.calcul.lgd)}{PC}</span><i>×</i>
          <span>{L("PD implicite", "Implied PD")} {nf(d.calcul.pd_implicite)}{PC}</span><i>=</i><span className="fort">ECL {usd(d.calcul.ecl, 0)}</span></div>
        <p className="doux">{L("La PD implicite est déduite de la provision. Elle diffère de la PD à l'octroi : elle tient compte du stage et de l'horizon.", "The implied PD is derived from the provision. It differs from the PD at origination: it reflects the stage and the horizon.")}</p>
      </Panneau>
    </>}
  </>;
}

function Simulateur() {
  const [id, setId] = useState(null), [ch, setCh] = useState({}), [r, setR] = useState(null), [erreur, setErreur] = useState(null);
  const { data: d } = useDonnees(id ? `/api/pret/${id}` : null);
  useEffect(() => { setCh({}); setR(null); }, [id]);
  useEffect(() => {
    if (!id) return;
    const stop = new AbortController();
    const t = setTimeout(() => lire("/api/simuler", { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifiant: id, changements: ch }) }).then(x => { setR(x); setErreur(null); })
      .catch(e => e.name !== "AbortError" && setErreur(e.message)), 70);
    return () => { clearTimeout(t); stop.abort(); };
  }, [id, ch]);
  const changer = (v, x, depart) => setCh(c => { const n = { ...c }; if (x === depart) delete n[v]; else n[v] = x; return n; });
  return <>
    <div className="alerte">{L("Outil d'étude du modèle. Ce n'est pas une décision de crédit.", "A tool for studying the model. This is not a credit decision.")}</div>
    <Panneau><ChoixPret stage={1} id={id} setId={setId} /></Panneau>
    {erreur && <div className="alerte rouge">{erreur}</div>}
    {r?.alerte?.length > 0 && <div className="alerte rouge">{L("Formules non vérifiées", "Unverified formulas")} : {r.alerte.join(", ")}. {L("Ne pas interpréter les changements de revenu ou de montant.", "Do not interpret changes in income or amount.")}</div>}
    {d && r && <div className="deux inegal">
      <Panneau titre={L("Dossier", "Application")} droite={<button className="bouton petit" onClick={() => setCh({})}>↺ {L("Origine", "Original")}</button>}>
        {d.curseurs.map(c => <Curseur key={c.var} libelle={c.libelle} min={c.min} max={c.max} pas="any" valeur={ch[c.var] ?? c.valeur}
          texte={nf(ch[c.var] ?? c.valeur, c.pas < 1 ? 1 : 0)}
          onChange={x => changer(c.var, Math.abs(x - c.valeur) < (c.max - c.min) / 400 ? c.valeur : Math.round(x / c.pas) * c.pas, c.valeur)} />)}
        {d.listes.map(l => <label key={l.var} className="curseur"><span>{l.libelle}</span>
          <select value={ch[l.var] ?? l.valeur} onChange={e => changer(l.var, e.target.value, l.valeur)}>{l.options.map(o => <option key={o} value={o}>{NOMS[o] || o}</option>)}</select></label>)}
      </Panneau>
      <div>
        <Panneau titre={L("Probabilité de défaut simulée", "Simulated probability of default")}>
          <Chart h={260} option={{ series: [{ type: "gauge", splitNumber: 5, min: 0, max: Math.max(50, Math.ceil(r.apres / 10) * 10), startAngle: 210, endAngle: -30,
            progress: { show: true, width: 16, itemStyle: { color: r.apres > r.avant + .05 ? C.rouge : r.apres < r.avant - .05 ? C.vert : C.cyan } },
            axisLine: { lineStyle: { width: 16, color: [[1, "rgba(142,154,192,.2)"]] } }, axisLabel: { color: C.doux, distance: 22 }, splitLine: { show: false }, axisTick: { show: false }, pointer: { show: false },
            detail: { valueAnimation: true, formatter: v => nf(v) + PC, color: C.texte, fontSize: 34, offsetCenter: [0, "5%"] }, data: [{ value: r.apres }] }] }} />
          <div className="kpis">
            <Kpi titre={L("PD d'origine", "Original PD")} v={r.avant} f={v => nf(v) + PC} />
            <Kpi titre={L("Écart", "Change")} v={r.apres - r.avant} f={v => signe(v) + " pts"} ton={r.apres > r.avant ? "mal" : "bien"} />
            <Kpi titre={L("Perte attendue", "Expected loss")} v={r.perte} f={v => usd(v, 0)} note={L("PD × LGD × montant", "PD × LGD × amount")} />
          </div>
        </Panneau>
        <Panneau titre={L("Pourquoi la PD change", "Why the PD changes")}>
          {r.ecarts.length ? <Chart h={260} option={barresH(r.ecarts.map(e => e.variable), r.ecarts.map(e => e.ecart), v => v > 0 ? C.rouge : C.vert, v => nf(v, 3))} />
            : <p className="doux">{L("Modifiez une variable pour voir son effet.", "Change a variable to see its effect.")}</p>}
        </Panneau>
      </div>
    </div>}
  </>;
}

function Validation() {
  const { data } = useDonnees("/api/validation");
  return <>
    <div className="kpis">
      <Kpi titre={L("AUC test 2015", "AUC, 2015 test")} v={.681} f={v => nf(v, 3)} note={L("IC 0,678 à 0,684 · scorecard 0,667", "CI 0.678 to 0.684 · scorecard 0.667")} />
      <Kpi titre="KS" v={.264} f={v => nf(v, 3)} />
      <Kpi titre={L("PD prédite", "Predicted PD")} v={13.45} f={v => nf(v, 2) + PC} note={L("observée 14,89 %", "observed 14.89%")} ton="mal" />
      <Kpi titre={L("PSI du score 2015", "2015 score PSI")} v={.016} f={v => nf(v, 3)} note={L("stable", "stable")} ton="bien" />
    </div>
    <div className="deux">
      <Panneau titre={L("Backtest 2015 : défauts", "2015 backtest: defaults")}><Chart h={240} option={colonnesV([L("Prévu", "Predicted"), L("Observé", "Observed")], [8215, 8602], (v, i) => [C.bleu, C.rouge][i], v => nf(v, 0))} /></Panneau>
      <Panneau titre={L("Backtest 2015 : pertes (M$)", "2015 backtest: losses ($M)")}><Chart h={240} option={colonnesV([L("Prévu", "Predicted"), L("Observé", "Observed")], [59.1, 67.5], (v, i) => [C.bleu, C.rouge][i])} /></Panneau>
    </div>
    <div className="alerte rouge">{L("Le modèle sous-estime les pertes d'environ 12 %. Action proposée : recalibrer les profils risqués.", "The model underestimates losses by about 12%. Proposed action: recalibrate risky profiles.")}</div>
    {data?.figures.includes("07_calibration_derive.png") && <Panneau titre={L("Calibration et dérive", "Calibration and drift")}><img src="/api/figure/07_calibration_derive.png" alt={L("Calibration et dérive", "Calibration and drift")} /></Panneau>}
    {data && Object.entries(data.tables).map(([t, v]) => <details key={t} className="panneau"><summary>{t}</summary>
      <Table colonnes={v.colonnes.map(c => ({ t: c, f: x => typeof x === "number" ? +x.toFixed(4) : x }))} lignes={v.lignes} /></details>)}
  </>;
}

function Rag() {
  return <>
    <div className="kpis">
      <Kpi titre={L("recall@5, recherche simple", "recall@5, simple retrieval")} v={.6} f={v => nf(v, 3)} />
      <Kpi titre={L("recall@5, agentique", "recall@5, agentic")} v={.7} f={v => nf(v, 3)} note={L("+0,100, non concluant", "+0.100, inconclusive")} />
      <Kpi titre={L("Temps médian agentique", "Agentic median time")} v={43} f={v => nf(v, 0) + " s"} note={L("contre 12 s", "vs 12 s")} ton="mal" />
      <Kpi titre={L("Agent, routage LLM", "Agent, LLM routing")} v={7} f={v => nf(v, 0) + " / 12"} note={L("mots-clés : 5 / 12", "keywords: 5 / 12")} />
    </div>
    <Panneau titre={L("Recherche sur 20 questions neuves", "Retrieval on 20 unseen questions")}>
      <Chart h={320} option={{ tooltip: { ...infobulle, trigger: "axis" }, legend: { textStyle: { color: C.doux } }, grid: { left: 40, right: 10, top: 35, bottom: 25 },
        xAxis: axe({ type: "category", data: ["recall@5", "MRR", "nDCG@5"] }), yAxis: axe({ type: "value", max: 1 }),
        series: [["Simple", [.6, .504, .504], C.bleu], [L("Agentique", "Agentic"), [.7, .55, .556], C.orange]].map(([name, data, color]) => ({ name, type: "bar", data, color, barMaxWidth: 60, itemStyle: { borderRadius: [5, 5, 0, 0] } })) }} />
    </Panneau>
    <Panneau titre={L("Décision", "Decision")}><p className="msg">{L("La recherche simple reste le choix par défaut : l'agentique améliore 3 questions sur 20 sans en dégrader, mais l'intervalle du gain inclut zéro et le temps est multiplié par 3,6.", "Simple retrieval remains the default: agentic improves 3 of 20 questions without degrading any, but the gain interval includes zero and it is 3.6 times slower.")}</p>
      <p className="doux">{L("Résultats mesurés sur Kaggle (GPU). Le RAG n'est pas exécuté dans cette interface locale.", "Results measured on Kaggle (GPU). The RAG does not run in this local interface.")}</p></Panneau>
  </>;
}

function Tracabilite() {
  const { data, erreur } = useDonnees("/api/tracabilite");
  if (erreur) return <div className="alerte rouge">{erreur}</div>;
  if (!data) return null;
  return <Panneau titre={L("Traçabilité des chiffres affichés", "Traceability of the figures shown")}>
    <p className="doux">{L("Serveur démarré le", "Server started on")} {new Date(data.demarrage).toLocaleString(LOC)}. {Object.entries(data.versions).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
    <Table colonnes={(LANG === "en" ? ["File", "SHA-256 fingerprint (start)", "Size (MB)", "Modified on"] : ["Fichier", "Empreinte SHA-256 (début)", "Taille (Mo)", "Modifié le"]).map((t, i) => ({ t, f: i === 2 ? v => nf(v, 2) : null }))}
      lignes={data.fichiers.map(f => [f.fichier, f.empreinte, f.taille_mo, f.modifie])} />
  </Panneau>;
}

function Methode() {
  return <>
    <Tracabilite />
    <Panneau titre={L("Chaîne de calcul", "Calculation chain")}><div className="flux">{(LANG === "en" ? ["PD: monotone LightGBM", "Platt calibration", "3 IFRS 9 stages", "ECL = PD × LGD × EAD", "Macro scenarios"] : ["PD : LightGBM monotone", "Calibration de Platt", "3 stages IFRS 9", "ECL = PD × LGD × EAD", "Scénarios macro"]).map((x, i) => <React.Fragment key={x}>{i > 0 && <i>→</i>}<span>{x}</span></React.Fragment>)}</div>
      <p className="msg">{L("Stage 1 : à jour. Stage 2 : période de grâce ou retard de 16 à 30 jours. Stage 3 : retard de plus de 30 jours ou défaut.", "Stage 1: current. Stage 2: grace period or 16 to 30 days past due. Stage 3: more than 30 days past due or default.")}</p></Panneau>
    <Panneau titre={L("Limites à connaître avant de conclure", "Limitations to know before concluding")}>{(LANG === "en" ? ["Staging ignores the increase in PD since origination, although it is central to IFRS 9.", "PD relies on origination data, with no later behaviour.", "The amount seen by the model is capped: above it, the loan is treated as a loan at the cap.", "US consumer loans: no direct transfer to a European portfolio.", "Standard in its 2016 version; retrieval limited to impairment."] : ["Le classement en stages ignore la hausse de la PD depuis l'octroi, pourtant centrale dans IFRS 9.",
      "La PD repose sur les données d'octroi, sans comportement ultérieur.", "Le montant vu par le modèle est plafonné : au-delà, le prêt est traité comme un prêt au plafond.",
      "Prêts à la consommation américains : pas de transposition directe à un portefeuille européen.", "Norme dans sa version de 2016 ; recherche limitée à la dépréciation."]).map(t => <p className="msg" key={t}>{t}</p>)}</Panneau>
  </>;
}

function Qualite() {
  const { data, erreur } = useDonnees("/api/qualite");
  if (erreur) return <div className="alerte rouge">{erreur}</div>;
  if (!data) return <div className="attente"><div className="rond" />{L("Contrôles en cours…", "Running checks…")}</div>;
  const bloquants = data.controles.filter(c => c.bloquant && c.nombre > 0).length;
  return <>
    <div className="kpis">
      <Kpi titre={L("Prêts contrôlés", "Loans checked")} v={data.prets} f={v => nf(v, 0)} />
      <Kpi titre={L("Contrôles bloquants en échec", "Failed blocking checks")} v={bloquants} f={v => nf(v, 0)} note={bloquants ? L("à corriger", "to fix") : L("aucun", "none")} ton={bloquants ? "mal" : "bien"} />
      <Kpi titre={L("Variables avec valeurs manquantes", "Variables with missing values")} v={data.manquants.length} f={v => nf(v, 0)} />
    </div>
    <Panneau titre={L("Contrôles de cohérence", "Consistency checks")}>
      <Table colonnes={[{ t: L("Contrôle", "Check") }, { t: L("Gravité", "Severity") }, { t: L("Prêts concernés", "Loans affected"), f: v => nf(v, 0) }, { t: L("Résultat", "Result"), f: v => <b className={v === "OK" ? "bien" : "mal"}>{v}</b> }]}
        lignes={data.controles.map(c => [c.nom, c.gravite, c.nombre, c.nombre ? L("À examiner", "To review") : "OK"])} />
    </Panneau>
    <Panneau titre={L("Valeurs manquantes par variable", "Missing values by variable")}>
      {data.manquants.length ? <Chart h={Math.max(200, 26 * data.manquants.length)} option={barresH(data.manquants.map(m => m.variable), data.manquants.map(m => m.nombre), () => C.orange, v => nf(v, 0))} />
        : <p className="doux">{L("Aucune valeur manquante.", "No missing value.")}</p>}
    </Panneau>
  </>;
}
function Lexique() {
  const [q, setQ] = useState("");
  const liste = GLOSSAIRE.filter(([t, d]) => (t + " " + d).toLowerCase().includes(q.toLowerCase()));
  return <>
    <Panneau titre={L("Glossaire IFRS 9 et risque de crédit", "IFRS 9 and credit risk glossary")}>
      <input placeholder={L("Chercher un terme…", "Search a term…")} value={q} onChange={e => setQ(e.target.value)} />
      <dl>{liste.map(([t, d]) => <React.Fragment key={t}><dt>{t}</dt><dd>{d}</dd></React.Fragment>)}</dl>
    </Panneau>
    <Panneau titre={L("Raccourcis", "Shortcuts")}><p className="msg">{L("Ctrl + K : recherche. Touches 1 à 9 : changer de page. Échap : quitter le plein écran.", "Ctrl + K: search. Keys 1 to 9: switch page. Esc: exit full screen.")}</p></Panneau>
  </>;
}

function Recherche({ fermer, aller, ouvrirPret }) {
  const [q, setQ] = useState("");
  const n = q.trim().toLowerCase();
  const res = [
    ...(/^\d+$/.test(n) ? [[L("Ouvrir le prêt ", "Open loan ") + n, () => ouvrirPret(+n)]] : []),
    ...PAGES.filter(p => p[1].toLowerCase().includes(n)).map(p => ["Page: " + p[1], () => aller(p[0])]),
    ...[1, 2, 3].filter(s => n && ("stage " + s).includes(n)).map(s => [L(`Définition : Stage ${s}`, `Definition: Stage ${s}`), () => aller("lexique")]),
    ...GLOSSAIRE.filter(([t]) => n && t.toLowerCase().includes(n)).map(([t, d]) => [`${t} : ${d}`, () => aller("lexique")]),
    ...Object.entries(NOMS).filter(([, v]) => n.length > 2 && v.toLowerCase().includes(n)).map(([, v]) => ["Segment: " + v, () => aller("portefeuille")]),
  ].slice(0, 9);
  return <div className="voile" onClick={fermer}><div className="palette" onClick={e => e.stopPropagation()}>
    <form onSubmit={e => { e.preventDefault(); if (res[0]) { res[0][1](); fermer(); } }}>
      <input autoFocus placeholder={L("Numéro de prêt, page, terme ou segment…", "Loan number, page, term or segment…")} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Escape" && fermer()} /></form>
    {res.map(([t, f]) => <button key={t} onClick={() => { f(); fermer(); }}>{t}</button>)}
    {!res.length && <p className="doux">{L("Aucun résultat.", "No result.")}</p>}
  </div></div>;
}

function Alertes({ init, aller }) {
  const [ouvert, setOuvert] = useState(false);
  const { data } = useDonnees("/api/qualite", 1500);
  const a = init.actuel.profil, sc = init.scenarios, severe = sc[sc.length - 1].ecl, central = a.provision / 1e6;
  const liste = [
    ["mal", L("Le modèle sous-estime les pertes au backtest 2015 (59,1 M$ prévus, 67,5 M$ observés).", "The model underestimates losses in the 2015 backtest ($59.1M predicted, $67.5M observed)."), "validation"],
    ...(severe / central > 1.25 ? [["mal", L(`Le scénario sévère augmente la provision de ${nf(100 * (severe / central - 1), 0)}${PC}.`, `The severe scenario raises the provision by ${nf(100 * (severe / central - 1), 0)}%.`), "stress"]] : []),
    ...(a.top10 > 50 ? [["avis", L(`10 % des prêts portent ${nf(a.top10, 0)}${PC} de la provision.`, `10% of loans carry ${nf(a.top10, 0)}% of the provision.`), "comite"]] : []),
    ...(data?.controles.filter(c => c.nombre > 0).map(c => [c.bloquant ? "mal" : "avis", `${c.nom} : ${nf(c.nombre, 0)} ${L("prêts", "loans")}.`, "qualite"]) || []),
  ];
  return <div className="cloche">
    <button className="rondbtn" onClick={() => setOuvert(!ouvert)} title={L("Alertes de risque", "Risk alerts")}>🔔<sup>{liste.length}</sup></button>
    {ouvert && <div className="menu">{liste.map(([ton, t, p]) => <button key={t} className={ton} onClick={() => { setOuvert(false); aller(p); }}>{t}</button>)}</div>}
  </div>;
}

class GardeFou extends React.Component {
  state = { erreur: null };
  static getDerivedStateFromError(erreur) { return { erreur }; }
  render() {
    return this.state.erreur
      ? <div className="alerte rouge">{L("Cette page a rencontré une erreur", "This page hit an error")} : {String(this.state.erreur.message)}. {L("Les autres pages restent disponibles.", "The other pages still work.")}</div>
      : this.props.children;
  }
}

/* ---------- cadre ---------- */
const ICONES = { base: "M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0", aide: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01", donut: "M12 3a9 9 0 1 0 9 9h-9V3zm2 0v7h7a9 9 0 0 0-7-7z", marteau: "M4 20h10M9 6l8 8M7 8l4-4 3 3-4 4zM14 15l4-4 3 3-4 4zM12 11l-8 8",
  part: "M12 3v9l7 6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", orage: "M7 15a4 4 0 0 1 0-8 6 6 0 0 1 11 2 3 3 0 0 1 0 6M12 12l-2 5h4l-2 5",
  loupe: "M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm5 11l5 5", reglage: "M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4", ok: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 12l3 3 5-6",
  robot: "M6 8h12v11H6zM12 8V4M9 13h.01M15 13h.01M3 12v4M21 12v4", livre: "M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1zM12 6v14" };
const MENU = [[L("Pilotage", "Steering"), [["plateforme", L("Plateforme de portefeuille", "Portfolio platform"), "donut", L("Optimisation du portefeuille de crédit", "Credit portfolio optimisation"), Plateforme],
    ["comite", L("Comité des risques", "Risk committee"), "marteau", L("Synthèse pour le comité des risques", "Summary for the risk committee"), Comite], ["portefeuille", L("Portefeuille", "Portfolio"), "part", L("Où se trouve le risque ?", "Where is the risk?"), Portefeuille]]],
  [L("Analyse", "Analysis"), [["stress", L("Stress tests", "Stress tests"), "orage", L("Stress tests et pondération des scénarios", "Stress tests and scenario weighting"), Stress], ["pret", L("Prêt à 360°", "Loan 360°"), "loupe", L("Analyse d'un prêt", "Loan analysis"), Pret],
    ["simulateur", L("Simulateur d'octroi", "Lending simulator"), "reglage", L("Que se passe-t-il si le dossier change ?", "What if the application changes?"), Simulateur]]],
  [L("Contrôle", "Control"), [["qualite", L("Qualité des données", "Data quality"), "base", L("Peut-on se fier aux données ?", "Can the data be trusted?"), Qualite], ["validation", L("Validation et suivi", "Validation and monitoring"), "ok", L("Peut-on faire confiance au modèle ?", "Can the model be trusted?"), Validation], ["rag", L("RAG et agent", "RAG and agent"), "robot", L("Assistant sur la norme IFRS 9 : ce qu'il vaut", "IFRS 9 assistant: how good is it?"), Rag],
    ["methode", L("Méthode et limites", "Method and limitations"), "livre", L("Méthode et limites", "Method and limitations"), Methode], ["lexique", L("Aide et glossaire", "Help and glossary"), "aide", L("Aide et glossaire", "Help and glossary"), Lexique]]]];
const PAGES = MENU.flatMap(g => g[1]);

function App() {
  const { data: init, erreur } = useDonnees("/api/init");
  const lireAdresse = () => { const [p, n] = location.hash.slice(1).split("/"); return [PAGES.some(x => x[0] === p) ? p : "plateforme", /^\d+$/.test(n || "") ? +n : null]; };
  const [depart, pretDepart] = lireAdresse();
  const [page, setPage] = useState(depart);
  const [etat, setEtat] = useState({ choix: STRATEGIES["Équilibrée"], strategie: "Équilibrée", pret: pretDepart });
  const [replie, setReplie] = useState(false);
  const [theme, setTheme] = useState(() => lireStock("theme")[0] || "sombre");
  const [cherche, setCherche] = useState(false);
  appliquerTheme(theme);
  const basculer = () => { const t = theme === "sombre" ? "clair" : "sombre"; setTheme(t); ecrireStock("theme", [t]); };
  const imprimer = () => {
    const avant = theme; setTheme("clair");
    addEventListener("afterprint", () => setTheme(avant), { once: true });
    setTimeout(() => print(), 900);
  };
  const ouvrirPret = id => { setEtat(e => ({ ...e, pret: id })); aller("pret", "/" + id); };
  useEffect(() => {
    const k = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCherche(true); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []);
  const aller = (p, suite = "") => { setPage(p); if (location.hash !== "#" + p + suite) history.pushState(null, "", "#" + p + suite); scrollTo(0, 0); };
  useEffect(() => {
    const retour = () => { const [p, n] = lireAdresse(); setPage(p); if (n) setEtat(e => ({ ...e, pret: n })); };
    addEventListener("popstate", retour); return () => removeEventListener("popstate", retour);
  }, []);
  useEffect(() => {
    const touche = e => { if (!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && !e.ctrlKey && !e.metaKey && +e.key >= 1) PAGES[+e.key - 1] && aller(PAGES[+e.key - 1][0]); };
    addEventListener("keydown", touche); return () => removeEventListener("keydown", touche);
  }, []);
  const [, nom, , titre, Vue] = PAGES.find(p => p[0] === page);
  return <div className={"cadre" + (replie ? " replie" : "")}>
    <nav>
      <div className="logo" onClick={() => setReplie(!replie)} title={L("Réduire le menu", "Collapse menu")}>{replie ? <b>CR</b> : <>{L("CRÉDIT", "CREDIT")}<b>RISK</b></>}</div>
      <div className="sous">{L("Cockpit IFRS 9", "IFRS 9 cockpit")}</div>
      {MENU.map(([groupe, entrees]) => <div key={groupe}><h6>{groupe}</h6>{entrees.map(([cle, n, ic]) =>
        <button key={cle} className={cle === page ? "actif" : ""} onClick={() => aller(cle)} title={`${n} (${L("touche", "key")} ${PAGES.findIndex(p => p[0] === cle) + 1})`}>
          <svg viewBox="0 0 24 24"><path d={ICONES[ic]} /></svg><span>{n}</span></button>)}</div>)}
      <div className="sous bas">Lending Club · {L("36 mois", "36 months")}<br />{L("Consultation seule", "Read-only")}</div>
    </nav>
    <main>
      <div className="bandeau"><h1>{titre}</h1>
        <div className="outils"><small>{init ? `${nf(init.n, 0)} ${L("prêts · arrêté du 31/12/2018", "loans · as of 31/12/2018")}` : ""}</small>
          <div className="langues">{[["fr", "Français"], ["en", "English"]].map(([l, nom]) =>
            <button key={l} className={l === LANG ? "actif" : ""} title={nom} aria-label={nom} onClick={() => l !== LANG && changerLangue(l)}><Drapeau l={l} /><span>{l.toUpperCase()}</span></button>)}</div>
          <button className="rondbtn large" onClick={() => setCherche(true)} title={L("Rechercher (Ctrl+K)", "Search (Ctrl+K)")}>🔎 {L("Rechercher", "Search")}</button>
          {init && <Alertes init={init} aller={aller} />}
          <button className="rondbtn" onClick={basculer} title={L("Thème clair ou sombre", "Light or dark theme")}>{theme === "sombre" ? "☀" : "☾"}</button>
          <button className="rondbtn" onClick={imprimer} title={L("Exporter la page en PDF", "Export page to PDF")}>⤓</button></div></div>
      {LIRE[page] && <p className="lire">ⓘ {LIRE[page]}</p>}
      {cherche && <Recherche fermer={() => setCherche(false)} aller={aller} ouvrirPret={ouvrirPret} />}
      {erreur ? <div className="alerte rouge">{erreur}. {L("Vérifiez que la fenêtre noire est ouverte.", "Check that the terminal window is open.")}</div>
        : !init ? <div className="attente"><div className="rond" />{L("Préparation du portefeuille…", "Preparing the portfolio…")}</div>
        : <div className="page" key={page + theme + (page === "pret" ? etat.pret : "")}><GardeFou><Vue init={init} etat={etat} setEtat={setEtat} /></GardeFou></div>}
    </main>
  </div>;
}
createRoot(document.getElementById("root")).render(<App />);
