"""API locale : portefeuille, PD, provision IFRS 9 et scénarios (lecture seule)."""
from pathlib import Path
from typing import Optional
import unicodedata

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import RedirectResponse

DOSSIER = Path(__file__).resolve().parent / "kaggle" / "agent"


def charger(nom):
    return joblib.load(DOSSIER / f"{nom}.joblib")


modele, feats = charger("modele"), list(charger("feats"))
port, ecl2, scen, LGD = charger("port"), charger("ecl2"), charger("scen"), float(charger("LGD"))

# Provision finale : ECL de base, avec la version corrigée pour le stage 2
ecl = port["ecl"].astype(float).to_numpy().copy()
ecl[(port["stage"] == 2).to_numpy()] = np.asarray(ecl2, dtype=float)
port = port.assign(ecl_final=ecl)

LIBELLES = {
    "fico_range_low": "score FICO",
    "acc_open_past_24mths": "comptes ouverts sur 24 mois",
    "annual_inc": "revenu annuel",
    "dti": "taux d'endettement (%)",
    "inq_last_6mths": "demandes de crédit sur 6 mois",
    "loan_amnt": "montant demandé (plafonné par le modèle)",
    "purpose": "objet du prêt",
    "home_ownership": "logement",
    "verification_status": "vérification du revenu",
    "revol_util": "utilisation du crédit renouvelable (%)",
    "avg_cur_bal": "solde moyen par compte",
    "pret_sur_revenu": "montant du prêt / revenu",
    "encours_sur_revenu": "encours renouvelable / revenu",
    "mensualite_sur_revenu": "mensualité / revenu",
    "emp_annees": "ancienneté dans l'emploi (années)",
    "bc_util": "utilisation des cartes bancaires (%)",
    "total_bc_limit": "plafond total des cartes bancaires",
    "anciennete_credit": "ancienneté du crédit (années)",
    "mort_acc": "comptes de prêt immobilier",
    "num_tl_op_past_12m": "comptes ouverts sur 12 mois",
}


def propre(v):
    """Convertit une valeur pandas ou numpy en valeur JSON."""
    if pd.isna(v):
        return None
    return v.item() if hasattr(v, "item") else v


def sans_accent(texte):
    return unicodedata.normalize("NFKD", str(texte)).encode("ascii", "ignore").decode().lower()


SCENARIOS = {sans_accent(nom): nom for nom in scen.index}


def trouver(identifiant):
    if identifiant not in port.index:
        raise HTTPException(404, f"Prêt {identifiant} introuvable")
    return port.loc[identifiant]


app = FastAPI(
    title="Risque de crédit IFRS 9",
    version="1.0.0",
    description="Consultation du portefeuille au 31/12/2018. Aucune donnée n'est modifiable.",
)


@app.get("/", include_in_schema=False)
def accueil():
    return RedirectResponse("/docs")


@app.get("/sante")
def sante():
    return {"statut": "ok", "prets": int(len(port)), "variables": len(feats)}


@app.get("/portefeuille")
def portefeuille():
    g = port.groupby("stage")[["ead", "ecl_final"]].sum()
    return {
        "exposition_totale": round(float(port["ead"].sum()), 2),
        "provision_totale": round(float(port["ecl_final"].sum()), 2),
        "lgd": round(LGD, 5),
        "par_stage": [
            {"stage": int(s), "exposition": round(float(l.ead), 2), "provision": round(float(l.ecl_final), 2),
             "couverture": round(float(l.ecl_final / l.ead), 4)}
            for s, l in g.iterrows()
        ],
    }


@app.get("/scenarios")
def scenarios():
    return [{"scenario": str(n), **{c: propre(v) for c, v in ligne.items()}} for n, ligne in scen.iterrows()]


@app.get("/prets")
def liste_prets(stage: Optional[int] = Query(None, ge=1, le=3), limite: int = Query(10, ge=1, le=100)):
    """Les prêts les plus provisionnés, pour trouver des identifiants."""
    table = port if stage is None else port[port["stage"] == stage]
    return [
        {"id": int(i), "stage": int(l.stage), "exposition": round(float(l.ead), 2),
         "provision": round(float(l.ecl_final), 2)}
        for i, l in table.nlargest(limite, "ecl_final").iterrows()
    ]


@app.get("/prets/{identifiant}")
def fiche(identifiant: int):
    p = trouver(identifiant)
    return {
        "id": identifiant,
        "montant_initial": propre(p["funded_amnt"]),
        "montant_vu_par_le_modele": propre(p["loan_amnt"]),  # plafonné
        "statut": str(p["loan_status"]),
        "stage": int(p["stage"]),
        "pd_a_l_octroi": round(float(p["pd"]), 4),
        "exposition": round(float(p["ead"]), 2),
        "provision": round(float(p["ecl_final"]), 2),
    }


@app.get("/prets/{identifiant}/explication")
def explication(identifiant: int, nombre: int = Query(5, ge=1, le=15)):
    """Variables qui pèsent le plus sur le score brut (contributions SHAP)."""
    trouver(identifiant)
    x = port.loc[[identifiant], feats]
    contrib = modele.predict(x, pred_contrib=True)[0][:-1]
    ordre = np.argsort(-np.abs(contrib))[:nombre]
    return {
        "id": identifiant,
        "facteurs": [
            {"variable": LIBELLES.get(feats[j], feats[j]), "valeur": propre(x.iloc[0, j]),
             "effet": "augmente le risque" if contrib[j] > 0 else "diminue le risque",
             "contribution": round(float(contrib[j]), 4)}
            for j in ordre
        ],
    }


TOTAL = float(port["ecl_final"].sum())
TOTAL_STAGE_3 = float(port.loc[port["stage"] == 3, "ecl_final"].sum())


def provision_sous_scenario(centrale, ead, stage, cle):
    """Un prêt en défaut a déjà une PD de 100 % : l'économie ne change que sa LGD.
    Le reste de la variation du portefeuille revient aux prêts des stages 1 et 2, donc la somme
    des prêts redonne le total du scénario."""
    facteur_defaut = min(1.0, LGD + float(scen.loc[cle, "choc_lgd"])) / LGD
    if stage == 3:
        montant = centrale * facteur_defaut
    else:
        total = TOTAL * (1 + float(scen.loc[cle, "vs_central_%"]) / 100)
        sains = TOTAL - TOTAL_STAGE_3
        montant = centrale * (total - TOTAL_STAGE_3 * facteur_defaut) / sains if sains else centrale
    return float(min(max(montant, 0.0), ead))


@app.get("/prets/{identifiant}/scenario/{nom}")
def scenario_pret(identifiant: int, nom: str):
    p = trouver(identifiant)
    cle = SCENARIOS.get(sans_accent(nom))
    if cle is None:
        raise HTTPException(404, f"Scénario inconnu. Choix : {', '.join(SCENARIOS)}")
    montant = provision_sous_scenario(float(p["ecl_final"]), float(p["ead"]), int(p["stage"]), cle)
    return {
        "id": identifiant,
        "scenario": str(cle),
        "provision_centrale": round(float(p["ecl_final"]), 2),
        "provision_scenario": round(montant, 2),
        "methode": "stage 3 : seul le choc de LGD s'applique ; stages 1 et 2 : variation moyenne des prêts "
                   "non défaillants (approximation) ; jamais plus que l'exposition",
    }
