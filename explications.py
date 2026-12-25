"""Moteur d'explication : transforme les chiffres du modèle en raisons rédigées.

Aucune IA générative : chaque phrase est construite à partir d'un calcul vérifiable.
Une « raison » décrit ce que fait le modèle (contribution SHAP) et ce que l'on observe
dans le portefeuille (comparaison). Elle ne prouve pas une cause.
"""
from contextvars import ContextVar
from functools import lru_cache

import numpy as np
import pandas as pd

import api

LANGUE = ContextVar("langue", default="fr")  # fixée à chaque requête par le serveur


def anglais():
    return LANGUE.get() == "en"


def T(fr, en):
    return en if anglais() else fr


def pct(x, d=1):
    return nombre(x, d) + T(" %", "%")


def usd(x, d=0):
    return "$" + nombre(x, d) if anglais() else nombre(x, d) + " $"


def signe(x, d=2):
    return ("+" if x >= 0 else "") + nombre(x, d)


def debut_minuscule(t):
    """Minuscule en tête de phrase, sans abîmer les sigles (FICO, PD)."""
    return t[0].lower() + t[1:] if len(t) > 1 and t[1].islower() else t


port = api.port
EAD = port["ead"].astype(float).to_numpy()
ECL = port["ecl_final"].astype(float).to_numpy()
PD = port["pd"].astype(float).to_numpy()
STAGE = port["stage"].to_numpy()

VALEURS = {
    "car": "voiture", "credit_card": "carte de crédit", "debt_consolidation": "regroupement de dettes",
    "home_improvement": "travaux", "house": "achat immobilier", "major_purchase": "gros achat", "medical": "santé",
    "moving": "déménagement", "other": "autre objet", "renewable_energy": "énergie renouvelable",
    "small_business": "petite entreprise", "vacation": "vacances", "wedding": "mariage", "educational": "études",
    "RENT": "locataire", "OWN": "propriétaire sans prêt", "MORTGAGE": "propriétaire avec prêt", "OTHER": "autre",
    "NONE": "aucun", "ANY": "non précisé", "Verified": "vérifié", "Not Verified": "non vérifié",
    "Source Verified": "source vérifiée", "Current": "à jour", "In Grace Period": "en période de grâce",
    "Late (16-30 days)": "en retard de 16 à 30 jours", "Late (31-120 days)": "en retard de 31 à 120 jours",
    "Default": "en défaut", "Charged Off": "passé en perte", "Fully Paid": "remboursé",
}
SENS = {"fico_range_low": 1, "annual_inc": 1, "loan_amnt": -1, "dti": -1, "revol_util": -1,
        "acc_open_past_24mths": -1, "inq_last_6mths": -1}
DOLLARS = {"annual_inc", "loan_amnt", "avg_cur_bal", "total_bc_limit"}
POURCENTS = {"dti", "revol_util", "bc_util"}
RATIOS = {"pret_sur_revenu", "encours_sur_revenu", "mensualite_sur_revenu"}


def nombre(x, d=1):
    t = f"{x:,.{d}f}"
    return t if anglais() else t.replace(",", "\u202f").replace(".", ",")


VALEURS_EN = {"car": "car", "credit_card": "credit card", "debt_consolidation": "debt consolidation",
              "home_improvement": "home improvement", "house": "house purchase", "major_purchase": "major purchase",
              "medical": "medical", "moving": "moving", "other": "other", "renewable_energy": "renewable energy",
              "small_business": "small business", "vacation": "vacation", "wedding": "wedding", "educational": "education",
              "RENT": "renting", "OWN": "owns outright", "MORTGAGE": "mortgage", "OTHER": "other", "NONE": "none",
              "ANY": "not specified"}
LIBELLES_EN = {
    "fico_range_low": "FICO score", "acc_open_past_24mths": "accounts opened in 24 months",
    "annual_inc": "annual income", "dti": "debt-to-income (%)", "inq_last_6mths": "credit inquiries in 6 months",
    "loan_amnt": "requested amount (capped by the model)", "purpose": "loan purpose", "home_ownership": "housing",
    "verification_status": "income verification", "revol_util": "revolving credit utilisation (%)",
    "avg_cur_bal": "average balance per account", "pret_sur_revenu": "loan amount / income",
    "encours_sur_revenu": "revolving balance / income", "mensualite_sur_revenu": "monthly payment / income",
    "loan_status": "payment status",
    "emp_annees": "years in current job", "bc_util": "bank card utilisation (%)",
    "total_bc_limit": "total bank card limit", "anciennete_credit": "credit history length (years)",
    "mort_acc": "mortgage accounts", "num_tl_op_past_12m": "accounts opened in 12 months", "ead": "exposure", "int_rate": "interest rate", "issue_d": "issue date",
}


