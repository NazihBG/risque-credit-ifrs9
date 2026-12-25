"""Vérifie que les fichiers de Kaggle redonnent les mêmes résultats en local."""
from pathlib import Path

import joblib
import numpy as np

DOSSIER = Path(__file__).resolve().parent / "kaggle" / "agent"


def charger(nom):
    return joblib.load(DOSSIER / f"{nom}.joblib")


modele, platt, feats = charger("modele"), charger("platt"), charger("feats")
port, ecl2 = charger("port"), charger("ecl2")
print(f"Chargement OK : {len(port):,} prêts, {len(feats)} variables")

# 1. La provision totale doit être retrouvée
stage2 = port["stage"] == 2
assert stage2.sum() == len(ecl2), "Stage 2 et ecl2 ne correspondent pas"
ecl = port["ecl"].astype(float).to_numpy().copy()
ecl[stage2.to_numpy()] = np.asarray(ecl2, dtype=float)
total = ecl.sum() / 1e6
print(f"Provision totale : {total:.1f} M$ (attendu 247.6)")

# 2. La PD recalculée doit être identique à celle de Kaggle (prêts en stage 1)
echantillon = port[port["stage"] == 1].sample(5000, random_state=42)
brut = np.clip(modele.predict(echantillon[list(feats)]), 1e-7, 1 - 1e-7)
pd_locale = platt.predict_proba(np.log(brut / (1 - brut)).reshape(-1, 1))[:, 1]
ecart = np.abs(pd_locale - echantillon["pd"].to_numpy()).max()
print(f"Écart maximal de PD avec Kaggle : {ecart:.2e}")

reussi = abs(total - 247.6) < 0.05 and ecart < 1e-6
print("\nRÉSULTAT : OK" if reussi else "\nRÉSULTAT : ÉCART À ANALYSER")
