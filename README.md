# Energy-Efficient LLM Benchmark — V4

Banc de mesure de l'efficacité énergétique de l'inférence des grands modèles de langage sur
NVIDIA A100 (40 / 80 GB) et H200. Le matériel est détecté automatiquement : aucun nom de GPU,
aucune quantité de VRAM, aucun `dtype` n'est codé en dur.

| Livrable | Contenu |
|---|---|
| `Energy_Efficient_LLM_Benchmark_V4.ipynb` | Le notebook, 73 cellules, directement exécutable |
| `requirements_hpc.txt` | Dépendances, avec les précautions propres aux clusters |
| `README.md` | Ce fichier |

---

## 1. Installation

### Sur un cluster HPC

L'environnement PyTorch est en général fourni par le site. **Ne réinstallez pas `torch` par-dessus**
— la version fournie est compilée pour le pilote et l'architecture GPU exacts de la machine.

```bash
# 1. activer l'environnement fourni par le site (exemple)
module load pytorch                 # ou : conda activate /chemin/vers/env/partage

# 2. vérifier ce qui est déjà là
python -c "import torch, transformers; print(torch.__version__, torch.cuda.is_available())"

# 3. compléter uniquement ce qui manque, dans votre espace personnel
pip install --user nvidia-ml-py psutil            # mesure d'énergie précise
```

Le notebook fonctionne même sans `pynvml`, sans `flash-attn`, sans `bitsandbytes`, sans `scipy` :
chaque absence est détectée, signalée, et désactive proprement la fonctionnalité concernée.

### Ailleurs (station de travail, machine virtuelle GPU)

```bash
pip install -r requirements_hpc.txt
# puis décommenter la ligne torch dans le fichier si torch n'est pas déjà installé
```

### Lancement

```bash
jupyter lab Energy_Efficient_LLM_Benchmark_V4.ipynb
```

Sur un cluster avec ordonnanceur, réservez d'abord un GPU (le notebook n'a besoin que d'un seul) :

```bash
srun --gres=gpu:1 --time=04:00:00 --pty bash        # SLURM, exemple
```

---

## 2. Diagnostic : ce que fait le notebook au démarrage

Les six premières parties ne chargent aucun modèle et s'exécutent en moins d'une minute.

| Partie | Vérification |
|---|---|
| PART 1 | Système, disque, réseau, pile `requests`, cache Hugging Face existant |
| PART 2 | GPU réel : nom, VRAM, capacité de calcul, SM, pilote, CUDA, limite de puissance |
| PART 3 | Chaque bibliothèque importée pour de bon, chaque backend sondé séparément |
| PART 4 | Disponibilité réelle de chaque modèle et faisabilité mémoire |

Chaque contrôle porte un statut : **OK**, **WARNING**, **BLOCKER**. Seuls les bloquants réels
(aucun GPU, PyTorch inutilisable) empêchent les campagnes — et même alors, les parties d'analyse
restent utilisables sur des résultats antérieurs.

Ensuite, deux fonctions confirment que la chaîne tient :

- `SELF_TEST()` — douze contrôles de plomberie en quelques secondes, sans charger de modèle :
  chemins, schéma, gains, tableaux vides, figures, JSONL, statuts d'échec simulés.
- `run_validation()` — dix niveaux (`LEVEL 0` environnement → `LEVEL 9` campagne complète) exécutés
  sur le plus petit modèle disponible, huit tokens, une répétition. Une à deux minutes.

**Un niveau qui échoue n'interdit rien.** Il indique quelle partie du notebook sera dégradée. Si
l'énergie n'est pas mesurable, les temps et débits le restent, et les colonnes énergétiques valent
`NaN` avec le statut `ENERGY_UNAVAILABLE`.

---

## 3. Les quatre réglages qui comptent

Tout se trouve dans la cellule **PART 0 — CONFIGURATION**. Aucun paramètre expérimental n'est caché
ailleurs dans le notebook.

### `GPU_INDEX`

```python
GPU_INDEX = 0        # index du GPU utilisé
```