def nom_variable(var):
    """Libellé d'une variable dans la langue courante."""
    return LIBELLES_EN.get(var, var) if anglais() else api.LIBELLES.get(var, var)


def valeur(v):
    """Traduction d'une modalité (objet du prêt, statut...)."""
    if anglais():
        return VALEURS_EN.get(str(v), str(v))
    return VALEURS.get(str(v), str(v))


def valeur_texte(var, v):
    if pd.isna(v):
        return T("non renseigné", "not provided")
    if not isinstance(v, (int, float, np.integer, np.floating)):
        return valeur(v)
    if var in DOLLARS:
        return usd(v)
    if var in POURCENTS:
        return pct(v)
    if var in RATIOS:
        return pct(100 * v)
    return nombre(v, 0) if float(v).is_integer() else nombre(v, 2)


def libelle(var):
    texte = nom_variable(var).replace(" (%)", "").replace(" (plafonné par le modèle)", "").replace(" (capped by the model)", "")
    return texte[0].upper() + texte[1:]


@lru_cache(maxsize=None)
def reperes(var):
    """Pour une variable numérique : valeurs, médiane et bornes des cinq groupes."""
    v = port[var].astype(float).to_numpy()
    connus = v[np.isfinite(v)]
    bornes = np.unique(np.quantile(connus, [0, .2, .4, .6, .8, 1], method="lower"))
    return v, float(np.median(connus)), bornes, float(np.quantile(connus, .01)), float(np.quantile(connus, .99))


@lru_cache(maxsize=None)
def textes(var):
    return port[var].astype(str).to_numpy()


def comparaison(var, v):
    """Prêts comparables pour cette variable et leur PD moyenne."""
    if pd.isna(v):
        groupe = port[var].isna().to_numpy()
        return T("information non renseignée", "information not provided"), T("les dossiers sans cette information", "applications without this information"), groupe, None
    if not pd.api.types.is_numeric_dtype(port[var]):
        groupe = textes(var) == str(v)
        part = 100 * groupe.mean()
        return (T(f"{pct(part, 0)} des prêts sont dans ce cas", f"{pct(part, 0)} of loans are in this case"),
                T("les prêts de la même catégorie", "loans in the same category"), groupe, None)
    tous, mediane, bornes, p1, p99 = reperes(var)
    x = float(v)
    i = int(np.clip(np.searchsorted(bornes, x, side="right") - 1, 0, max(len(bornes) - 2, 0)))
    bas, haut = bornes[i], bornes[min(i + 1, len(bornes) - 1)]
    dernier = i >= len(bornes) - 2
    groupe = (tous >= bas) & ((tous <= haut) if dernier else (tous < haut))
    if x > mediane:
        position = T("au-dessus de la médiane", "above the median") + f" ({valeur_texte(var, mediane)})"
    elif x < mediane:
        position = T("en dessous de la médiane", "below the median") + f" ({valeur_texte(var, mediane)})"
    else:
        position = T("égal à la médiane du portefeuille", "equal to the portfolio median")
    description = (T("les prêts comparables", "comparable loans") + f" ({valeur_texte(var, bas)} " + T("à", "to")
                   + f" {valeur_texte(var, haut)})")
    return position, description, groupe, (x < p1 or x > p99)


