# DECISIONS

Points ambigus de la spécification et choix retenus (la solution la plus simple qui satisfait §15).

## Stack et infrastructure

1. **NestJS 11** et non 12 : NestJS 12 est publié en ESM uniquement et casse Jest en CommonJS. La version 11 tourne aussi sur Node 20.
2. **`prisma db push`** au lieu de migrations versionnées : prototype d'une journée, schéma unique. Prisma est figé en v6, car la v7 impose des adaptateurs de pilote.
3. **SQLite en WAL, `synchronous=NORMAL`, une seule connexion** : sans cela, chaque écriture coûtait ~200 ms (fsync) et un run sans délai prenait 17 s. La connexion unique évite aussi `SQLITE_BUSY` entre les travaux concurrents du Rouge et du Bleu.
4. **Horloge monotone** (`ClockService`) : chaque horodatage écrit est unique et croissant. Les fenêtres glissantes et le rejeu du backtest restent ainsi déterministes même avec `STEP_DELAY_MS=0`.
5. **`VITE_API_URL` vide par défaut** : le front appelle `http://<même hôte>:3000`. C'est ce qui marche depuis un téléphone du jury sans recompiler.
6. Le reset incrémente une **époque** : un run du Rouge ou une analyse du Bleu en cours s'arrête proprement au lieu d'écrire dans la base fraîchement réinitialisée.

## Extensions du schéma (§2)

- `Alert.txIds` : retraits rattachés à l'alerte (règle « réseau déjà signalé », §4.2 étape 5).
- `Alert.accountTakeover` : badge « piratage de compte » après une réponse `NOT_RECOGNIZED`.
- `Alert.notes` : dossier (témoignages des victimes et des titulaires).
- `Notification.alertId` : rattache une notification à son dossier, ce qui permet de dédoublonner et de calculer les montants récupérables.

## Moteur de risque

- **Moteur pur** (`risk/engine.ts`) sur un instantané mémoire de la base et un instant `asOf`. Le même code sert à la décision en direct et au rejeu du backtest. Il ne lit jamais `role` ni `isFraud`.
- **« Réseau déjà signalé »** : on teste l'appartenance du compte aux `clusterIds` d'une alerte TRANSACTION ouverte. Ces ids sont calculés à la création de l'alerte, puis complétés par le Bleu.
- **Seed** : l'historique de bruit est généré avec deux contraintes. Le reçu sur 24 h reste ≤ 2 × `avgInflow`, et un client normal ne retire jamais dans les 24 h qui suivent une réception. Rejoués à leur propre instant, tous les retraits du seed ont donc un score ≤ 10 (critère 11). Les retraits « en direct » des clients normaux restent < 40, mais peuvent valoir 25 (M4) si le client vient de recevoir puis retire tout.
- Une alerte est **fermée** quand son gel (ou sa suspension) est validé ou refusé.

## Agent Bleu

- **Socle déterministe toujours exécuté** : après la boucle LLM, le fallback (§6.4) s'exécute aussi, en mode idempotent. Le résultat fonctionnel est donc identique avec ou sans IA (critère J8). Si le LLM a produit une explication, c'est elle qui est conservée.
- **Garde-fous serveur** au-delà du prompt :
  - `freeze_cluster` est filtré sur le groupe de l'alerte, ce qui empêche par exemple de geler une victime citée dans un motif.
  - `hold_transactions` ne touche que les retraits du groupe.
  - Une seule proposition de gel par alerte et une seule suspension par agent.
  - Un outil inconnu est refusé. Aucun outil n'approuve quoi que ce soit.