Un seul GPU est utilisé, jamais plusieurs automatiquement. Sur un nœud multi-GPU, `nvidia-smi -L`
donne les index disponibles. Pour isoler complètement un GPU :

```bash
CUDA_VISIBLE_DEVICES=2 jupyter lab      # le GPU 2 devient l'index 0
```

### `FAST_MODE` et `FULL_CAMPAIGN`

```python
FAST_MODE     = True      # valeur par défaut
FULL_CAMPAIGN = False
```

| Régime | Modèles | Batchs | Contextes | Sorties | Répétitions | Durée indicative |
|---|---|---|---|---|---|---|
| `FAST_MODE = True` | 1 à 2 | 1, 4 | 512, 2048 | 32, 128 | 2 | 20 à 40 min |
| Les deux à `False` | jusqu'à 4 | 1→8 | 512→4096 | 64→256 | 3 | 3 à 6 h |
| `FULL_CAMPAIGN = True` | tous les disponibles | 1→32 | 512→16384 | 32→512 | 3 | 20 à 60 h |

Avant toute campagne, le nombre d'expériences, de modèles, de sous-processus et une estimation de
durée sont affichés. Commencez toujours par `FAST_MODE` : la campagne complète ne devrait être
lancée qu'une fois la chaîne validée sur votre machine.

### `RUN_MODELS`

```python
RUN_MODELS = None                              # sélection automatique
RUN_MODELS = ["qwen25-7b", "llama31-8b"]       # choix explicite
```

Laissé à `None`, le notebook choisit selon le régime, la VRAM détectée et la disponibilité réelle.
Les clés disponibles sont listées par la table du registre (PART 4).

### `LOCAL_FILES_ONLY`

```python
LOCAL_FILES_ONLY = False    # téléchargement autorisé, repli sur le cache si le réseau tombe
LOCAL_FILES_ONLY = True     # aucun accès réseau, cache local exclusivement
```

Mettez `True` sur un nœud de calcul sans accès sortant, après avoir peuplé le cache depuis un nœud
de connexion.

---

## 4. Cache Hugging Face

Sur un cluster, le répertoire personnel est souvent limité à quelques dizaines de gigaoctets. Un
seul modèle de 14 milliards de paramètres pèse une trentaine de gigaoctets en BF16 : le cache doit
donc vivre ailleurs.

Le notebook choisit automatiquement le premier emplacement inscriptible disposant d'au moins 40 GB
parmi `/tmp`, `/scratch`, `/local`, puis le répertoire personnel en dernier recours. Toutes les
variables d'environnement (`HF_HOME`, `HF_HUB_CACHE`, `TORCH_HOME`, `TRITON_CACHE_DIR`, `TMPDIR`…)
sont positionnées **avant tout import de `torch` ou de `huggingface_hub`** — posées après, elles
seraient ignorées et le quota se remplirait en cours de campagne.

Pour forcer un emplacement :

```bash
export ENERBENCH_WORK_ROOT=/scratch/$USER/llm_energy
jupyter lab Energy_Efficient_LLM_Benchmark_V4.ipynb
```

Pour pré-télécharger depuis un nœud de connexion :

```bash
export HF_HUB_CACHE=/scratch/$USER/llm_energy/hf/hub
huggingface-cli download Qwen/Qwen2.5-7B-Instruct
```

Modèles sous licence (Llama, Gemma, Mistral) : acceptez la licence sur `huggingface.co`, puis
`export HF_TOKEN=hf_...`. Sans jeton, ils sont marqués `GATED` et simplement ignorés — la campagne
se poursuit avec les autres.

---

## 5. Déroulement d'une campagne

```
PART 0 → 7    configuration, diagnostics, moteur de mesure       (< 1 min, sans GPU chargé)
SELF_TEST()   plomberie du framework                             (quelques secondes)
run_validation()  chaîne complète, LEVEL 0 → 9                   (1 à 2 min)
PART 8 → 21   campagnes de mesure, chacune indépendante          (durée selon le régime)
PART 22 → 30  analyse, Pareto, break-even, recommandation, export (quelques secondes)
```