def raisons(identifiant):
    x = port.loc[[identifiant], api.feats]
    contrib = api.modele.predict(x, pred_contrib=True)[0][:-1]
    total = float(np.abs(contrib).sum()) or 1.0
    moyenne = 100 * float(np.nanmean(PD))
    out = {"aggravants": [], "attenuants": []}
    for j in np.argsort(-np.abs(contrib)):
        cle = "aggravants" if contrib[j] > 0 else "attenuants"
        if len(out[cle]) >= (4 if cle == "aggravants" else 3) or abs(contrib[j]) / total < 0.02:
            continue
        var, v = api.feats[j], x.iloc[0, j]
        position, description, groupe, _ = comparaison(var, v)
        phrase = f"{position[0].upper()}{position[1:]}."
        if groupe.any():
            pd_groupe = 100 * float(np.nanmean(PD[groupe]))
            phrase += T(f" Dans {description}, la PD moyenne est de {pct(pd_groupe)} contre {pct(moyenne)} au total.",
                        f" Among {description}, the average PD is {pct(pd_groupe)} versus {pct(moyenne)} overall.")
        med = None if pd.isna(v) or not pd.api.types.is_numeric_dtype(port[var]) else reperes(var)[1]
        sens = 1 if cle == "aggravants" else -1
        surprend = med is not None and var in SENS and (float(v) - med) * SENS[var] * sens > 0
        if groupe.any():
            surprend = surprend or (pd_groupe - moyenne) * sens < -0.05
        if surprend:
            phrase += T(" Le sens peut surprendre : le modèle juge cette variable en combinaison avec les autres, "
                        "pas isolément.",
                        " The direction may look surprising: the model reads this variable together with the others, "
                        "not on its own.")
        out[cle].append({"titre": libelle(var) + T(" : ", ": ") + valeur_texte(var, v), "texte": phrase,
                         "poids": round(100 * abs(float(contrib[j])) / total, 1)})
    return out


def niveau(rang):
    if rang < 25:
        return T("faible", "Low"), "bien"
    if rang < 60:
        return T("modéré", "Moderate"), "neutre"
    if rang < 85:
        return T("élevé", "High"), "mal"
    return T("très élevé", "Very high"), "mal"


def resume(ligne, rang, r):
    pd_pret, moyenne = float(ligne["pd"]), float(np.nanmean(PD))
    nom, ton = niveau(rang)
    phrase = T(f"Risque {nom} à l'octroi : le modèle estime la probabilité de défaut à {pct(100 * pd_pret)}, "
               f"soit {nombre(pd_pret / moyenne)} fois la moyenne du portefeuille. Ce prêt est plus risqué que "
               f"{pct(rang, 0)} des prêts.",
               f"{nom} risk at origination: the model estimates the probability of default at {pct(100 * pd_pret)}, "
               f"{nombre(pd_pret / moyenne)} times the portfolio average. This loan is riskier than {pct(rang, 0)} of loans.")
    liste = r["aggravants"] if rang >= 60 else r["attenuants"] if rang < 25 else []
    if liste:
        motifs = " ; ".join(debut_minuscule(f["titre"]) for f in liste[:3])
        intro = (T(" Principales raisons : ", " Main reasons: ") if rang >= 60
                 else T(" Il est rassurant surtout grâce à : ", " It is reassuring mainly thanks to: "))
        phrase += intro + motifs + "."
    elif r["aggravants"] and r["attenuants"]:
        a, b = debut_minuscule(r["aggravants"][0]["titre"]), debut_minuscule(r["attenuants"][0]["titre"])
        phrase += T(f" Le principal point faible ({a}) est compensé par {b}.",
                    f" The main weak point ({a}) is offset by {b}.")
    stage = int(ligne["stage"])
    if stage == 3:
        statut = valeur(ligne["loan_status"])
        phrase += T(f" Surtout, il est aujourd'hui classé en stage 3 (statut : {statut}) : la situation actuelle "
                    "pèse désormais bien plus que l'estimation d'origine.",
                    f" Above all, it is now classified as stage 3 (status: {statut}): the current situation now "
                    "matters far more than the original estimate.")
        ton = "mal"
    elif stage == 2:
        phrase += T(" Depuis l'octroi, un signal de retard l'a fait passer en stage 2.",
                    " Since origination, a delinquency signal has moved it to stage 2.")
        ton = "mal"
    return {"niveau": nom, "ton": ton, "texte": phrase}


