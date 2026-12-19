# 🛡 MOKENGELI — bouclier agentique anti-mules

Prototype pour le hackathon Rawbank « IA agentique au service de la cyber-résilience bancaire ».
MOKENGELI (« gardien » en lingala) démantèle les réseaux de mules d'un portefeuille mobile de démonstration inspiré d'illicocash.
**Toutes les données sont fictives.** Aucun logo ni interface réelle.

Trois agents :

- 🔴 **Rouge** : monte un réseau de mules (et une variante d'évasion) et glisse une injection de prompt dans un motif de transfert.
- 🔵 **Bleu** : détecte le réseau (moteur de règles **déterministe** + graphe), explique, agit de façon réversible et **propose** les actions lourdes (gel, suspension, nouvelle règle), qui exigent une validation humaine.
- 🟢 **Gardien** : prévient l'agent de terrain, les victimes et les titulaires des comptes prêtés, **par le bon canal** (SMS si l'app est liée au téléphone du fraudeur).

## Prérequis

- Node.js ≥ 20 (testé sur Node 26), npm ≥ 10.
- Optionnel : une clé API Anthropic pour le mode IA générative. Sans clé, tout fonctionne en mode déterministe.

## Installation

```bash
npm install
npm run setup        # crée .env (depuis .env.example), génère Prisma, crée la base SQLite, seed
```

> npm ≥ 11 peut bloquer les scripts d'installation (`npm warn install-scripts`). Ce n'est pas gênant :
> `npm run setup` lance lui-même `prisma generate`, qui télécharge le moteur Prisma si besoin.

### Configuration (`.env` à la racine)

| Variable | Rôle |
|---|---|
| `LLM_API_KEY` | Clé API Anthropic (console.anthropic.com). Renseignée → IA active automatiquement. Vide → mode sans IA (déterministe). Relancer `npm run dev` après modification. |
| `LLM_MODEL` | Modèle (défaut `claude-opus-5-5`). |
| `LLM_TIMEOUT_MS` | Délai max par appel LLM (défaut 8000). Au-delà → fallback déterministe. |
| `STEP_DELAY_MS` | Pause entre deux étapes du Rouge (1500 pour la démo). |
| `GUARDIAN_TIMEOUT_MS` | Délai laissé à l'agent de terrain pour vérifier l'identité (VERIFY) avant que le retrait passe. |
| `PUBLIC_WEB_URL` | **IP locale de la machine de démo** + port 5173, pour ouvrir les pages téléphone depuis un autre appareil du même réseau. Ex. `http://192.168.1.42:5173`. |
| `VITE_API_URL` | Laisser vide : le front appelle l'API sur le même hôte, port 3000. Fonctionne aussi depuis les téléphones. |

Trouver l'IP locale : `ip -4 addr` (Linux), `ipconfig getifaddr en0` (macOS), `ipconfig` (Windows).
Le pare-feu doit laisser passer les ports **3000** et **5173** sur le réseau local.

## Lancement

```bash
npm run dev          # API http://0.0.0.0:3000 + tableau de bord http://0.0.0.0:5173
```

- Tableau de bord (projecteur 1920×1080) : `http://<IP>:5173/`
- Téléphone agent de terrain (jury) : `http://<IP>:5173/phone/agent/AG-007`
- Téléphone client : `http://<IP>:5173/phone/customer/cust-jonathan` (ou `victim-papy`)
- Chaque téléphone a sa propre page ; le menu « 📱 Téléphones » du tableau de bord les ouvre dans un nouvel onglet.

## Tests

```bash
npm test             # Jest : moteur de risque + e2e (critères d'acceptation §15), LLM désactivé, STEP_DELAY_MS=0
```

Les tests utilisent une base jetable `apps/api/prisma/test.db`. Ils couvrent les 12 critères d'acceptation,
les calibrages du §5.5, la boucle LLM (client scripté et hostile : garde-fous serveur) et le fallback avec une clé invalide.

## Script de démo (3 minutes)

1. **Reset. Bouclier OFF.** Lancer « ▶ Réseau de mules » : le graphe se dessine (victimes → mules/comptes prêtés → agent), **1 300 $ sortent**.
2. **Reset. Bouclier ON.** Ouvrir la page de l'agent de terrain (menu « 📱 Téléphones »). Relancer « ▶ Réseau de mules » : au 1er retrait (score 100), le réseau passe au rouge,
   l'agent Bleu explique et signale la **tentative de manipulation de l'IA**, et le téléphone de l'agent affiche « Ne remettez pas l'argent ».
   **Valider** le gel puis la suspension du float. **1 300 $ sauvés.**
3. Menu **📱 Téléphones** : ouvrir les pages de **Papy** (SMS de victime) et de **Jonathan** (e-mail : son compte a servi de relais), chacune dans son onglet. Les usagers ne sont prévenus que par **SMS** ou **e-mail**.
4. Le badge de l'en-tête indique **« ✨ IA active »** (clé configurée) ou **« Mode sans IA »**. Dans les deux cas, le blocage est identique : il repose sur le moteur déterministe.
5. Lancer « ▶ Évasion » : 6 comptes isolés, **1 020 $ passent**. L'agent Bleu propose la règle L1 (retraits synchronisés dans une même zone),
   testée sur l'historique. Cliquer **Activer**. Relancer « ▶ Évasion » : **bloquée**.

Les SMS et e-mails du Gardien sont informatifs : ils partent d'un expéditeur « no-reply » et on ne peut pas y répondre.

## Architecture

```
packages/shared     types partagés (événements, graphe, règles, DTO)
apps/api            NestJS + Prisma (SQLite) + SSE
  risk/             moteur de risque PUR (métriques, union-find, règles, décision) + score agent
  illico/           portefeuille simulé : comptes, re-liaison, transferts, retraits (seuls évalués)
  blue/             agent Bleu : outils (zod), boucle LLM, fallback déterministe, règles apprises + backtest
  guardian/         agent Gardien : choix du canal (SMS / e-mail), messages informatifs
  red/              agent Rouge : scénarios BASE / EVASION
  actions/          actions lourdes : seul /actions/:id/approve les exécute
  llm/              interface LlmClient + adaptateur Anthropic
apps/web            React + Vite + Tailwind + @xyflow/react
```

Principes : le **blocage est déterministe** (le LLM ne décide jamais du score) ; les actions lourdes sont **validées côté serveur** ;
les motifs et noms saisis par les clients sont encadrés `<<DONNÉE NON FIABLE>>` et le serveur borne ce que le LLM peut toucher
(gel limité au groupe détecté, suspension uniquement sur les retraits du groupe). Choix de conception : voir [`DECISIONS.md`](DECISIONS.md).

### API principale

| Méthode | Route | |
|---|---|---|
| POST | `/demo/reset`, `/demo/shield` · GET `/demo/state` | pilotage |
| POST | `/red/run { variant: BASE \| EVASION }` | lance un scénario (409 si un run est en cours) |
| POST | `/illico/accounts`, `/illico/device/rebind`, `/illico/transfers`, `/illico/agents/:code/cashout` | portefeuille de démonstration |
| GET | `/graph`, `/metrics`, `/alerts`, `/rules`, `/events`, `/stream` (SSE) | lecture |
| GET/POST | `/actions?status=PENDING`, `/actions/:id/approve`, `/actions/:id/reject` | validation humaine |
| GET | `/guardian/notifications?targetId=` | téléphones |

---
*MOKENGELI — prototype pour le hackathon Rawbank. Données entièrement fictives.*
