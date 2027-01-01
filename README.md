<p align="center"><img src="assets/cover.svg" width="100%" alt="Risque de crédit IFRS 9 : AUC 0,681" /></p>

# Risque de crédit et IFRS 9 : modélisation de la PD, provisionnement, RAG et agent

Chaîne complète sur les prêts Lending Club à 36 mois : **octroi → probabilité de défaut → provision IFRS 9 → scénarios → assistant interrogeant le portefeuille et la norme**, avec une évaluation à chaque étage, y compris quand elle est défavorable.

`Python` · `LightGBM` · `SHAP` · `IFRS 9` · `RAG` · `LangGraph` · `Qwen2.5`

## Sommaire

1. [Synthèse](#1-synthèse)
2. [Architecture](#2-architecture)
3. [Données et protocole](#3-données-et-protocole)
4. [Modèle de PD](#4-modèle-de-pd)
5. [Provision IFRS 9](#5-provision-ifrs-9)
6. [Suivi du modèle](#6-suivi-du-modèle)
7. [RAG sur la norme](#7-rag-sur-la-norme-ifrs-9)
8. [Agent](#8-agent)
9. [Cockpit et API](#9-cockpit-et-api)
10. [Limites](#10-limites)
11. [Feuille de route](#11-feuille-de-route)
12. [Reproduction](#12-reproduction)

## 1. Synthèse

| Domaine | Résultat principal | Lecture |
|---|---|---|
| Discrimination (test 2015) | AUC 0,681 (IC 0,678–0,684), KS 0,264 | Modeste mais stable ; scorecard à 0,667 |
| Calibration (test 2015) | PD 13,45 % prédite, 14,89 % observée | Sous-estimation, surtout au-delà de 10 % de PD |
| Provision au 31/12/2018 | 247,6 M$ (central), 268,4 M$ (pondéré) | 382,2 M$ en scénario sévère (+54 %) |
| Concentration | 10 % des prêts = 61 % de la provision | Suivi ciblé possible |
| RAG, recherche (20 questions neuves) | recall@5 0,600 ; agentique 0,700 | Gain non concluant, coût en temps élevé |
| Agent (12 questions neuves) | 7/12 avec routage LLM | Insuffisant pour un usage autonome |

## 2. Architecture

```mermaid
flowchart LR
    A[Prêts Lending Club] --> B[Préparation et variables]
    B --> C[Scorecard WOE]
    B --> D[LightGBM monotone + calibration]
    D --> E[ECL IFRS 9 : 3 stages]
    M[Scénarios macro] --> E
    N[Norme IFRS 9] --> F[Recherche hybride + reranker]
    F --> G[Réponse à citations vérifiées]
    E --> H[Agent LangGraph]
    G --> H
    D --> H
```

## 3. Données et protocole

- **Source :** Lending Club, prêts acceptés 2007–2018 (données publiques Kaggle).
- **Périmètre :** prêts à 36 mois, pour disposer d'un résultat final observable.
- **Découpage temporel :** développement sur 2013–2014, test sur les prêts émis en 2015. Ce choix reproduit la situation réelle : prédire l'avenir à partir du passé.
- **Prévention des fuites :** le modèle n'utilise que les informations disponibles à l'octroi.
- **Discipline d'évaluation :** les jeux de test sont distincts des jeux de mise au point, et aucun réglage n'est fait d'après leurs résultats.

## 4. Modèle de PD

### 4.1 Deux modèles comparés

- **Scorecard WOE + régression logistique :** la référence bancaire, lisible.
- **LightGBM avec contraintes de monotonie**, hyperparamètres optimisés avec Optuna, puis **calibration de Platt**. Les contraintes empêchent des effets contraires au bon sens économique.

| Mesure | Validation | Test 2015 |
|---|---|---|
| AUC LightGBM | 0,677 | 0,681 |
| AUC scorecard | 0,662 | 0,667 |

Le gain du modèle complexe est **faible** (environ 0,014 d'AUC). Une banque pourrait légitimement préférer la scorecard pour sa lisibilité.

### 4.2 Explicabilité

Les contributions SHAP placent en tête le score FICO, le nombre de comptes ouverts sur 24 mois et le revenu annuel.

![Variables les plus influentes](resultats/04_variables.png)

### 4.3 Traduction économique

Seuil d'acceptation fixé **avant** le test :

| Indicateur | Sans seuil | Avec seuil |
|---|---|---|
| Pertes | 274,0 M$ | 169,1 M$ (-38 %) |
| Profit | 229,8 M$ | 212,4 M$ |
| Rendement | 6,34 % | 7,21 % |

Le seuil **améliore le rendement mais réduit le profit total** : le choix dépend de l'appétit au risque et du coût du capital.

## 5. Provision IFRS 9

### 5.1 Règles de classement

| Stage | Règle du projet | Horizon de perte |
|---|---|---|
| 1 | Paiements à jour | 12 mois |
| 2 | Période de grâce ou retard de 16 à 30 jours | Durée de vie |
| 3 | Retard de plus de 30 jours ou défaut | Actif déprécié |

Le stage 2 est plus prudent que la présomption des 30 jours (§ 5.5.11). Le stage 3 est nettement plus strict que la présomption des 90 jours (§ B5.5.37). **Ces deux écarts sont des choix à justifier devant un validateur.**

### 5.2 Résultats au 31/12/2018 (586 573 prêts)

| Stage | Exposition (M$) | Provision (M$) | Couverture |
|---|---|---|---|
| 1 | 4 474,2 | 143,8 | 3,2 % |
| 2 | 59,1 | 11,1 | 18,7 % |
| 3 | 104,4 | 92,7 | 88,7 % |
| **Total** | **4 637,7** | **247,6** | **5,3 %** |

La LGD retenue est de 88,7 %. La provision de stage 2 est sensible aux hypothèses (13 à 39 M$ selon l'analyse de sensibilité).

![Exposition, provision et couverture par stage](resultats/01_stages.png)

### 5.3 Scénarios macroéconomiques

Scénarios construits à partir du chômage (série FRED) avec un choc sur la LGD.

| Favorable | Central | Adverse | Sévère | Pondéré |
|---|---|---|---|---|
| 237,7 M$ | 247,6 M$ | 294,3 M$ | 382,2 M$ | 268,4 M$ |

L'asymétrie est nette : -4 % dans le favorable, +54 % dans le sévère.

![Provision selon le scénario](resultats/02_scenarios.png)

### 5.4 Backtest 2015

| | Prévu | Observé |
|---|---|---|
| Défauts | 8 215 | 8 602 |
| Pertes | 59,1 M$ | 67,5 M$ |

La sous-estimation des pertes (environ 12 %) va dans le même sens que celle de la PD.

### 5.5 Concentration et segments

![Concentration de la provision](resultats/03_concentration.png)

L'objet `small_business` cumule la PD la plus élevée (20,8 %), la couverture la plus forte (9,9 %) et un classement plus faible (AUC 0,611).

![Couverture par objet du prêt](resultats/05_segments_purpose.png)
![Couverture par logement](resultats/05_segments_home_ownership.png)
![Couverture par vérification du revenu](resultats/05_segments_verification_status.png)

Les revenus vérifiés présentent un risque plus élevé. L'hypothèse d'une vérification ciblée sur les dossiers fragiles reste **à confirmer**. Cette analyse est descriptive et ne constitue pas un test d'équité.

## 6. Suivi du modèle

![Calibration et dérive](resultats/07_calibration_derive.png)

- **Stabilité 2015 :** PSI du score de 0,016.
- **Portefeuille 2018 :** l'utilisation des cartes et du crédit renouvelable approche 0,15–0,16 (zone à surveiller). L'écart mêle dérive et biais de survie.
- **Actions proposées :** recalibrer les profils risqués, suivre ces deux variables, surveiller les segments en écart.

Tableaux détaillés : [par année](resultats/performance_par_annee.csv), [par segment](resultats/performance_par_segment.csv), [dérive](resultats/derive_psi.csv).

## 7. RAG sur la norme IFRS 9

### 7.1 Chaîne de traitement

- Règlement (UE) 2016/2067, version française : 457 paragraphes, 664 extraits.
- Recherche hybride : BM25 (racinisation française) et plongements `bge-m3`, fusion des rangs.
- Glossaire métier, suivi des renvois entre paragraphes, reranker `bge-reranker-v2-m3`.
- Génération avec `Qwen2.5-7B-Instruct` (4 bits) : chaque réponse désigne ses phrases preuves, vérifiées par le code puis par un juge LLM. Sinon, le système s'abstient.

### 7.2 Boucle agentique

Un graphe LangGraph découpe la question, fait juger les extraits, puis relance une recherche ciblée (5 au maximum). Les deux premiers résultats de la recherche simple sont protégés. La boucle est testée contre les réponses illisibles et les numéros inventés.

### 7.3 Évaluation

| Jeu | recall@5 |
|---|---|
| Mise au point (28 questions) | 0,839 |
| Premier test tenu à l'écart (24 questions) | 0,479 |

Test final sur 20 questions neuves :

| Mesure | Simple | Agentique |
|---|---|---|
| recall@5 | 0,600 | 0,700 |
| MRR | 0,504 | 0,550 |
| nDCG@5 | 0,504 | 0,556 |
| Taux de réponse | 60 % | 60 % |
| Paragraphe attendu cité | 35 % | 35 % |
| Temps médian | 12 s | 43 s |

**Conclusion :** 3 questions améliorées en recherche et aucune dégradée, mais l'intervalle du gain de recall inclut zéro. La recherche simple reste le choix par défaut. L'écart entre mise au point et test montre combien une évaluation sur les seules questions de réglage serait trompeuse. L'annotation humaine des réponses reste à faire.

![Recherche et temps de réponse](resultats/06_rag.png)

### 7.4 Pistes écartées après mesure

- **Reformulation de la question par le LLM :** elle pouvait changer le sens.
- **Index de questions générées :** recherche dégradée.

## 8. Agent

Quatre outils : fiche d'un prêt, explication de la PD, perte selon un scénario (approximation par le ratio du portefeuille) et recherche dans la norme.

| Routage | Mise au point (26 cas) | Test neuf (12 cas) |
|---|---|---|
| Mots-clés | 21/26 | 5/12 |
| LLM | 25/26 | 7/12 (IC 0,32–0,81) |

**Incident instructif :** une première version annonçait le montant d'un prêt comme sa provision. Le contrôle automatique ne le voyait pas, car le nombre existait bien. Désormais, **tous les montants sont calculés, libellés et écrits par le code**.

## 9. Cockpit et API

Interface locale en React, servie par FastAPI, sur les 586 573 prêts. Lecture seule, accessible uniquement depuis la machine (`127.0.0.1`), en français ou en anglais.

| Page | Ce qu'elle apporte |
|---|---|
| Plateforme de portefeuille | 3 240 politiques d'octroi comparées au portefeuille actuel, avec la raison de chaque écart |
| Comité des risques | Indicateurs clés, concentration, note de synthèse téléchargeable |
| Portefeuille | Couverture par segment, décomposée entre répartition par stage et risque à stage égal |
| Stress tests | Pondération des scénarios et sensibilité PD, LGD, EAD |
| Prêt à 360° | Diagnostic rédigé : facteurs de risque, calcul de la provision, fiche téléchargeable |
| Simulateur d'octroi | Effet d'une modification du dossier sur la PD |
| Qualité des données, validation, méthode | Contrôles de cohérence, backtest, dérive, traçabilité des fichiers |

### Aperçu

**Plateforme de portefeuille** : politique d'octroi prudente comparée au portefeuille actuel.

![Plateforme de portefeuille](captures/plateforme.jpg)

**Diagnostic d'un prêt** : le résultat et ses raisons.

![Diagnostic d'un prêt](captures/diagnostic.jpg)

**Comité des risques** : indicateurs clés et points d'attention.

![Synthèse pour le comité des risques](captures/comite.jpg)

Les explications sont construites à partir des contributions SHAP et de comparaisons dans le portefeuille (`explications.py`), sans IA générative. Elles décrivent le raisonnement du modèle, pas des causes établies.

```
pip install -r requirements.txt
python cockpit.py                     # interface : http://127.0.0.1:8000
uvicorn api:app --host 127.0.0.1      # API seule, documentation sur /docs
python -m pytest -q test_api.py       # 18 tests
```

Le cockpit et l'API lisent les modèles exportés dans `kaggle/agent/`, non inclus dans ce dépôt. L'interface est déjà compilée dans `cockpit.html` ; pour la recompiler : `cd web && npm ci && npm run build`.

## 10. Limites

- Le classement en stages ignore la hausse de la PD depuis l'octroi, pourtant centrale dans IFRS 9.
- La PD repose sur des données d'octroi, sans comportement ultérieur.
- Prêts à la consommation américains : les résultats ne se transposent pas à un portefeuille européen.
- Norme dans sa version de 2016, sans les amendements ultérieurs ; recherche limitée à la dépréciation (§ 5.5, B5.5, annexe A).
- Paragraphes attendus non validés par un expert.
- Échantillons de test du RAG et de l'agent petits.
- Le modèle voit un montant plafonné à 35 000 $ (16 934 prêts du portefeuille sont au-delà).
- Dans le notebook, la perte d'un prêt sous scénario annoncée par l'agent peut dépasser son exposition ; l'API et le cockpit corrigent ce point.
- Dans le cockpit, la provision d'un prêt sous scénario est une approximation pour les stages 1 et 2.

## 11. Feuille de route

- [ ] Annotation humaine et accord avec le juge LLM
- [ ] Critère de hausse significative du risque fondé sur la PD
- [x] API FastAPI, interface React, tests
- [ ] Docker, intégration continue
- [ ] Rapport de validation et synthèse pour comité des risques

## 12. Reproduction

1. Importer `notebooks/risque_credit_ifrs9.ipynb` dans Kaggle et ajouter le jeu de données Lending Club.
2. Exécuter la partie PD et ECL (CPU).
3. Activer un GPU pour la partie RAG et agent ; la norme est téléchargée par le code.

Les données et les modèles ne sont pas inclus dans ce dépôt.

---

<p align="center"><a href="https://github.com/NazihBG">← Tous mes projets</a></p>
