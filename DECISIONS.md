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
- `Notification.alertId` : rattache une notification à son dossier, ce qui permet de dédoublonner.
- `Notification.choices` et `Notification.answer` ont été supprimés : les messages ne sont plus interactifs (voir Gardien).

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
- **Pas d'interrupteur IA** (choix produit) : l'IA est active si et seulement si `LLM_API_KEY` est renseignée au démarrage, sinon le mode sans IA (déterministe) est utilisé. L'endpoint `/demo/llm` et la variable `LLM_ENABLED` ont été supprimés. L'en-tête affiche un simple badge « ✨ IA active » / « Mode sans IA ».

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
- **Canaux : SMS ou e-mail uniquement** (choix produit, remplace le §7.1). Agent de terrain et victimes → SMS (court, urgent). Titulaire d'un compte prêté → e-mail s'il a une adresse, sinon SMS. Aucune notification dans l'application, qui peut être entre les mains du fraudeur.
- **Tous les messages sont en français** ; le message en lingala a été retiré.
- **Reformulation LLM** seulement pour les messages des victimes et des titulaires. Elle est rejetée si elle dépasse 3 lignes, contient un lien ou une demande de code, ou perd un montant. Les messages des agents de terrain ne sont jamais reformulés.
- **Messages à titre informatif uniquement** (choix produit, remplace les réponses du §7) : SMS et e-mails partent d'un expéditeur « no-reply », sans boutons ni question. Le destinataire ne peut pas répondre, et l'endpoint `/guardian/notifications/:id/answer` a été supprimé. Les consignes sont dans le message lui-même : ne pas remettre l'argent (agent), ne plus envoyer d'argent et se rendre en agence (victime), se présenter en agence avec une pièce d'identité et ne pas prêter son compte (titulaire).
- Conséquences : le bonus +30 « a payé malgré l'alerte » du score agent, la requalification en piratage de compte et les témoignages du dossier disparaissent. Le score agent ne dépend plus que de M6.
- **VERIFY** : après `GUARDIAN_TIMEOUT_MS`, le retrait passe `COMPLETED`. Comportement volontairement permissif, conforme à la spec.

## Agent Rouge

- Les variantes générées par LLM (§8.4) sont restreintes aux agents **actifs de la zone TSHANGU hors AG-007**. La spec dit « agents existants », mais un agent hors zone rendrait la démo de l'apprentissage incohérente. Le ratio reste dans [0,5 ; 0,89] et l'expéditeur unique par mule.
- Une étape refusée (compte gelé, solde insuffisant) est journalisée et n'interrompt jamais le run.

## Interface (refonte)

- Mise en page adaptée aux écrans de 1366×768 à 1920×1080, et empilée sur mobile ou tablette :
  - en-tête unique avec les commandes du Rouge, l'interrupteur du bouclier et le badge IA, plus une ligne de progression du scénario ;
  - 5 KPI au-dessus d'un grand graphe ;
  - un panneau à onglets **À valider** (avec compteur) et **Journal** ;
  - chaque téléphone (AG-007, Papy, Jonathan) a sa propre page `/phone/:type/:id`, ouverte depuis le menu « 📱 Téléphones » de l'en-tête dans un nouvel onglet. Une barre en bas de chaque page permet de passer d'un téléphone à l'autre.
- Les QR codes du jury ont été retirés : les téléphones s'ouvrent depuis le menu « 📱 Téléphones ».
- Le graphe sépare les comptes récents (mules) et les comptes prêtés en deux colonnes. Les flux vont ainsi de gauche à droite : victimes → mules → comptes prêtés → agents. Le §11 plaçait les deux types de comptes dans la même colonne.
- La re-liaison récente s'affiche en badge « 📱 nouveau tél. » sur le compte, et non en nœud séparé. L'API `/graph` renvoie toujours les nœuds `DEVICE` et les arêtes `REBIND`.
- **Mode clair / sombre** : bouton ☀️/🌙 dans l'en-tête et sur la page téléphone, choix mémorisé dans le navigateur (sombre par défaut). En mode clair, l'échelle `slate` de Tailwind est inversée par variables CSS, et les nuances claires des couleurs d'accent sont remplacées par des nuances foncées.
- Un transfert entre deux mules s'affiche comme une courte flèche verticale : le compte qui reçoit est placé juste sous celui qui envoie.

## Scénario BASE sans compte re-lié

- Le cas « Sarah » (compte prêté re-lié au téléphone du fraudeur) a été retiré à la demande. Le réseau compte **4 comptes** : 3 mules et Jonathan (compte prêté).
- Les mules portent des noms fictifs : Patrick K., Christelle M. et Junior T. (BASE) ; Rodrigue B., Nadine K., Trésor L., Sandrine N., Dieudonné O. et Ruth S. (Évasion).
- Empilement : M1 → Jonathan 200 $ (motif piégé), M2 → Jonathan 150 $, **M3 → M1 100 $**. Retraits chez AG-007 : M1 600 $, M2 250 $, M3 100 $, Jonathan 350 $ (total 1 300 $).
- Scores obtenus : M1 100 (M3, M4, M5, M7, M10), M2 65, M3 65, Jonathan 95 (M4, M7, M8, M10). Comme 3 comptes suspects retirent chez AG-007, M6 se déclenche toujours.
- La règle M9 (re-liaison récente) reste dans le moteur, mais le scénario de démonstration ne la déclenche plus.
- Le mot « simulation » n'apparaît plus dans l'interface ni dans les prompts. Les données restent fictives, et le README le précise.