def provision(identifiant):
    """Pourquoi ce montant : exposition et probabilité, comparées au prêt médian."""
    ligne = port.loc[identifiant]
    ead, ecl = float(ligne["ead"]), float(ligne["ecl_final"])
    med_ead, med_ecl = float(np.median(EAD)), float(np.median(ECL))
    base = api.LGD * ead
    pdi = ecl / base if base else 0.0
    med_pdi = float(np.median(ECL[EAD > 0] / (api.LGD * EAD[EAD > 0])))
    phrases = [T(f"La provision est de {usd(ecl)}, à comparer à {usd(med_ecl)} pour le prêt médian.",
                 f"The provision is {usd(ecl)}, compared with {usd(med_ecl)} for the median loan.")]
    if med_ead > 0 and med_pdi > 0 and ead > 0:
        phrases.append(T(f"Exposition : {usd(ead)}, soit {nombre(ead / med_ead)} fois le prêt médian.",
                         f"Exposure: {usd(ead)}, {nombre(ead / med_ead)} times the median loan."))
        phrases.append(T(f"Probabilité de perte retenue : {pct(100 * pdi)}, soit {nombre(pdi / med_pdi)} fois la valeur médiane.",
                         f"Loss probability used: {pct(100 * pdi)}, {nombre(pdi / med_pdi)} times the median value."))
    stage = int(ligne["stage"])
    if stage > 1:
        sains = ECL[(STAGE == 1) & (EAD > 0)] / (api.LGD * EAD[(STAGE == 1) & (EAD > 0)])
        a_stage_1 = float(np.median(sains)) * base
        phrases.append(T(f"Avec la probabilité médiane d'un prêt sain, la même exposition serait provisionnée à environ "
                         f"{usd(a_stage_1)}. Le stage {stage} explique l'essentiel de l'écart.",
                         f"With the median probability of a performing loan, the same exposure would be provisioned at about "
                         f"{usd(a_stage_1)}. Stage {stage} explains most of the gap."))
    return phrases


def limites(ligne):
    out = [T("Les raisons décrivent le raisonnement du modèle, pas des causes établies.",
             "These reasons describe how the model reasons, not established causes.")]
    reel, vu = float(ligne["funded_amnt"]), float(ligne["loan_amnt"])
    if vu < reel - 1:
        out.insert(0, T(f"Montant réel de {usd(reel)} mais le modèle n'en voit que {usd(vu)} (plafond d'apprentissage).",
                        f"Actual amount is {usd(reel)} but the model only sees {usd(vu)} (training cap)."))
    vides = [libelle(v) for v in api.feats if pd.isna(ligne[v])]
    if vides:
        out.insert(0, T("Informations non renseignées : ", "Missing information: ") + ", ".join(vides) + ".")
    extremes = [libelle(v) for v in api.feats
                if pd.api.types.is_numeric_dtype(port[v]) and not pd.isna(ligne[v])
                and comparaison(v, ligne[v])[3]]
    if extremes:
        out.insert(0, T("Valeurs très inhabituelles, où le modèle est moins fiable : ",
                        "Very unusual values, where the model is less reliable: ") + ", ".join(extremes) + ".")
    return out


def leviers(identifiant, simuler, autorises):
    """Ce que le modèle annoncerait si un point faible était ramené à la médiane."""
    x = port.loc[[identifiant], api.feats]
    contrib = api.modele.predict(x, pred_contrib=True)[0][:-1]
    pistes, changements = [], {}
    for var in autorises:
        if var not in api.feats or contrib[api.feats.index(var)] <= 0 or pd.isna(x[var].iloc[0]):
            continue
        mediane = round(reperes(var)[1], 2)
        # On ne propose que des changements dans le sens du bon sens (ex. jamais « empruntez plus »)
        if (mediane - float(x[var].iloc[0])) * SENS[var] <= 0:
            continue
        r = simuler(identifiant, {var: mediane})
        if r["avant"] - r["apres"] >= 0.3:
            avant_t, apres_t = valeur_texte(var, x[var].iloc[0]), valeur_texte(var, mediane)
            pistes.append({"texte": T(f"{libelle(var)} à {apres_t} au lieu de {avant_t}",
                                      f"{libelle(var)} at {apres_t} instead of {avant_t}"),
                           "apres": r["apres"], "gain": round(r["avant"] - r["apres"], 2), "var": var, "cible": mediane})
    pistes.sort(key=lambda p: -p["gain"])
    for p in pistes[:3]:
        changements[p["var"]] = p["cible"]
    ensemble = simuler(identifiant, changements)["apres"] if len(changements) > 1 else None
    return {"pistes": [{k: p[k] for k in ("texte", "apres", "gain")} for p in pistes[:3]], "ensemble": ensemble}


def diagnostic(identifiant, rang, simuler, autorises):
    ligne = port.loc[identifiant]
    r = raisons(identifiant)
    return {"resume": resume(ligne, rang, r), **r, "provision": provision(identifiant),
            "leviers": leviers(identifiant, simuler, autorises), "limites": limites(ligne)}


