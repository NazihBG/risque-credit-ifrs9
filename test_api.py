"""Tests de l'API sur les données réelles du dossier kaggle/agent."""
import pytest
from fastapi.testclient import TestClient

from api import app

client = TestClient(app)


def lire(url, code=200):
    reponse = client.get(url)
    assert reponse.status_code == code, reponse.text
    return reponse.json()


def test_sante():
    r = lire("/sante")
    assert r["statut"] == "ok" and r["prets"] == 586573


def test_provision_identique_au_notebook():
    r = lire("/portefeuille")
    assert r["provision_totale"] / 1e6 == pytest.approx(247.6, abs=0.05)


def test_totaux_egaux_a_la_somme_des_stages():
    r = lire("/portefeuille")
    for cle in ("exposition", "provision"):
        somme = sum(s[cle] for s in r["par_stage"])
        assert somme == pytest.approx(r[f"{cle}_totale"], abs=1)


def test_couverture_croissante_avec_le_stage():
    c = [s["couverture"] for s in lire("/portefeuille")["par_stage"]]
    assert c == sorted(c) and 0 < c[0] and c[-1] <= 1


@pytest.mark.parametrize("stage", [1, 2, 3])
def test_coherence_des_prets_les_plus_provisionnes(stage):
    prets = lire(f"/prets?stage={stage}&limite=20")
    assert [p["provision"] for p in prets] == sorted((p["provision"] for p in prets), reverse=True)
    for p in prets:
        fiche = lire(f"/prets/{p['id']}")
        assert fiche["stage"] == stage
        assert 0 <= fiche["pd_a_l_octroi"] <= 1
        assert 0 <= fiche["provision"] <= fiche["exposition"] + 0.01
        assert fiche["exposition"] <= fiche["montant_initial"] + 0.01


def test_explication_triee_par_importance():
    i = lire("/prets?limite=1")[0]["id"]
    facteurs = lire(f"/prets/{i}/explication?nombre=5")["facteurs"]
    poids = [abs(f["contribution"]) for f in facteurs]
    assert len(facteurs) == 5 and poids == sorted(poids, reverse=True)


def test_scenarios_ordonnes_et_accents_ignores():
    i = lire("/prets?limite=1&stage=1")[0]["id"]
    montants = [lire(f"/prets/{i}/scenario/{n}")["provision_scenario"]
                for n in ("favorable", "central", "adverse", "severe")]
    assert montants == sorted(montants)
    central = lire(f"/prets/{i}/scenario/central")
    assert central["provision_scenario"] == central["provision_centrale"]


@pytest.mark.parametrize("stage", [1, 2, 3])
def test_scenario_jamais_au_dessus_de_l_exposition(stage):
    for pret in lire(f"/prets?limite=20&stage={stage}"):
        for nom in ("favorable", "central", "adverse", "severe"):
            r = lire(f"/prets/{pret['id']}/scenario/{nom}")
            assert 0 <= r["provision_scenario"] <= pret["exposition"] + 0.01


@pytest.mark.parametrize("url,code", [
    ("/prets/-1", 404),
    ("/prets/abc", 422),
    ("/prets?stage=4", 422),
    ("/prets?limite=1000", 422),
])
def test_entrees_invalides(url, code):
    lire(url, code)


def test_scenario_inconnu():
    i = lire("/prets?limite=1")[0]["id"]
    lire(f"/prets/{i}/scenario/inexistant", 404)


def test_lecture_seule():
    assert client.post("/portefeuille").status_code == 405