Les parties de mesure couvrent : ligne de base, quantification, attention, cache KV, décodage
spéculatif, MoE, élagage, élagage de contexte, balayage de batch, comparaison individuelle,
combinaisons par paires, ablation, comparaison inter-GPU, mise à l'échelle des modèles, du contexte
et de la sortie.

Chaque partie affiche immédiatement un tableau au même format, suivi de la meilleure configuration
courante :

```
label, time, Tokens, tokens_per_second, Temps/token (ms), Puissance moyenne (W),
Puissance max (W), energy, Energie/token (J), GPU util (%), GPU memory util (%),
VRAM alloc (GB), VRAM reserved (GB), gain_tokens_%, gain_temps_%, gain_energie_%
```

Convention de signe : **un gain positif est toujours une amélioration** — moins d'énergie, moins de
temps, plus de tokens par seconde.

---

## 6. Résultats produits

Tout est écrit sous la racine de travail affichée par la PART 0.

```
results/
  results_main.csv           tableau principal, colonnes ci-dessus
  results_full.csv           toutes les métadonnées de chaque mesure
  results_raw.jsonl          journal brut, une ligne par expérience (source de la reprise)
  experiment_errors.jsonl    chaque exception avec sa trace complète
  hardware_info.json         identité exacte du GPU
  campaign_config.json       configuration et son empreinte SHA-256
  reproducibility.json       instantané matériel + logiciel + configuration
tables/
  batch_sweep.csv  pareto.csv  ablation.csv  gpu_comparison.csv  model_comparison.csv
  quality.csv  break_even.csv  final_ranking.csv  recommendations.csv  (et une table par méthode)
figures/
  fig01 … fig14 + une figure par étape d'optimisation
logs/
  job_*.log                  sortie complète de chaque sous-processus
```

Les quatorze figures obligatoires vont de l'énergie par token des lignes de base au classement
final, en passant par la frontière de Pareto et la figure centrale du projet : **accélération contre
économie d'énergie**.

---

## 7. Comparaison inter-GPU

Le notebook mesure un GPU à la fois — celui sur lequel il tourne. Pour comparer A100 40 GB,
A100 80 GB et H200 :

1. Exécutez la même campagne sur chaque machine, **sans changer la configuration** (l'empreinte
   SHA-256 doit rester identique).
2. Copiez les `results_raw.jsonl` de chaque machine dans le répertoire `results/` d'une seule.
3. Réexécutez les parties d'analyse. La comparaison inter-GPU, la carte de chaleur
   optimisation × GPU et `gpu_comparison.csv` se construisent automatiquement à partir de la clé
   `gpu_key` portée par chaque mesure.

La partie 19 indique explicitement quels GPU sont présents dans les données et ce qui manque encore.

---

## 8. Reprise d'une campagne interrompue

Chaque expérience porte un `experiment_id` déterministe, calculé à partir du GPU, du modèle, de la
charge, du batch, du contexte, de la sortie, de la graine et de tous les drapeaux d'optimisation.

**Pour reprendre : réexécutez simplement la cellule.** Ce qui est déjà terminé est sauté, la
campagne repart où elle s'est arrêtée. Cela vaut après une coupure de courant, une expiration de
réservation, une interruption clavier ou un plantage CUDA.

```python
FORCE_RERUN = True      # dans PART 0 : tout recalculer en ignorant l'existant
```

Pour rejouer une seule mesure :

```python
rerun_experiment("a1b2c3d4e5f60718")     # identifiant lu dans results_main.csv
```

---

## 9. Dépannage

### `RequestsDependencyWarning: urllib3 (…) doesn't match a supported version`

Sans conséquence. Le notebook le classe `WARNING`, vérifie que `requests` fonctionne réellement,
conserve l'information dans le diagnostic, puis rend le message silencieux. **Ce n'est jamais une
cause de blocage.**

### Un modèle reste en `GATED`

Licence non acceptée. Acceptez-la sur `huggingface.co`, puis `export HF_TOKEN=hf_...` avant de
relancer Jupyter. Sans cela le modèle est ignoré et les autres sont mesurés normalement.

### Un modèle reste en `UNAVAILABLE`