# ---------- pourquoi un groupe de prêts est plus ou moins provisionné ----------

def moyenne(colonne, m):
    v = port[colonne].astype(float).to_numpy()[m]
    w = EAD[m]
    ok = np.isfinite(v)
    return float((v[ok] * w[ok]).sum() / w[ok].sum()) if w[ok].sum() else float("nan")


def decomposer(m):
    """Écart de couverture avec le portefeuille = effet « répartition par stage » + effet « risque à stage égal ».
    La somme des deux redonne exactement l'écart."""
    tous = np.ones(len(port), bool)

    def profil(masque):
        total = EAD[masque].sum()
        parts, taux = np.zeros(3), np.full(3, np.nan)
        for k, s in enumerate((1, 2, 3)):
            g = masque & (STAGE == s)
            e = EAD[g].sum()
            parts[k] = e / total if total else 0
            if e:
                taux[k] = ECL[g].sum() / e
        return parts, taux, (ECL[masque].sum() / total if total else 0)

    pg, tg, cg = profil(tous)
    ps, ts, cs = profil(m)
    tg = np.nan_to_num(tg)
    ts = np.where(np.isnan(ts), tg, ts)
    stage = float(((ps - pg) * tg).sum())
    risque = float((ps * (ts - tg)).sum())
    return 100 * cs, 100 * cg, 100 * stage, 100 * risque, 100 * ps[2], 100 * pg[2]


CARACTERISTIQUES = [("pd", ("PD à l'octroi", "PD at origination"), lambda v: pct(100 * v)),
                    ("fico_range_low", ("score FICO", "FICO score"), lambda v: nombre(v, 0)),
                    ("dti", ("taux d'endettement", "debt-to-income"), lambda v: pct(v)),
                    ("annual_inc", ("revenu annuel", "annual income"), lambda v: usd(v)),
                    ("loan_amnt", ("montant", "amount"), lambda v: usd(v))]


def differences(m, reference):
    """Les trois caractéristiques qui séparent le plus deux groupes (écarts relatifs)."""
    ecarts = []
    for col, nom, fmt in CARACTERISTIQUES:
        a, b = moyenne(col, m), moyenne(col, reference)
        ecart_type = float(np.nanstd(port[col].astype(float)))
        if np.isfinite(a) and np.isfinite(b) and ecart_type:
            ecarts.append((abs(a - b) / ecart_type, T(f"{nom[0]} de {fmt(a)} contre {fmt(b)}", f"{nom[1]} of {fmt(a)} versus {fmt(b)}")))
    return [t for e, t in sorted(ecarts, reverse=True)[:3] if e >= 0.08]


def segments(dim):
    return segments_calcules(dim, LANGUE.get())


@lru_cache(maxsize=32)
def segments_calcules(dim, langue):
    valeurs = textes(dim) if dim != "stage" else STAGE.astype(str)
    tous = np.ones(len(port), bool)
    out = []
    for nom in np.unique(valeurs):
        m = valeurs == nom
        if m.sum() < 30 or not EAD[m].sum():
            continue
        cs, cg, stage, risque, s3, s3g = decomposer(m)
        ecart = cs - cg
        texte = T(f"Couverture de {pct(cs, 2)} contre {pct(cg, 2)} au total ({signe(ecart)} pt).",
                  f"Coverage of {pct(cs, 2)} versus {pct(cg, 2)} overall ({signe(ecart)} pt).")
        if abs(ecart) >= 0.05:
            if stage * risque < 0:
                texte += T(f" Deux effets s'opposent : répartition par stage {signe(stage)} pt, risque à stage égal {signe(risque)} pt.",
                           f" Two effects offset each other: stage mix {signe(stage)} pt, risk within stage {signe(risque)} pt.")
            elif abs(stage) > abs(risque):
                texte += T(f" Surtout parce que la part en défaut (stage 3) est de {pct(s3)} contre {pct(s3g)}.",
                           f" Mainly because the defaulted share (stage 3) is {pct(s3)} versus {pct(s3g)}.")
            else:
                texte += T(" Surtout parce que, à stage égal, ces prêts sont " + ("plus" if risque > 0 else "moins") + " risqués.",
                           " Mainly because, within the same stage, these loans are " + ("more" if risque > 0 else "less") + " risky.")
        diff = differences(m, tous) if dim != "stage" else []
        if diff:
            texte += T(" Profil moyen : ", " Average profile: ") + " ; ".join(diff) + "."
        out.append({"segment": str(nom), "couverture": round(cs, 2), "ecart": round(ecart, 2),
                    "stage": round(stage, 2), "risque": round(risque, 2), "prets": int(m.sum()), "texte": texte})
    return sorted(out, key=lambda s: -s["ecart"])


