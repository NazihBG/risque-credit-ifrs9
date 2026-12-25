"""Serveur local du cockpit React. Usage : python cockpit.py   (puis http://127.0.0.1:8000)

Lecture seule. N'écoute que sur 127.0.0.1 : rien n'est accessible depuis le réseau.
"""
import hashlib
import logging
import platform
import threading
import time
import webbrowser
from datetime import datetime
from logging.handlers import RotatingFileHandler
from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd
import uvicorn
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

import api  # données, modèle et calculs partagés avec l'API
import explications
from explications import T, nom_variable

ICI = Path(__file__).resolve().parent
RESULTATS = ICI / "resultats"
port = api.port

SEUILS = {
    "pd_max": [0.06, 0.08, 0.10, 0.12, 0.15, 0.18, 0.22, 0.30, 1.0],
    "fico_min": [0, 670, 680, 700, 720, 740],
    "dti_max": [10, 15, 20, 25, 30, 1000],
    "montant_max": [10000, 15000, 20000, 25000, 50000],
    "sans_pe": [0, 1],
}
DIMS = {"grade": "Grade", "purpose": "Objet du prêt", "home_ownership": "Logement",
        "verification_status": "Vérification du revenu", "stage": "Stage", "loan_status": "Statut de paiement"}
CURSEURS = [("fico_range_low", "Score FICO", 1), ("annual_inc", "Revenu annuel ($)", 1000),
            ("loan_amnt", "Montant ($)", 500), ("dti", "Taux d'endettement (%)", 0.5),
            ("revol_util", "Crédit renouvelable utilisé (%)", 1),
            ("acc_open_past_24mths", "Comptes ouverts sur 24 mois", 1),
            ("inq_last_6mths", "Demandes de crédit sur 6 mois", 1)]
CATEGORIES = [("purpose", "Objet du prêt"), ("home_ownership", "Logement"),
              ("verification_status", "Vérification du revenu")]


CURSEURS_EN = {"fico_range_low": "FICO score", "annual_inc": "Annual income ($)", "loan_amnt": "Amount ($)",
               "dti": "Debt-to-income (%)", "revol_util": "Revolving credit used (%)",
               "acc_open_past_24mths": "Accounts opened in 24 months", "inq_last_6mths": "Credit inquiries in 6 months"}
CATEGORIES_EN = {"purpose": "Loan purpose", "home_ownership": "Housing", "verification_status": "Income verification"}
VARIABLES = {libelle: var for var, libelle in api.LIBELLES.items()}


def facteurs(identifiant):
    """Contributions de l'API, avec les libellés dans la langue de la page."""
    return [{**f, "variable": nom_variable(VARIABLES.get(f["variable"], f["variable"]))}
            for f in api.explication(identifiant, nombre=10)["facteurs"]]


def colonne(nom):
    return port[nom].astype(float).to_numpy()


# Tableaux préparés une fois : chaque politique se calcule ensuite en quelques millisecondes
EAD, ECL, PD = colonne("ead"), colonne("ecl_final"), colonne("pd")
TAUX, FICO, DTI, MONTANT = colonne("int_rate"), colonne("fico_range_low"), colonne("dti"), colonne("funded_amnt")
STAGE = port["stage"].to_numpy()
PE = (port["purpose"].astype(str) == "small_business").to_numpy()
CODES = {d: pd.factorize(port[d].astype(str), sort=True) for d in DIMS}
TRIMESTRE = pd.factorize(pd.to_datetime(port["issue_d"]).dt.to_period("Q").astype(str), sort=True)
ORDRE_RISQUE = np.argsort(-ECL, kind="stable")
DTI_P = np.nan_to_num(DTI, nan=999.0)
PD_TRIEE = np.sort(PD)
DEMARRAGE = datetime.now().isoformat(timespec="seconds")

# Journal local : qui a demandé quoi, quand, et en combien de temps
JOURNAL = logging.getLogger("cockpit")
JOURNAL.setLevel(logging.INFO)
JOURNAL.propagate = False