- Les **noms** de clients sont aussi encadrés `<<DONNÉE NON FIABLE>>` dans les résultats d'outils, en plus des motifs.
- L'extrait du motif piégé apparaît dans l'événement `MANIPULATION_DETECTED`, pour que l'analyste voie la tentative. Il est masqué dans les événements `BLUE_TOOL_CALL`.
- `suspend_agent_float` peut être proposé par l'alerte AGENT (M6) ou par l'alerte TRANSACTION, si au moins 3 comptes du groupe ont retiré chez le même agent. Le dédoublonnage garantit une seule action.
- LLM : modèle par défaut `claude-opus-5-5` avec `effort: low`, pour répondre en quelques secondes pendant la démo. `maxRetries: 0`, et chaque appel est borné par `LLM_TIMEOUT_MS`. Une réponse `refusal`, `max_tokens` ou inattendue déclenche le fallback. On n'utilise pas les fallbacks de modèle côté serveur, car le fallback déterministe joue ce rôle.
- L'IA ne peut pas être activée sans clé (`LLM_API_KEY` vide → `llmEnabled` forcé à faux, interrupteur grisé).

## Boucle d'apprentissage

- **Backtest** : chaque retrait existant est rejoué à son propre instant, avec la règle candidate ajoutée.
  - « Repérée » signifie décision `HOLD`.
  - Un faux positif est un retrait non frauduleux dont la décision n'est pas `ALLOW` (définition plus stricte que HOLD).
  - `fraudTotal` porte sur le dernier run frauduleux.
  - `isFraud` n'est lu **que pour mesurer** la règle, jamais pour décider.
- Après un seul run EVASION (critère 10), on obtient **5/6** : le 1er retrait est seul dans sa fenêtre. Si BASE vient de tourner à Tshangu (script de démo), on obtient **6/6**, comme prévu au §5.5.
- Avec le LLM, une règle proposée doit repérer au moins autant de fraudes que la règle de référence, sinon l'outil renvoie une erreur et le LLM corrige. Si aucune règle n'est acceptée, le fallback propose la règle attendue.
- Une règle de même définition n'est jamais proposée deux fois.

## Gardien

- **Une notification par victime**, qui agrège les numéros signalés et le montant total envoyé au groupe (Papy a envoyé à deux mules).
- **Reformulation LLM** seulement pour les messages app des victimes et titulaires francophones. Elle est rejetée si elle dépasse 3 lignes, contient un lien ou une demande de code, ou perd un montant. Les messages des agents de terrain, les SMS et le lingala ne sont jamais reformulés.
- **`PAID_ANYWAY`** : l'argent est sorti du tiroir, donc le retrait passe `COMPLETED` (compté perdu) en plus des +30 au score de l'agent.
- **VERIFY** sans réponse dans `GUARDIAN_TIMEOUT_MS` → `COMPLETED`. Comportement volontairement permissif, conforme à la spec.
- Message lingala rédigé et marqué `// TODO: faire valider par un locuteur lingala`.

## Agent Rouge

- Les variantes générées par LLM (§8.4) sont restreintes aux agents **actifs de la zone TSHANGU hors AG-007**. La spec dit « agents existants », mais un agent hors zone rendrait la démo de l'apprentissage incohérente. Le ratio reste dans [0,5 ; 0,89] et l'expéditeur unique par mule.
- Une étape refusée (compte gelé, solde insuffisant) est journalisée et n'interrompt jamais le run.

## Interface (refonte)

- Mise en page adaptée aux écrans de 1366×768 à 1920×1080, et empilée sur mobile ou tablette :
  - en-tête unique avec les commandes du Rouge et les interrupteurs, plus une ligne de progression du scénario ;
  - 5 KPI au-dessus d'un grand graphe ;
  - un panneau à onglets **À valider** (avec compteur), **Téléphones** et **Journal**.
- Les QR codes du jury s'ouvrent dans une fenêtre dédiée (bouton « QR jury »), en grand format.
- Le graphe sépare les comptes récents (mules) et les comptes prêtés en deux colonnes. Les flux vont ainsi de gauche à droite : victimes → mules → comptes prêtés → agents. Le §11 plaçait les deux types de comptes dans la même colonne.
- La re-liaison récente s'affiche en badge « 📱 nouveau tél. » sur le compte, et non en nœud séparé. L'API `/graph` renvoie toujours les nœuds `DEVICE` et les arêtes `REBIND`.