Soit le nœud n'a pas d'accès sortant, soit le modèle n'est pas dans le cache. Pré-téléchargez
depuis un nœud de connexion (section 4), ou passez `LOCAL_FILES_ONLY = True` pour ne travailler
qu'avec ce qui est déjà local.

### `OOM` sur plusieurs configurations

Comportement normal et attendu : la configuration est enregistrée avec le statut `OOM`, la VRAM est
libérée, la campagne continue. Pour en réduire le nombre, diminuez `BATCH_SIZES` ou
`CONTEXT_LENGTHS`, ou choisissez des modèles plus petits dans `RUN_MODELS`.

### `TIMEOUT`

Le sous-processus a dépassé `TIMEOUT_SECONDS` (1800 s par défaut) et son groupe de processus a été
tué. Fréquent au tout premier lancement, quand le téléchargement des poids est compté dans le
délai. Pré-téléchargez les modèles, ou augmentez `TIMEOUT_SECONDS`.

### `ENERGY_UNAVAILABLE`, énergie à `NaN`

Ni NVML ni `nvidia-smi` ne sont exploitables (fréquent en conteneur ou sur GPU partagé en MIG).
Installez `nvidia-ml-py`. À défaut, les temps, débits et VRAM restent parfaitement valides —
l'énergie n'est jamais inventée.

### FlashAttention 2 marqué `SKIPPED`

Le paquet n'est pas installé ou n'est pas utilisable avec cette version de `transformers`. Le
notebook utilise alors SDPA et le dit. **SDPA n'est jamais présenté comme FlashAttention.**

### Le kernel Jupyter meurt

Ne devrait pas arriver : aucun modèle n'est chargé dans le kernel. Toute opération CUDA se déroule
dans un sous-processus jetable. Si cela survient malgré tout, le journal du sous-processus
correspondant (`logs/job_*.log`) contient la cause exacte, et la reprise est automatique.

### Aucune recommandation en sortie

Aucune mesure valide n'a été produite. Vérifiez le niveau atteint par `run_validation()` et le
fichier `experiment_errors.jsonl`. Le moteur de recommandation ne propose **que** des configurations
réellement exécutées : il ne recommandera jamais une combinaison qu'il n'a pas mesurée.

---

## 10. Principes d'architecture

| Principe | Mise en œuvre |
|---|---|
| Le kernel ne charge jamais de modèle | Toute opération CUDA vit dans un sous-processus jetable |
| Aucun blocage global | Validation progressive par niveaux, jamais un verrou tout-ou-rien |
| Aucun échec silencieux | Pas un seul `except: pass` ; chaque exception est tracée et journalisée |
| Aucune mesure inventée | Sans backend d'énergie : `NaN` et `ENERGY_UNAVAILABLE` |
| Comparaison honnête | Chaque variante porte le `baseline_id` de sa propre référence |
| Reprise systématique | Identifiant déterministe, journal JSONL append-only |
| Un seul modèle en VRAM | `charger → mesurer → sauvegarder → décharger → nettoyer → suivant` |

Statuts possibles : `OK`, `WARNING`, `SKIPPED`, `OOM`, `TIMEOUT`, `ERROR`, `NOT_APPLICABLE`,
`INVALID_CONFIGURATION`.

---

## 11. Portée des résultats

Les mesures produites décrivent le matériel, les modèles, les versions logicielles et les charges
effectivement testés — rien de plus. Trois limites méritent d'être gardées à l'esprit au moment de
rédiger :

- **La quantification n'accélère pas toujours.** Sur une architecture dépourvue de support natif
  pour le format entier visé, elle peut allonger le décodage et augmenter l'énergie totale tout en
  réduisant fortement la VRAM. Le notebook rapporte ce résultat tel qu'il est mesuré.
- **Le décodage spéculatif dépend du couple de modèles.** Le taux d'acceptation est déduit du
  nombre réel de passes avant du modèle cible, jamais supposé.
- **Une économie d'énergie sans mesure de qualité n'est pas un résultat.** La partie qualité est
  optionnelle ; lorsqu'elle est absente, le notebook l'écrit explicitement plutôt que de laisser
  croire que la qualité est préservée.