CRITERES = {"pd_max": ("PD maximale", "maximum PD"), "fico_min": ("score FICO minimal", "minimum FICO score"),
            "dti_max": ("endettement maximal", "maximum debt-to-income"), "montant_max": ("montant maximal", "maximum amount"),
            "sans_pe": ("exclusion des petites entreprises", "small business exclusion")}


def politique(m, seuls):
    """Pourquoi une politique d'octroi donne ce résultat. `seuls` : masque conservé par chaque critère pris isolément."""
    total = EAD.sum()
    ecartes = ~m
    if not m.any():
        return [T("Aucun prêt ne respecte tous les critères à la fois : relâchez-en au moins un.",
                  "No loan meets all criteria at once: relax at least one.")]
    if not ecartes.any():
        return [T("Aucun prêt n'est écarté : le portefeuille alternatif est identique au portefeuille actuel. "
                  "Resserrez un critère pour voir son effet.",
                  "No loan is excluded: the alternative portfolio is identical to the current one. "
                  "Tighten a criterion to see its effect.")]
    cov = lambda g: 100 * ECL[g].sum() / EAD[g].sum() if EAD[g].sum() else 0.0
    avant, apres, hors = cov(np.ones(len(port), bool)), cov(m), cov(ecartes)
    if apres < avant - 0.005:
        sens = T("baisse", "falls")
    elif apres > avant + 0.005:
        sens = T("monte", "rises")
    else:
        sens = T("ne bouge presque pas", "barely moves")
    n, part = nombre(ecartes.sum(), 0), pct(100 * EAD[ecartes].sum() / total)
    phrases = [T(f"La couverture {sens} : {pct(avant, 2)} → {pct(apres, 2)}. La raison : les {n} prêts écartés "
                 f"({part} de l'exposition) sont couverts à {pct(hors, 2)}, contre {pct(apres, 2)} pour les prêts conservés.",
                 f"Coverage {sens}: {pct(avant, 2)} → {pct(apres, 2)}. The reason: the {n} excluded loans "
                 f"({part} of exposure) are covered at {pct(hors, 2)}, versus {pct(apres, 2)} for the loans kept.")]
    _, _, stage, risque, _, _ = decomposer(m)
    phrases.append(T(f"Sur les {signe(apres - avant)} pt d'écart, {signe(risque)} pt vient du risque à stage égal et "
                     f"{signe(stage)} pt de la répartition par stage.",
                     f"Of the {signe(apres - avant)} pt change, {signe(risque)} pt comes from risk within stage and "
                     f"{signe(stage)} pt from the stage mix."))
    diff = differences(ecartes, m)
    if diff:
        phrases.append(T("Les prêts écartés diffèrent des conservés par : ", "Excluded loans differ from kept ones by: ")
                       + " ; ".join(diff) + ".")
    poids = sorted(((100 * EAD[~g].sum() / total, c) for c, g in seuls.items() if (~g).any()), reverse=True)
    if poids:
        phrases.append(T("Critères actifs, pris un par un : ", "Active criteria, one at a time: ") + " ; ".join(
            T(f"{CRITERES[c][0]} écarte {pct(p)} de l'exposition", f"{CRITERES[c][1]} excludes {pct(p)} of exposure")
            for p, c in poids) + ".")
    ta, tb = moyenne("int_rate", np.ones(len(port), bool)), moyenne("int_rate", m)
    if tb < ta - 0.005:
        phrases.append(T(f"En contrepartie, le taux d'intérêt moyen perçu passe de {pct(ta, 2)} à {pct(tb, 2)} : "
                         "moins de risque signifie aussi moins de revenu par dollar prêté.",
                         f"In return, the average interest rate earned goes from {pct(ta, 2)} to {pct(tb, 2)}: "
                         "less risk also means less income per dollar lent."))
    return phrases