@lru_cache(maxsize=None)
def bornes(var):
    return float(port[var].quantile(0.001)), float(port[var].quantile(0.999))


def fini(x, d=4):
    x = float(x)
    return round(x, d) if np.isfinite(x) else None


def masque(pd_max, fico_min, dti_max, montant_max, sans_pe):
    m = (PD <= pd_max) & (FICO >= fico_min) & (DTI_P <= dti_max) & (MONTANT <= montant_max)
    return m & ~PE if sans_pe else m


def moyenne(valeurs, poids):
    ok = np.isfinite(valeurs)
    s = poids[ok].sum()
    return (valeurs[ok] * poids[ok]).sum() / s if s else np.nan


def details(m):
    """Tout ce que l'écran affiche pour un sous-portefeuille."""
    ead, ecl = EAD[m], ECL[m]
    total, risque = ead.sum(), ecl.sum()
    if not m.any() or total <= 0:
        return {"vide": True}
    tri = ECL[ORDRE_RISQUE][m[ORDRE_RISQUE]]
    profil = {
        "exposition": fini(total, 2), "prets": int(m.sum()), "provision": fini(risque, 2),
        "couverture": fini(100 * risque / total), "pd_moy": fini(100 * moyenne(PD[m], ead)),
        "taux": fini(moyenne(TAUX[m], ead)), "fico": fini(moyenne(FICO[m], ead), 1),
        "dti": fini(moyenne(DTI[m], ead)), "montant": fini(MONTANT[m].mean(), 0),
        "stage3": fini(100 * ead[STAGE[m] == 3].sum() / total),
        "top10": fini(100 * tri[:max(1, len(tri) // 10)].sum() / risque),
    }
    dims = {}
    for d, (codes, noms) in CODES.items():
        e = np.bincount(codes[m], weights=ead, minlength=len(noms))
        c = np.bincount(codes[m], weights=ecl, minlength=len(noms))
        n = np.bincount(codes[m], minlength=len(noms))
        dims[d] = [{"segment": str(s), "expo": fini(e[i], 0), "prov": fini(c[i], 0), "prets": int(n[i])}
                   for i, s in enumerate(noms)]
    codes, noms = TRIMESTRE
    e = np.bincount(codes[m], weights=ead, minlength=len(noms))
    c = np.bincount(codes[m], weights=ecl, minlength=len(noms))
    generations = [{"t": str(q), "couverture": fini(100 * c[i] / e[i]) if e[i] else None}
                   for i, q in enumerate(noms)]
    return {"vide": False, "profil": profil, "dims": dims, "generations": generations}


def cube():
    """Les 3 240 politiques d'un coup : agrégation par case puis cumuls (résultats exacts)."""
    cles = list(SEUILS)
    forme = tuple(len(SEUILS[c]) for c in cles)
    cases = []
    for c, v in zip(cles[:-1], [PD, FICO, DTI_P, MONTANT]):
        if c == "fico_min":
            cases.append(np.clip(np.searchsorted(SEUILS[c], v, side="right") - 1, 0, None))
        else:
            cases.append(np.minimum(np.searchsorted(SEUILS[c], v, side="left"), len(SEUILS[c]) - 1))
    cases.append(PE.astype(int))
    index = np.ravel_multi_index(cases, forme)
    out = {}
    for nom, poids in {"expo": EAD, "prov": ECL, "taux": EAD * TAUX}.items():
        t = np.bincount(index, weights=poids, minlength=int(np.prod(forme))).reshape(forme)
        t = t.cumsum(0).cumsum(2).cumsum(3)
        t = np.flip(np.flip(t, 1).cumsum(1), 1)
        out[nom] = np.stack([t[..., 0] + t[..., 1], t[..., 0]], axis=-1).ravel()
    total = out["expo"].max()
    grille = pd.MultiIndex.from_product([SEUILS[c] for c in cles], names=cles).to_frame(index=False)
    grille = grille.assign(expo=out["expo"], prov=out["prov"] / 1e6, tx=out["taux"])
    grille = grille[grille["expo"] > 0]
    grille["couverture"] = 100 * grille["prov"] * 1e6 / grille["expo"]
    grille["taux"] = grille["tx"] / grille["expo"]
    grille["conservee"] = 100 * grille["expo"] / total
    cols = cles + ["couverture", "taux", "conservee", "prov"]
    return {"cols": cols, "lignes": grille[cols].round(4).values.tolist()}


def scenarios():
    poids = api.scen["poids"].astype(float)
    poids = poids / poids.sum()
    return [{"nom": str(n), "ecl": fini(l["ECL_M"]), "poids": fini(100 * poids[n], 2),
             "chomage": fini(l["chomage"]) if "chomage" in api.scen else None,
             "choc_lgd": fini(l["choc_lgd"]) if "choc_lgd" in api.scen else None}
            for n, l in api.scen.iterrows()]


@lru_cache(maxsize=1)
def initial():
    tri = ECL[ORDRE_RISQUE]
    cumul = np.cumsum(tri) / tri.sum()
    idx = np.unique(np.linspace(0, len(tri) - 1, 120).astype(int))
    croix = port.assign(g=port["grade"].astype(str), o=port["purpose"].astype(str))
    croix = croix.groupby(["g", "o"])[["ead", "ecl_final"]].sum().reset_index()
    principaux = port["purpose"].astype(str).value_counts().head(8).index
    croix = croix[croix["o"].isin(principaux)]
    tout = np.ones(len(port), bool)
    return {
        "n": len(port), "lgd": api.LGD, "seuils": SEUILS, "dims": DIMS,
        "actuel": details(tout), "cube": cube(), "scenarios": scenarios(),
        "lorenz": [[fini((i + 1) / len(tri)), fini(cumul[i])] for i in idx],
        "chaleur": [[r.o, r.g, fini(100 * r.ecl_final / r.ead, 2)] for r in croix.itertuples() if r.ead > 0],
    }


app = FastAPI(title="Cockpit risque de crédit", docs_url=None, redoc_url=None)
app.add_middleware(GZipMiddleware, minimum_size=2000)
# Refuse toute requête adressée à un autre nom que la machine locale (attaque par « DNS rebinding »)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

ENTETES = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; "
                               "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
                               "object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}


@app.middleware("http")
async def securiser_et_journaliser(requete: Request, suite):
    debut = time.perf_counter()
    explications.LANGUE.set("en" if requete.cookies.get("langue") == "en" else "fr")
    reponse = await suite(requete)
    reponse.headers.update(ENTETES)
    if requete.url.path.startswith("/api/"):
        JOURNAL.info("%s %s %s %.0f ms", requete.method, requete.url.path, reponse.status_code,
                     1000 * (time.perf_counter() - debut))
    return reponse


@lru_cache(maxsize=1)
def empreintes():
    out = []
    for f in sorted((ICI / "kaggle" / "agent").glob("*.joblib")):
        h = hashlib.sha256()
        with f.open("rb") as flux:
            for bloc in iter(lambda: flux.read(1 << 20), b""):
                h.update(bloc)
        out.append({"fichier": f.name, "empreinte": h.hexdigest()[:16], "taille_mo": round(f.stat().st_size / 1e6, 2),
                    "modifie": datetime.fromtimestamp(f.stat().st_mtime).strftime("%d/%m/%Y %H:%M")})
    return out


@app.get("/api/tracabilite")
def tracabilite():
    """Quels fichiers et quelles versions ont produit les chiffres affichés."""
    import lightgbm
    import sklearn
    return {"demarrage": DEMARRAGE, "prets": len(port), "fichiers": empreintes(),
            "versions": {"Python": platform.python_version(), "LightGBM": lightgbm.__version__,
                         "scikit-learn": sklearn.__version__, "pandas": pd.__version__, "NumPy": np.__version__}}


@app.get("/")
def page():
    return FileResponse(ICI / "cockpit.html", headers={"Cache-Control": "no-store"})


@app.get("/api/init")
def init():
    return initial()


@lru_cache(maxsize=256)
def politique_calculee(pd_max, fico_min, dti_max, montant_max, sans_pe):
    return details(masque(pd_max, fico_min, dti_max, montant_max, sans_pe))


@app.get("/api/politique")
def politique(pd_max: float = Query(1.0, ge=0, le=1), fico_min: float = Query(0, ge=0, le=900),
              dti_max: float = Query(1000, ge=0, le=1000), montant_max: float = Query(50000, ge=0, le=1e7),
              sans_pe: int = Query(0, ge=0, le=1)):
    return politique_calculee(pd_max, fico_min, dti_max, montant_max, sans_pe)


@app.get("/api/pourquoi")
def pourquoi(pd_max: float = Query(1.0, ge=0, le=1), fico_min: float = Query(0, ge=0, le=900),
             dti_max: float = Query(1000, ge=0, le=1000), montant_max: float = Query(50000, ge=0, le=1e7),
             sans_pe: int = Query(0, ge=0, le=1)):
    choix = {"pd_max": pd_max, "fico_min": fico_min, "dti_max": dti_max, "montant_max": montant_max, "sans_pe": sans_pe}
    ouverte = {"pd_max": 1.0, "fico_min": 0, "dti_max": 1000, "montant_max": 1e7, "sans_pe": 0}
    seuls = {c: masque(**{**ouverte, c: v}) for c, v in choix.items() if v != ouverte[c]}
    return {"phrases": explications.politique(masque(**choix), seuls)}


@app.get("/api/segments")
def segments(dim: str = "purpose"):
    if dim not in DIMS:
        raise HTTPException(422, "Dimension inconnue")
    return explications.segments(dim)


@app.get("/api/prets")
def prets(stage: int = Query(1, ge=1, le=3)):
    return api.liste_prets(stage=stage, limite=50)


@app.get("/api/pret/{identifiant}")
def pret(identifiant: int):
    fiche = api.fiche(identifiant)
    ligne = port.loc[identifiant]
    curseurs = []
    for var, libelle, pas in CURSEURS:
        if var not in api.feats or pd.isna(ligne[var]):
            continue
        v = float(ligne[var])
        bas, haut = min(bornes(var)[0], v), max(bornes(var)[1], v)
        if bas < haut:
            curseurs.append({"var": var, "libelle": T(libelle, CURSEURS_EN[var]), "min": bas, "max": haut, "pas": pas, "valeur": v})
    listes = [{"var": var, "libelle": T(libelle, CATEGORIES_EN[var]), "valeur": str(ligne[var]),
               "options": sorted(str(o) for o in port[var].dropna().unique())}
              for var, libelle in CATEGORIES if var in api.feats]
    return {
        "fiche": fiche, "rang": fini(100 * np.searchsorted(PD_TRIEE, float(ligne["pd"])) / len(PD_TRIEE), 1),
        "facteurs": facteurs(identifiant),
        "scenarios": [api.scenario_pret(identifiant, str(n)) for n in api.scen.index],
        "curseurs": curseurs, "listes": listes,
        "calcul": calcul(ligne),
        "diagnostic": explications.diagnostic(
            identifiant, float(100 * np.searchsorted(PD_TRIEE, float(ligne["pd"])) / len(PD_TRIEE)),
            lambda i, ch: simuler(Demande(identifiant=i, changements=ch)), [v for v, _, _ in CURSEURS]),
    }


def calcul(ligne):
    """Décomposition de la provision : la PD implicite est déduite de l'ECL, rien n'est supposé."""
    ead, ecl, stage = float(ligne["ead"]), float(ligne["ecl_final"]), int(ligne["stage"])
    base = api.LGD * ead
    regles = {1: T("Paiements à jour : perte attendue sur 12 mois.", "Payments up to date: 12-month expected loss."),
              2: T("Période de grâce ou retard de 16 à 30 jours : perte attendue sur la durée de vie.",
                   "Grace period or 16 to 30 days past due: lifetime expected loss."),
              3: T("Retard de plus de 30 jours ou défaut : actif déprécié.", "More than 30 days past due or default: credit-impaired.")}
    return {"ead": fini(ead, 2), "lgd": fini(api.LGD, 5), "ecl": fini(ecl, 2), "stage": stage,
            "pd_implicite": fini(100 * ecl / base) if base else None,
            "statut": str(ligne["loan_status"]), "regle": regles[stage]}


@app.get("/api/qualite")
def qualite():
    return qualite_calculee(explications.LANGUE.get())


@lru_cache(maxsize=2)
def qualite_calculee(langue):
    """Contrôles de qualité sur le portefeuille chargé."""
    ead, funde, vu = EAD, MONTANT, colonne("loan_amnt")
    revenu = colonne("annual_inc")
    controles = [
        ("Identifiants en double", "Duplicate IDs", int(port.index.duplicated().sum()), "bloquant"),
        ("Exposition négative", "Negative exposure", int((ead < 0).sum()), "bloquant"),
        ("Exposition supérieure au montant financé", "Exposure above funded amount", int((ead > funde + 1).sum()), "bloquant"),
        ("Provision supérieure à l'exposition", "Provision above exposure", int((ECL > ead + 0.01).sum()), "bloquant"),
        ("PD hors de l'intervalle 0 à 1", "PD outside 0 to 1", int(((PD < 0) | (PD > 1)).sum()), "bloquant"),
        ("Montant plafonné pour le modèle", "Amount capped for the model", int((vu < funde - 1).sum()), "à documenter"),
        ("Revenu nul ou manquant", "Zero or missing income", int((~(revenu > 0)).sum()), "à surveiller"),
        ("Taux d'endettement manquant ou hors 0 à 100 %", "Debt-to-income missing or outside 0-100%",
         int((~((DTI >= 0) & (DTI <= 100))).sum()), "à surveiller"),
    ]
    gravites = {"bloquant": T("bloquant", "blocking"), "à documenter": T("à documenter", "to document"),
                "à surveiller": T("à surveiller", "to monitor")}
    suivies = [c for c in dict.fromkeys(list(api.feats) + ["loan_status", "ead", "int_rate", "issue_d"])
               if c in port.columns]
    manquants = sorted(((nom_variable(c), int(port[c].isna().sum())) for c in suivies),
                       key=lambda x: -x[1])
    return {"prets": len(port), "controles": [{"nom": T(fr, en), "nombre": k, "gravite": gravites[g], "bloquant": g == "bloquant"}
                                        for fr, en, k, g in controles],
            "manquants": [{"variable": v, "nombre": k} for v, k in manquants if k]}


class Demande(BaseModel):
    identifiant: int
    changements: dict


def probabilite(x):
    platt = api.charger("platt") if not hasattr(probabilite, "platt") else probabilite.platt
    probabilite.platt = platt
    brut = np.clip(api.modele.predict(x[api.feats]), 1e-7, 1 - 1e-7)
    return float(platt.predict_proba(np.log(brut / (1 - brut)).reshape(-1, 1))[0, 1])


@lru_cache(maxsize=1)
def ratios_non_verifies():
    """Contrôle que les formules des ratios redonnent les valeurs des données."""
    t = port.sample(min(2000, len(port)), random_state=0)
    formules = {"pret_sur_revenu": t["loan_amnt"] / t["annual_inc"],
                "mensualite_sur_revenu": 12 * t["installment"] / t["annual_inc"],
                "encours_sur_revenu": t["revol_bal"] / t["annual_inc"]}
    mauvais = []
    for var, f in formules.items():
        if var in api.feats:
            attendu = t[var].astype(float)
            calcule = f.astype(float).clip(port[var].min(), port[var].max())
            ok = attendu.notna() & (t["annual_inc"] > 0)
            if (np.abs(calcule - attendu)[ok] < 1e-3).mean() < 0.98:
                mauvais.append(var)
    return mauvais


@app.post("/api/simuler")
def simuler(d: Demande):
    if d.identifiant not in port.index:
        raise HTTPException(404, "Prêt introuvable")
    autorises = {v for v, _, _ in CURSEURS} | {v for v, _ in CATEGORIES}
    base = port.loc[[d.identifiant]]
    x = base.copy()
    modifies = set()
    for var, v in d.changements.items():
        if var not in autorises or var not in api.feats:
            raise HTTPException(422, f"Variable non modifiable : {var}")
        if var in dict(CATEGORIES):
            if str(v) not in set(port[var].dropna().astype(str)):
                raise HTTPException(422, f"Valeur inconnue pour {var}")
            x.loc[d.identifiant, var] = v
        else:
            try:
                nombre = float(v)
            except (TypeError, ValueError):
                raise HTTPException(422, f"Nombre attendu pour {var}")
            if not 0 <= nombre <= 1e8:  # écarte aussi NaN et l'infini
                raise HTTPException(422, f"Valeur hors limites pour {var}")
            x[var] = x[var].astype(float)
            x.loc[d.identifiant, var] = nombre
        modifies.add(var)
    revenu, montant = float(x["annual_inc"].iloc[0]), float(x["loan_amnt"].iloc[0])
    derives = {}
    if revenu > 0 and modifies & {"annual_inc", "loan_amnt"}:
        mensualite = float(base["installment"].iloc[0]) * montant / float(base["loan_amnt"].iloc[0])
        derives["pret_sur_revenu"] = montant / revenu
        derives["mensualite_sur_revenu"] = 12 * (mensualite if "loan_amnt" in modifies
                                                 else float(base["installment"].iloc[0])) / revenu
    if revenu > 0 and "annual_inc" in modifies:
        derives["encours_sur_revenu"] = float(base["revol_bal"].iloc[0]) / revenu
    for var, v in derives.items():
        if var in api.feats:
            x[var] = x[var].astype(float)
            x.loc[d.identifiant, var] = float(np.clip(v, port[var].min(), port[var].max()))

    def contributions(t):
        return api.modele.predict(t[api.feats], pred_contrib=True)[0][:-1]

    ecart = contributions(x) - contributions(base)
    ordre = [j for j in np.argsort(-np.abs(ecart))[:8] if abs(ecart[j]) > 1e-6]
    apres = probabilite(x)
    return {"avant": fini(100 * probabilite(base)), "apres": fini(100 * apres),
            "perte": fini(apres * api.LGD * montant, 0),
            "ecarts": [{"variable": nom_variable(api.feats[j]), "ecart": fini(ecart[j])}
                       for j in ordre],
            "alerte": ratios_non_verifies()}


@app.get("/api/validation")
def validation():
    tables = {}
    for titre, fichier in [(T("Performance par année", "Performance by year"), "performance_par_annee.csv"),
                           (T("Performance par segment", "Performance by segment"), "performance_par_segment.csv"),
                           (T("Dérive des variables (PSI)", "Variable drift (PSI)"), "derive_psi.csv")]:
        if (RESULTATS / fichier).exists():
            t = pd.read_csv(RESULTATS / fichier)
            t = t.astype(object).where(t.notna(), None)
            tables[titre] = {"colonnes": [str(c) for c in t.columns], "lignes": t.values.tolist()}
    return {"tables": tables, "figures": sorted(f.name for f in RESULTATS.glob("*.png"))}


@app.get("/api/figure/{nom}")
def figure(nom: str):
    if nom not in {f.name for f in RESULTATS.glob("*.png")}:
        raise HTTPException(404, "Figure inconnue")
    return FileResponse(RESULTATS / nom)


if __name__ == "__main__":
    print("Préparation des données (quelques secondes)...")
    fichier = RotatingFileHandler(ICI / "cockpit.log", maxBytes=1_000_000, backupCount=2, encoding="utf-8")
    fichier.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    JOURNAL.addHandler(fichier)
    debut = time.perf_counter()
    initial()
    print(f"Prêt en {time.perf_counter() - debut:.0f} s : http://127.0.0.1:8000  (Ctrl+C pour arrêter)")
    threading.Timer(1.0, webbrowser.open, ["http://127.0.0.1:8000"]).start()
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
