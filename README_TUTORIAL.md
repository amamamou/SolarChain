# SolarChain — Tutoriel complet, guide technique et présentation de projet

> **Document académique francophone.** Ce fichier complète `README.md`. Il ne le remplace pas. Il n'est pas non plus un guide d'installation minimal : pour installer rapidement, consultez d'abord `README.md`.

## Table des matières

- [1. Introduction à SolarChain](#s1)
- [2. Comprendre les concepts d'énergie](#s2)
- [3. Stack technologique complète](#s3)
- [4. Architecture de l'application réelle](#s4)
- [5. Frontend — explication complète](#s5)
- [6. Backend — explication complète](#s6)
- [7. Simulation d'énergie — tout le mécanisme](#s7)
- [8. Algorithme de matching — explication détaillée](#s8)
- [9. Smart contract Solidity — explication conceptuelle](#s9)
- [10. Remix IDE — tutoriel de déploiement réel](#s10)
- [11. MetaMask — tutoriel complet pour débutant](#s11)
- [12. Ethereum Sepolia — notre contrat déployé](#s12)
- [13. ethers.js et connexion blockchain du backend](#s13)
- [14. Configuration de l'environnement](#s14)
- [15. Échange complet — pas à pas](#s15)
- [16. Gas et échecs de transaction](#s16)
- [17. Etherscan — tutoriel de vérification](#s17)
- [18. Promenade dans le tableau de bord](#s18)
- [19. Registre local et enregistrements blockchain](#s19)
- [20. Démonstration complète pour un professeur](#s20)
- [21. Dépannage pratique](#s21)
- [22. Limites et améliorations futures](#s22)
- [23. Glossaire alphabétique](#s23)
- [24. Résumé final](#s24)

<a id="s1"></a>

---

## 1. Introduction à SolarChain

### 1.1 Le problème concret

Dans une maison équipée de panneaux solaires, la production n'est pas constante. À midi, une maison peut produire plus d'électricité qu'elle n'en consomme. Le soir, elle en consomme plus qu'elle n'en produit.

Sans partage local, cet excès repart vers le réseau général et le voisin achète son électricité ailleurs. SolarChain simule une autre organisation : quatre maisons connectées à un même **micro-réseau** local peuvent échanger un surplus entre elles.

**Vocabulary simple :**

- un **micro-réseau** est un petit réseau électrique local ;
- un **ménage** ou **foyer** est une maison virtuelle dans le projet ;
- un **compteur intelligent** est un appareil qui mesure production et consommation. Ici, il est simulé par du code.

### 1.2 Pourquoi le partage local est utile

Le partage local permet de :

1. consommer près de là où l'énergie est produite ;
2. montrer une logique de voisinage ;
3. réduire le gaspillage d'un surplus local ;
4. rendre visible une transaction entre deux foyers.

Dans SolarChain, cette utilité est **démontrée sous forme de prototype**, pas réalisée physiquement.

### 1.3 Que signifie P2P ?

**P2P** signifie *peer-to-peer*, ou « de pair à pair » en français. Concrètement, ce n'est pas une banque centrale ou une plateforme qui décide de tout : un foyer avec un surplus propose de l'énergie à un autre foyer qui a un besoin.

Ici, le mot « pair » désigne simplement un autre foyer du micro-réseau. La décision finale est tout de même validée par un programme automatique : le **smart contract**.

### 1.4 Ce que SolarChain fait réellement

SolarChain fait trois choses, et seulement trois choses :

| Fonction | Ce qui se passe vraiment |
| --- | --- |
| Simulation | Le serveur génère des lectures de production et de consommation pour quatre maisons virtuelles. |
| Proposition d'échange | Un algorithme calcule jusqu'à trois transferts possibles entre un vendeur et un acheteur. |
| Exécution manuelle | Après un clic de l'utilisateur, le transfert est soit écrit dans un registre local simulé, soit envoyé au smart contract sur Sepolia. |

Le workflow est volontairement manuel :

```text
Run simulation → Review proposals → Execute exchanges → View results
```

En français :

```text
Lancer une simulation → Examiner les propositions → Exécuter les échanges → Voir les résultats
```

> **Important :** aucun échange ne part automatiquement. Une simple ouverture de page, un rafraîchissement ou un redémarrage du serveur ne crée aucune transaction.

### 1.5 Ce que le prototype démontre

Le prototype démontre :

- une interface web claire avec quatre vues ;
- une simulation locale reproductible ;
- un algorithme de mise en relation ;
- une validation des règles côté serveur **et** côté smart contract ;
- une écriture optionnelle dans la blockchain Sepolia ;
- un historique qui distingue clairement une écriture blockchain d'une écriture simulée ;
- une explication lisible des erreurs de transaction.

### 1.6 Ce que SolarChain ne fait pas physiquement

SolarChain **ne** fait **pas** :

- brancher de vrais panneaux solaires ;
- lire de vrais compteurs ;
- transporter de l'électricité dans des câbles ;
- fournir de l'énergie à une maison réelle ;
- payer un foyer avec de l'argent réel ;
- créer une cryptomonnaie échangeable ;
- prédire la production avec de l'intelligence artificielle.

> **À retenir :** les « Energy Tokens » sont des unités de comptabilité. Dans ce projet, **1 token = 1 kWh**. Ce ne sont pas des euros et ce ne sont pas des pièces de cryptomonnaie.

---

<a id="s2"></a>

## 2. Comprendre les concepts d'énergie

### 2.1 Production solaire

La **production** est la puissance générée par les panneaux d'une maison, mesurée en **kW**. Dans SolarChain, cette valeur est générée par le serveur.

Exemple : Aurora House produit `5,2 kW`. Cela signifie « à cet instant simulé, les panneaux fournissent 5,2 kilowatts ».

### 2.2 Consommation

La **consommation** est la puissance utilisée par les appareils de la maison, elle aussi en **kW**.

Exemple : Aurora House consomme `4,0 kW`.

### 2.3 Surplus et déficit

On calcule d'abord l'équilibre :

```text
Équilibre = Production - Consommation
```

Trois cas sont possibles :

| Résultat | Nom | Exemple |
| --- | --- | --- |
| Positif | **Surplus** | `5,2 - 4,0 = +1,2 kW` : la maison peut vendre. |
| Négatif | **Déficit** | `3,0 - 4,5 = -1,5 kW` : la maison peut acheter. |
| Nul | **Équilibré** | `4,0 - 4,0 = 0 kW` : ni vente ni achat. |

Dans le code, une maison est considérée comme vendeuse si `surplusKw > 0.05` et acheteuse si `deficitKw > 0.05`. En dessous de ce seuil, elle est « balanced ».

### 2.4 kW et kWh

- Le **kW** mesure une puissance à un instant donné.
- Le **kWh** mesure une quantité d'énergie sur une durée.

Exemple simple :

```text
1 kW pendant 1 heure = 1 kWh
2 kW pendant 0,25 heure = 0,5 kWh
```

SolarChain utilise une **fenêtre énergétique** de `0,25 heure`, soit 15 minutes, par défaut.

```text
Énergie de la fenêtre (kWh) = Puissance (kW) × 0,25 h
```

### 2.5 Energy Token

Un **Energy Token** est une unité interne du smart contract.

Dans `contracts/SolarChainEnergy.sol` :

```solidity
uint256 public constant UNIT = 1e18;
```

Cela signifie :

```text
1 * UNIT = 1 kWh = 1 000 000 000 000 000 000 unités internes
```

Donc :

```text
0,27 kWh = 270 000 000 000 000 000 unités internes
```

Le backend utilise `parseUnits(energyKwh.toFixed(2), 18)` pour faire cette conversion avant d'appeler le contrat.

### 2.6 Les quatre foyers réels du projet

Ils sont définis dans `server/households.js`. Chaque maison possède à la fois des panneaux et une charge électrique : aucune n'est toujours vendeuse ou toujours acheteuse.

| ID blockchain | ID interface | Nom | Puissance panneaux | Consommation de base |
| --- | --- | --- | ---: | ---: |
| 1 | H-01 | Aurora House | 7,4 kW | 3,0 à 6,0 kW |
| 2 | H-02 | Helios House | 6,6 kW | 3,4 à 7,0 kW |
| 3 | H-03 | Cedar House | 5,8 kW | 2,1 à 5,4 kW |
| 4 | H-04 | Meridian House | 5,4 kW | 3,6 à 7,0 kW |

> **Attention :** le smart contract connaît les IDs `1`, `2`, `3`, `4`. L'interface affiche `H-01`, `H-02`, `H-03`, `H-04`. Ce sont les deux façons de désigner le même foyer.

### 2.7 Solde, quota, tarif et minimum

Valeurs initiales du contrat :

| Élément | Valeur | Signification |
| --- | ---: | --- |
| Solde initial | `36 kWh` | Chaque maison commence avec 36 tokens. |
| Quota maximum | `72 kWh` | Une maison ne peut jamais dépasser 72 tokens. |
| Tarif | `18 centimes / kWh` | Soit `0,18 € / kWh`, utilisé pour le calcul de facturation indicative. |
| Transfert minimum | `0,1 kWh` | En dessous, le contrat refuse. |

Exemple de calcul de coût indicatif :

```text
0,27 kWh × 0,18 € = 0,0486 €
```

Le contrat arrondit au centime le plus proche : `5 centimes`, soit `0,05 €`. Aucun paiement réel n'est effectué.

### 2.8 Deux types de données très différents

| Donnée | Origine | Où est-elle stockée ? |
| --- | --- | --- |
| Production / consommation | Générée aléatoirement par `buildScenario()` | Mémoire du serveur |
| Solde de tokens | Lu dans le smart contract ou dans le registre local | Blockchain ou `simulated-ledger.json` |
| Historique confirmé | Événements `EnergyTransferred` | Blockchain Sepolia |
| Historique simulé | Exécution locale | Fichier JSON local ignoré par Git |

Ne confondez jamais une lecture de compteur simulée avec un solde blockchain.

---

<a id="s3"></a>

## 3. Stack technologique complète

### 3.1 Tableau général

| Technologie | Explication simple | Rôle exact dans SolarChain | Fichiers / parties concernés |
| --- | --- | --- | --- |
| JavaScript | Langage de programmation du web et du serveur. | Écrit la logique du serveur et des composants d'interface. | `server/`, `app/`, `components/`, `lib/` |
| Node.js | Exécute JavaScript hors du navigateur. | Lance le serveur HTTP, charge la configuration et sert aussi Next.js. | `server.mjs` |
| Next.js | Cadre de création de sites web avec React. | Crée les quatre pages du tableau de bord et sert les fichiers web. | `app/`, `next.config.mjs` |
| React | Bibliothèque pour construire l'interface avec des composants. | Affiche cartes, graphiques, boutons et états. | `components/`, `app/(dashboard)/` |
| Solidity | Langage pour écrire des smart contracts. | Décrit les règles de transfert d'énergie. | `contracts/SolarChainEnergy.sol` |
| Smart contract | Programme public exécuté sur la blockchain. | Vérifie et enregistre les transferts. | `SolarChainEnergy` sur Sepolia |
| Ethereum | Réseau blockchain décentralisé. | Fournit l'environnement d'exécution du contrat. | Ensemble du module blockchain |
| Sepolia | Réseau de test Ethereum, avec de l'ETH sans valeur réelle. | Héberge le contrat de démonstration. | `RPC_URL`, Etherscan Sepolia |
| MetaMask | Portefeuille dans le navigateur. | A servi au réglage du compte et au déploiement via Remix. | Déploiement uniquement |
| Sepolia Faucet | Service qui distribue du SepoliaETH de test. | A permis d'obtenir des frais de gas pour le déploiement et les tests. | Phase de préparation |
| Remix IDE | Éditeur web pour Solidity. | A servi à compiler et déployer le contrat. | Phase historique de déploiement |
| ethers.js | Bibliothèque JavaScript pour parler à Ethereum. | Lit le contrat, signe et envoie les transactions, décode les événements. | `server/blockchain.js` |
| Etherscan | Explorateur public de la blockchain. | Permet de vérifier une transaction et ses logs. | `EXPLORER_URL` + site externe |
| API / HTTP | Méthode de communication entre navigateur et serveur. | Le frontend demande des données et envoie les actions. | `server/api.js` |
| JSON | Format de données textuel. | Format de toutes les réponses API et du ABI. | API + ABI |
| ABI | « Notice d'utilisation » du contract en JSON. | Indique à ethers.js les fonctions et événements disponibles. | `contracts/SolarChainEnergy.abi.json` |
| RPC | Adresse de connexion à un nœud Ethereum. | Permet au backend de lire la chaîne et d'envoyer des transactions. | `RPC_URL` |
| Gas | Unitée de calcul du travail blockchain. | Mesure le coût d'exécution d'une transaction. | `server/blockchain.js` |
| Transaction hash | Identifiant unique d'une transaction. | Permet de vérifier la transaction sur Etherscan. | Historique + Etherscan |
| Bloc et événement | Groupe de transactions et note émise par le contrat. | Le reçu et l'événement prouvent l'exécution. | `EnergyTransferred` |

### 3.2 Comment les technologies communiquent

```text
Navigateur (React)
   │  HTTP / JSON
   ▼
Node.js (server.mjs → api.js → simulation.js)
   │  appels JavaScript
   ▼
ethers.js (blockchain.js)
   │  JSON-RPC
   ▼
RPC Sepolia → blockchain Ethereum → SolarChainEnergy
```

Le navigateur ne parle **jamais** directement au contrat dans le workflow actuel. C'est le backend qui détient la clé de l'opérateur et qui signe.

### 3.3 Rôle précis de quelques concepts

**Next.js et React.** Next.js organise les pages et le serveur web. React dessine l'interface. Par exemple, `app/(dashboard)/page.jsx` affiche la vue d'ensemble, tandis que `components/exchange-workspace.jsx` gère les propositions d'échange.

**Node.js.** Il exécute `server.mjs`. Ce fichier démarre un serveur HTTP qui s'occupe à la fois des routes `/api/...` et des pages Next.js.

**Solidity et smart contract.** Solidity sert uniquement à écrire le contrat. Le contrat ne calcule pas les capteurs : il reçoit un ordre déjà validé et vérifie les règles.

**Sepolia.** C'est un réseau d'entraînement. L'ETH obtenu sur Sepolia n'a pas de valeur marchande réelle, mais les transactions sont publiques et vérifiables.

**MetaMask.** Dans ce projet, MetaMask a été utilisé pendant la préparation : choix du compte, connexion à Remix, validation du déploiement. Pour les échanges quotidiens du tableau de bord, aucun popup MetaMask n'apparaît.

**ABI.** Sans ABI, ethers.js ne sait pas comment appeler `transferEnergy`. Le fichier ABI est donc un pont entre Solidity et JavaScript.

**Gas, gas limit, gas price, fee.**

- le **gas** est l'unité de travail ;
- le **gas used** est la quantité réellement consommée ;
- le **gas limit** est le maximum que l'on autorise ;
- le **gas price** est le prix payé pour chaque unité ;
- la **transaction fee** est le produit approximatif `gas used × gas price`.

**Transaction hash.** C'est comme un numéro de reçu. Sans hash, il n'y a pas de transaction envoyée. Avec un hash, il faut encore regarder le reçu pour savoir si elle a réussi.

### 3.4 Liens de documentation officielle

| Sujet | Lien |
| --- | --- |
| Next.js | https://nextjs.org/docs |
| React | https://react.dev/learn |
| Node.js | https://nodejs.org/en/learn |
| Solidity | https://docs.soliditylang.org/ |
| ethers.js v6 | https://docs.ethers.org/v6/ |
| Ethereum | https://ethereum.org/en/developers/docs/ |
| Sepolia | https://ethereum.org/en/developers/docs/networks/ |
| MetaMask | https://docs.metamask.io/ |
| Remix | https://remix.ethereum.org/ |
| Etherscan Sepolia | https://sepolia.etherscan.io/ |

---

<a id="s4"></a>

## 4. Architecture de l'application réelle

### 4.1 Diagramme d'architecture

```mermaid
flowchart TD
    U["Utilisateur"] -->|"clic ou lecture"| FE["Frontend Next.js / React"]
    FE -->|"HTTP + JSON"| API["server/api.js"]
    API -->|"getState / runSimulation / execute"| ENG["server/simulation.js"]
    ENG -->|"buildMatches"| MAT["server/matching.js"]
    ENG -->|"getHousehold / executeTransfer / queryFilter"| BC["server/blockchain.js"]
    BC -->|"appels JavaScript"| ETH["ethers.js"]
    ETH -->|"JSON-RPC"| RPC["Fournisseur RPC Sepolia"]
    RPC -->|"transaction et lectures"| CHAIN["Ethereum Sepolia"]
    CHAIN -->|"exécution"| SC["Contrat SolarChainEnergy"]
    SC -->|"reçu + event EnergyTransferred"| CHAIN
    CHAIN -->|"reçu + logs"| RPC
    RPC -->|"réponse RPC"| ETH
    ETH -->|"résultat décodé"| BC
    BC -->|"événements et soldes"| ENG
    ENG -->|"state JSON"| API
    API -->|"réponse HTTP"| FE
    FE -->|"cartes, graphique, historique"| U
```

### 4.2 Explication de chaque flèche

1. **Utilisateur → Frontend** : l'utilisateur clique sur *Run simulation* ou *Execute exchange*, ou simplement ouvre une page.
2. **Frontend → API** : le navigateur envoie une requête HTTP. Les lectures utilisent `GET`, les actions utilisent `POST`.
3. **API → Moteur de simulation** : `server/api.js` traduit l'URL en appel de méthode sur `SimulationEngine`.
4. **Moteur → Matching** : `buildMatches()` transforme surplus et déficits en propositions.
5. **Moteur → Blockchain adapter** : si le mode est `connected`, le moteur demande les soldes et l'envoi de la transaction.
6. **Adapter → ethers.js** : ethers.js prépare les données selon l'ABI.
7. **ethers.js → RPC** : la requête est envoyée au fournisseur RPC configuré.
8. **RPC → Sepolia → Contrat** : le réseau exécute le contrat.
9. **Contrat → reçu et événement** : en cas de réussite, `EnergyTransferred` est émis.
10. **Retour vers l'interface** : le backend reconstruit un état JSON et le frontend l'affiche.

### 4.3 Responsabilités des composants

| Composant | Responsabilité | Entrées | Sorties | Fichiers | En cas d'échec |
| --- | --- | --- | --- | --- | --- |
| Frontend | Afficher et recevoir les clics | Données JSON API | Requêtes HTTP | `app/(dashboard)/`, `components/` | Affiche une bannière ou un message d'erreur et garde la dernière bonne réponse. |
| Serveur HTTP | Démarrer l'application et router les requêtes | Requêtes HTTP | Pages ou JSON | `server.mjs` | Log d'erreur et réponse `500` ; `EADDRINUSE` si le port est pris. |
| API | Mapper les routes | `req.method`, `url`, corps JSON | Réponses JSON | `server/api.js` | `400`, `409`, `404`, `405` ou `500`. |
| Moteur | Orchestrer simulation et exécution | Config + blockchain service | État complet | `server/simulation.js` | Messages simples, statut `failed`, retry contrôlé. |
| Matching | Proposer des paires | Households + fenêtre + tarif | Jusqu'à 3 propositions | `server/matching.js` | Aucune proposition si les règles ne passent pas. |
| Blockchain service | Lire et écrire sur la chaîne | Match validé | Événements, reçu, soldes | `server/blockchain.js` | Passe en mode `error`, garde le registre local. |
| ethers.js | Traduire les appels et signer | ABI + provider + wallet | Transaction + reçu | Dépendance npm | Erreurs capturées et transformées en message lisible. |
| RPC | Accéder au réseau | Requêtes JSON-RPC | Données blockchain | `RPC_URL` | Timeout ou unavailable ; fallback local. |
| Smart contract | Appliquer les règles finales | IDs + montant | Nouveaux soldes + event | `.sol` + ABI | Revert : aucun changement d'état. |

### 4.4 Ce qui est garanti par l'architecture

- Le frontend ne détient pas la clé privée.
- Le contrat ne génère pas les capteurs.
- Le moteur n'exécute rien sans action utilisateur.
- Le registre local reste disponible même si Sepolia est indisponible.
- Les enregistrements `SIM` et `Confirmed` sont toujours distingués.

---

<a id="s5"></a>

## 5. Frontend — explication complète

### 5.1 Différence simple entre frontend et backend

Le **frontend**, c'est tout ce que vous voyez dans le navigateur : boutons, cartes, couleurs, graphique. Le **backend**, c'est le programme caché qui calcule et qui peut écrire dans la blockchain.

Exemple :

- vous cliquez sur *Run simulation* dans le navigateur : frontend ;
- le serveur tire des valeurs aléatoires et calcule les surplus : backend ;
- le navigateur affiche les nouvelles cartes : frontend.

Le frontend est en anglais dans l'interface actuelle ; ce tutoriel explique chaque libellé en français.

### 5.2 Mécanisme général de mise à jour

`components/live-provider.jsx` appelle `/api/state` toutes les **2 secondes** via `lib/use-polling-json.js`. La page d'historique appelle `/api/transactions` toutes les **3 secondes**.

Ce rafraîchissement est **lecture seule**. Il n'envoie aucune transaction. Si une requête échoue, l'interface conserve la dernière réponse réussie et affiche « Reconnecting ».

### 5.3 Vue Overview

Fichier : `app/(dashboard)/page.jsx`.

**Ce que l'utilisateur voit :**

- le bandeau de contrôle manuel ;
- une bande de résumé : production, consommation, surplus, énergie échangée ;
- un graphique avec un point par simulation ;
- les échanges récents ;
- quatre cartes de foyers ;
- la carte réseau dans la barre latérale.

**Ce que l'utilisateur peut faire :**

- cliquer sur *Run simulation* ;
- cliquer sur *Execute exchanges* s'il reste des propositions ;
- naviguer vers les autres pages.

**Données et API :** utilise `/api/state` via `useLive()`.

**Après un échange réussi :** le solde des foyers, le total échangé et les échanges récents changent. Les lectures kW restent inchangées jusqu'à la simulation suivante.

### 5.4 Vue Households

Fichier : `app/(dashboard)/households/page.jsx`.

**Ce que l'utilisateur voit :** quatre cartes détaillées avec production, consommation, rôle, solde de tokens, quota et pourcentage utilisé.

**Ce que l'utilisateur peut faire :** observer. Il n'existe pas de bouton pour modifier un compteur ou un solde à la main.

**API :** `/api/state`.

**Comportement particulier :** si `blockchain.mode === 'error'`, un avertissement indique que les soldes blockchain sont indisponibles et que les exécutions utiliseront le registre local.

### 5.5 Vue Energy Exchanges

Fichier : `app/(dashboard)/exchanges/page.jsx`, composant principal `components/exchange-workspace.jsx`.

**Ce que l'utilisateur voit :**

- les étapes `Simulation → Review → Execute → Results` ;
- les boutons *Run simulation* et *Execute all remaining exchanges* ;
- une carte par proposition ;
- le statut : Proposed, Processing, Executed ou Failed ;
- le coût estimé et la quantité en kWh ;
- le hash blockchain si l'échange est confirmé.

**Ce que l'utilisateur peut faire :**

- générer un scénario ;
- exécuter une proposition avec *Execute exchange* ;
- exécuter toutes les propositions restantes ;
- réessayer une proposition uniquement si `retryable` est vrai.

**API utilisées :**

| Action | Route | Corps |
| --- | --- | --- |
| Lire l'état | `GET /api/state` | Aucun |
| Simuler | `POST /api/simulate` | Aucun |
| Exécuter une proposition | `POST /api/execute-match` | `{"matchId":"M-1"}` |
| Exécuter le reste | `POST /api/execute` | Aucun |

**Sécurité frontend :** `begin()` et `actionRef` empêchent deux clics simultanés. Le bouton est désactivé si `simulation.executing` est vrai.

### 5.6 Vue Transaction History

Fichier : `app/(dashboard)/history/page.jsx`.

**Ce que l'utilisateur voit :** un tableau avec ID, vendeur, acheteur, énergie, coût, date, hash et statut. La pagination affiche 10 lignes par page.

**Ce que l'utilisateur peut faire :**

- naviguer entre les pages ;
- copier un hash ;
- ouvrir Etherscan si `EXPLORER_URL` et un hash sont présents.

**API :** `/api/transactions`.

**Différence visible :**

- `TX-000001` avec hash et pastille *Confirmed* : enregistrement on-chain ;
- `SIM-000001` avec `Off-chain` et pastille *Simulated* : enregistrement local.

### 5.7 Éléments transversaux

| Composant | Rôle |
| --- | --- |
| `components/dashboard-shell.jsx` | Menu latéral, navigation mobile et carte Network. |
| `components/live-status.jsx` | Etat global : Ready, Connecting, Offline, Reconnecting, Executing. |
| `components/blockchain-banner.jsx` | Distingue Ethereum connected / Blockchain unavailable / Simulation ledger. |
| `components/status-pill.jsx` | Pastilles de statut lisibles. |
| `components/energy-chart.jsx` | Graphique SVG dessiné à la main, sans bibliothèque de graphiques. |
| `components/manual-controls.jsx` | Boutons de simulation et d'exécution sur Overview. |
| `lib/format.js` | Formatage des kW, kWh, euros, dates et hashes raccourcis. |

---

<a id="s6"></a>

## 6. Backend — explication complète

### 6.1 Fichiers présents et responsabilités

| Fichier | Responsabilité précise |
| --- | --- |
| `server.mjs` | Point d'entrée. Charge `.env`, choisit dev ou prod, prépare Next.js, initialise blockchain + moteur, démarre le serveur HTTP. |
| `server/config.js` | Petit chargeur `.env` sans dépendance, puis `getConfig()` avec valeurs par défaut. |
| `server/api.js` | Routes HTTP et sérialisation JSON. |
| `server/simulation.js` | `SimulationEngine` : scénarios, exécution manuelle, historique persistant, messages d'erreur simples. |
| `server/matching.js` | Algorithme glouton de mise en relation surplus/déficit. |
| `server/households.js` | Définitions des quatre maisons virtuelles. |
| `server/blockchain.js` | Connexion ethers.js, vérification du contrat, lecture des événements, estimation du gas, nonce, signature et reçu. |
| `contracts/SolarChainEnergy.abi.json` | ABI utilisé par ethers.js. |

### 6.2 Démarrage réel

`server.mjs` exécute cet ordre :

1. `loadEnvFile()` ;
2. détection de `--prod` ou `NODE_ENV=production` ;
3. `getConfig()` ;
4. import de Next.js ;
5. `app.prepare()` ;
6. `createBlockchainService(config)` ;
7. `createSimulationEngine({ config, blockchain })` ;
8. `await engine.init()` ;
9. création du serveur HTTP ;
10. écoute sur `config.port`.

Au démarrage, la console affiche notamment :

```text
SolarChain · P2P solar energy microgrid
Local:    http://localhost:3000
Mode:     blockchain connected · sepolia · 0x339F...6460
Workflow: manual · Run simulation → Execute exchanges
```

Le cache Next.js est séparé : `.next-dev` en développement et `.next` en production. Cela évite les erreurs 404 dues à un mélange des deux caches.

### 6.3 Routes API réelles

Toutes les réponses sont JSON avec `Cache-Control: no-store, max-age=0`.

| Méthode | Route | Corps | Succès | Échec | Effet |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/state` | Aucun | `200` | `500` | Lecture seule |
| `GET` | `/api/transactions` | Aucun | `200` | `500` | Lecture seule |
| `POST` | `/api/simulate` | Aucun | `200` | `409` ou `400` | Crée un scénario en mémoire |
| `POST` | `/api/execute-match` | `{"matchId":"M-1"}` | `200` | `409` ou `400` | Peut envoyer une transaction |
| `POST` | `/api/execute` | Aucun | `200` | `409` ou `400` | Peut envoyer plusieurs transactions |

Le code de statut est calculé ainsi :

- `result.status === 'conflict'` → `409` ;
- `result.ok === false` → `400` ;
- sinon → `200`.

Une erreur inattendue devient `500` avec :

```json
{ "error": "The SolarChain server could not complete the request." }
```

### 6.4 Structure simplifiée de `/api/state`

Extrait représentatif :

```json
{
  "serverTime": "2026-11-27T12:00:00.000Z",
  "simulation": {
    "mode": "manual",
    "workflowStatus": "simulation-completed",
    "scenarioId": "SCN-000001",
    "proposedMatchCount": 2,
    "executing": false,
    "windowHours": 0.25,
    "totalExchangedKwh": 0.37,
    "tariff": { "eurPerKwh": 0.18, "source": "contract" }
  },
  "summary": {
    "productionKw": 20.1,
    "consumptionKw": 18.2,
    "availableSurplusKw": 2.1,
    "householdCount": 4
  },
  "households": [],
  "chart": [],
  "proposedMatches": [],
  "recentTransactions": [],
  "blockchain": {
    "mode": "connected",
    "network": "sepolia",
    "chainId": 11155111,
    "contractAddress": "0x339F603E611f7085f12De695f80a568fdC716460",
    "lastError": null
  }
}
```

> Les valeurs numériques ci-dessus sont un exemple d'explication. Les valeurs réelles dépendent de la dernière simulation et de l'état du contrat.

### 6.5 Les dix étapes du traitement backend

1. **Réception.** `server.mjs` détecte le préfixe `/api/` et passe la requête à `handleApi`.
2. **Lecture ou génération.** `GET` lit l'état ; `POST /api/simulate` appelle `buildScenario()`.
3. **Calcul des balances.** `delta = production - consommation`, arrondi à deux décimales.
4. **Matching.** `buildMatches()` classe vendeurs et acheteurs, puis crée les propositions.
5. **Validation.** Avant exécution, `validateMatch()` revérifie IDs, doublons, solde vendeur et quota acheteur.
6. **Préparation transaction.** `parseUnits(energyKwh.toFixed(2), 18)` convertit le kWh en unités internes.
7. **Estimation du gas.** `contract.transferEnergy.estimateGas()` puis marge de 20 %.
8. **Communication Ethereum.** ethers.js signe avec le wallet opérateur et envoie via le RPC.
9. **Reçu.** `tx.wait(1)` attend une confirmation, puis `parseLog()` cherche `EnergyTransferred`.
10. **Réponse.** L'API renvoie `state` mis à jour ; le frontend se rafraîchit.

### 6.6 Validation avant exécution

`validateMatch()` refuse si :

- aucun scénario n'existe ;
- la clé `scenarioId:matchId` est déjà dans l'historique ;
- un foyer est introuvable ;
- un solde est indisponible ;
- le vendeur n'a pas assez de tokens ;
- l'acheteur dépasserait son quota.

Cette validation est répétée parce que l'état blockchain peut changer entre la simulation et le clic sur Execute. Le contrat refait ensuite ses propres vérifications.

---

<a id="s7"></a>

## 7. Simulation d'énergie — tout le mécanisme

### 7.1 Origine des données

Il n'y a **aucun panneau solaire, aucun capteur IoT et aucun compteur physique** connecté.

Les valeurs sont générées localement par `buildScenario(now)` dans `server/simulation.js`. Cette fonction est appelée uniquement par `runSimulation()`, donc uniquement après un clic sur *Run simulation*.

### 7.2 Les quatre foyers tirés au sort

`buildScenario()` commence par :

```javascript
const sequence = shuffled(HOUSEHOLD_DEFINITIONS);
const sellerIds = new Set(sequence.slice(0, 2).map((item) => item.id));
const buyerIds = new Set(sequence.slice(2, 4).map((item) => item.id));
const daylight = randomBetween(0.62, 0.78);
```

En clair :

1. les quatre maisons sont mélangées ;
2. les deux premières du mélange reçoivent un profil vendeur ;
3. les deux suivantes reçoivent un profil acheteur ;
4. un facteur lumière commune est tiré entre `0,62` et `0,78`.

Les rôles ne sont donc pas fixes : Aurora peut être vendeuse puis acheteuse lors de la simulation suivante.

### 7.3 Génération de la production et de la consommation

Pour un foyer vendeur :

```text
surplus aléatoire = 0,75 à 1,8 kW
production = capacityKw × daylight + orientationOffset
consommation = max(1,2 ; production - surplus)
```

La production est bornée entre `2,5 kW` et la capacité du foyer.

Pour un foyer acheteur :

```text
déficit aléatoire = 0,7 à 1,6 kW
consommation = baseLoad × (1,08 à 1,34) + (0,15 à 0,7)
production = max(0,6 ; consommation - déficit)
```

La consommation est bornée entre `2,4 kW` et `maxLoadKw`.

Le code contient aussi une branche `else` théorique qui donnerait `production = capacityKw × daylight` et `consommation = baseLoadKw`. Dans la pratique, `buildScenario()` attribue explicitement deux vendeurs et deux acheteurs, donc cette branche n'est normalement pas utilisée.

Chaque valeur est arrondie à deux décimales.

### 7.4 Calcul de l'équilibre

Pour chaque foyer :

```javascript
const delta = round2(productionKw - consumptionKw);
```

Puis :

```javascript
surplusKw: round2(Math.max(0, delta))
deficitKw: round2(Math.max(0, -delta))
energyBalanceKwh: round2(delta * this.config.windowHours)
```

Exemples :

| Foyer | Production | Consommation | Delta | Résultat |
| --- | ---: | ---: | ---: | --- |
| Aurora | 5,20 | 4,00 | +1,20 | Surplus de 1,20 kW |
| Helios | 3,10 | 4,60 | -1,50 | Déficit de 1,50 kW |
| Cedar | 4,00 | 4,00 | 0,00 | Équilibré |

Avec une fenêtre de `0,25 h` :

```text
Aurora : 1,20 × 0,25 = 0,30 kWh disponibles
Helios : 1,50 × 0,25 = 0,375 kWh nécessaires, arrondis à 0,37 kWh
```

### 7.5 Ce qui change d'une simulation à l'autre

Les valeurs changent à chaque run car le code utilise `Math.random()` :

- ordre des maisons ;
- facteur daylight ;
- surplus ou déficit aléatoire ;
- petites variations de charge.

Le graphique conserve **un point par simulation réussie**, jusqu'à 48 points. Quand la limite est atteinte, les points les plus anciens sont supprimés.

### 7.6 Ce qui ne change pas automatiquement

Les soldes de tokens ne changent pas pendant `Run simulation`. `runSimulation()` copie explicitement les lectures dans les foyers mais conserve `tokenBalanceKwh`.

Ils ne changent qu'après une exécution réussie.

### 7.7 Ce qui est local et ce qui est on-chain

| Élément | Local | Blockchain |
| --- | --- | --- |
| Lectures kW | Oui | Non |
| Rôle producteur / consommateur | Oui | Non |
| Propositions M-1, M-2, M-3 | Oui, en mémoire | Non |
| Solde si mode simulation | Oui | Non |
| Solde si mode connected | Copie locale | Oui, source de vérité |
| Enregistrement SIM | Oui | Non |
| Enregistrement TX | Copie locale | Oui, via event |

---

<a id="s8"></a>

## 8. Algorithme de matching — explication détaillée

Fichier : `server/matching.js`.

### 8.1 Principe général

L'algorithme est **glouton** : il prend d'abord les plus gros surplus et les associe aux plus gros déficits. Il ne cherche pas la solution optimale globale ; il construit des propositions valides et rapides à comprendre.

### 8.2 Les dix étapes demandées

1. **Identification des vendeurs.** `surplusKw > 0.05`.
2. **Identification des acheteurs.** `deficitKw > 0.05`.
3. **Surplus disponible.** `surplusKw × windowHours`, plafonné par `tokenBalanceKwh`.
4. **Déficit disponible.** `deficitKw × windowHours`, plafonné par `quotaKwh - tokenBalanceKwh`.
5. **Association.** Le plus gros vendeur est essayé avec le plus gros acheteur.
6. **Quantité transférable.** `min(surplus restant, besoin restant)`, arrondi vers le bas au centième.
7. **Propositions multiples.** On continue jusqu'à `MAX_MATCHES = 3`.
8. **Propositions invalides.** Tout montant `< 0.1 kWh` est ignoré. La même énergie est consommée une seule fois.
9. **Soldes et quotas.** Le vendeur est plafonné par son solde ; l'acheteur par son quota restant.
10. **Validation avant exécution.** Le moteur relit les soldes et vérifie les doublons avant chaque envoi.

### 8.3 Exemple numérique complet

Supposons la fenêtre de 15 minutes :

| Foyer | Rôle | Puissance | Énergie de fenêtre | Solde | Quota |
| --- | --- | ---: | ---: | ---: | ---: |
| Cedar (3) | Vendeur | +1,08 kW | 0,27 kWh | 36,00 | 72,00 |
| Helios (2) | Acheteur | -1,20 kW | 0,30 kWh | 36,00 | 72,00 |

Calcul :

```text
offre vendeur  = min(1,08 × 0,25 ; 36,00) = 0,27 kWh
besoin acheteur = min(1,20 × 0,25 ; 72 - 36) = 0,30 kWh
transfert = min(0,27 ; 0,30) = 0,27 kWh
coût indicatif = max(0,01 ; 0,27 × 0,18) = 0,05 €
```

La proposition créée contient notamment :

```json
{
  "id": "M-1",
  "sellerId": "H-03",
  "sellerChainId": 3,
  "sellerName": "Cedar House",
  "buyerId": "H-02",
  "buyerChainId": 2,
  "buyerName": "Helios House",
  "energyKwh": 0.27,
  "estimatedCostEur": 0.05,
  "status": "proposed"
}
```

Ce JSON est un exemple pédagogique : les valeurs réelles dépendent de la simulation.

### 8.4 Ce que le matching ne fait pas

`buildMatches()` ne fait **aucun** appel blockchain. Il ne signe rien, n'envoie rien et ne modifie aucun solde.

Il renvoie seulement une liste de propositions que l'utilisateur peut examiner. La transaction n'existe qu'après un clic sur *Execute exchange* ou *Execute all remaining exchanges*.

---

<a id="s9"></a>

## 9. Smart contract Solidity — explication conceptuelle

Fichier : `contracts/SolarChainEnergy.sol`.

### 9.1 Déclaration et constantes

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract SolarChainEnergy {
    uint256 public constant UNIT = 1e18;
    uint256 public constant MAX_HOUSEHOLDS = 4;
    uint256 private constant MIN_TRANSFER = UNIT / 10;
    uint256 public constant INITIAL_BALANCE = 36 * UNIT;
    uint256 public constant HOUSEHOLD_QUOTA = 72 * UNIT;
```

- `pragma ^0.8.20` autorise Solidity 0.8.20 ou plus, avant 0.9.0.
- `UNIT` définit 1 kWh avec 18 décimales.
- `MIN_TRANSFER = UNIT / 10` vaut donc `0,1 kWh`.
- `INITIAL_BALANCE` vaut `36 kWh`.
- `HOUSEHOLD_QUOTA` vaut `72 kWh`.

### 9.2 Structure d'un foyer

```solidity
struct Household {
    string name;
    uint256 balance;
    uint256 quota;
    bool exists;
}
```

Le contrat stocke le nom, le solde, le quota et un drapeau `exists`. Les foyers sont dans un `mapping` privé indexé par ID.

### 9.3 Propriétaire et compteurs

```solidity
address public immutable owner;
uint256 public householdCount;
uint256 public transferCount;
uint256 public tariffCentsPerKWh;
```

- `owner` est le compte qui a déployé le contrat ;
- `householdCount` vaut 4 après le constructeur ;
- `transferCount` augmente à chaque transfert accepté ;
- `tariffCentsPerKWh` vaut 18 au départ.

### 9.4 Constructeur

```solidity
constructor() {
    owner = msg.sender;
    tariffCentsPerKWh = 18;

    _registerHousehold("Aurora House");
    _registerHousehold("Helios House");
    _registerHousehold("Cedar House");
    _registerHousehold("Meridian House");
}
```

Le constructeur ne prend **aucun paramètre**. Il enregistre les quatre maisons dans l'ordre des IDs 1 à 4.

`_registerHousehold()` donne à chaque maison `36 kWh` de solde et `72 kWh` de quota.

### 9.5 Lecture d'un foyer

```solidity
function getHousehold(
    uint256 householdId
) external view returns (string memory name, uint256 balance, uint256 quota) {
    Household storage household = _households[householdId];
    if (!household.exists) revert UnknownHousehold(householdId);
    return (household.name, household.balance, household.quota);
}
```

C'est un appel de **lecture** : il ne change rien et ne coûte pas de gas de transaction. Le backend l'utilise au démarrage et avant chaque exécution.

### 9.6 Restriction d'accès

```solidity
modifier onlyOwner() {
    if (msg.sender != owner) revert Unauthorized();
    _;
}
```

Seul le propriétaire peut appeler `transferEnergy()` et `setTariff()`. Le backend utilise la clé de l'opérateur, et cette clé doit correspondre à `owner`.

### 9.7 Fonction de transfert

```solidity
function transferEnergy(
    uint256 sellerId,
    uint256 buyerId,
    uint256 amount
) external onlyOwner returns (uint256 transferId) {
    if (sellerId == buyerId) revert SameHousehold();
    if (amount < MIN_TRANSFER) revert InvalidAmount();

    Household storage seller = _households[sellerId];
    Household storage buyer = _households[buyerId];

    if (!seller.exists) revert UnknownHousehold(sellerId);
    if (!buyer.exists) revert UnknownHousehold(buyerId);

    if (seller.balance < amount) {
        revert InsufficientBalance(seller.balance, amount);
    }

    uint256 resultingBuyerBalance = buyer.balance + amount;
    if (resultingBuyerBalance > buyer.quota) {
        revert QuotaExceeded(buyer.quota, resultingBuyerBalance);
    }

    seller.balance -= amount;
    buyer.balance += amount;
    transferCount += 1;
    transferId = transferCount;

    uint256 costCents = (amount * tariffCentsPerKWh + UNIT / 2) / UNIT;

    emit EnergyTransferred(
        transferId,
        sellerId,
        buyerId,
        amount,
        costCents,
        block.timestamp
    );
}
```

### 9.8 Conditions acceptées et refusées

Le transfert est **accepté** seulement si :

- l'appelant est `owner` ;
- `sellerId != buyerId` ;
- `amount >= 0,1 kWh` ;
- les deux IDs existent ;
- le vendeur a assez de tokens ;
- l'acheteur ne dépasse pas son quota.

Le transfert est **refusé** avec une erreur personnalisée :

| Erreur | Cause |
| --- | --- |
| `Unauthorized` | L'appelant n'est pas le propriétaire. |
| `SameHousehold` | Vendeur et acheteur sont identiques. |
| `InvalidAmount` | Montant inférieur à 0,1 kWh. |
| `UnknownHousehold` | ID inexistant. |
| `InsufficientBalance` | Solde vendeur trop faible. |
| `QuotaExceeded` | Solde acheteur dépasserait 72 kWh. |

En cas de `revert`, **aucun état n'est modifié** : ni solde, ni compteur, ni événement.

### 9.9 Événement et coût

```solidity
event EnergyTransferred(
    uint256 indexed transferId,
    uint256 indexed sellerId,
    uint256 indexed buyerId,
    uint256 amount,
    uint256 costCents,
    uint256 timestamp
);
```

L'événement est la « trace publique » du transfert. Le backend le lit avec `queryFilter()` pour reconstruire l'historique.

Le coût est calculé ainsi :

```text
costCents = (amount × tariffCentsPerKWh + UNIT / 2) / UNIT
```

Le `+ UNIT / 2` permet d'arrondir au centime le plus proche.

### 9.10 Tarif

```solidity
function setTariff(uint256 newTariffCentsPerKWh) external onlyOwner {
    uint256 previousCents = tariffCentsPerKWh;
    tariffCentsPerKWh = newTariffCentsPerKWh;
    emit TariffUpdated(previousCents, newTariffCentsPerKWh);
}
```

La fonction existe et est protégée. Dans l'application actuelle, **aucun bouton ni route API ne l'appelle** : le tarif reste donc celui du contrat, soit 18 centimes. L'événement `TariffUpdated` existe, mais l'historique de l'application ne lit que `EnergyTransferred`.

### 9.11 Pourquoi 18 décimales ?

Ethereum manipule des nombres entiers. Pour représenter des décimales sans imprécision, on multiplie par `10^18`.

```text
0,27 kWh × 10^18 = 270000000000000000
```

Le backend fait exactement cela avec :

```javascript
parseUnits(energyKwh.toFixed(2), 18)
```

Le `toFixed(2)` garantit deux décimales avant conversion, car le matching arrondit déjà au centième.

### 9.12 Trois types d'appels à ne pas confondre

| Type | Exemple | Change l'état ? | A un hash ? |
| --- | --- | --- | --- |
| Appel de lecture | `getHousehold(3)` | Non | Non |
| Transaction | `transferEnergy(3, 2, amount)` | Oui | Oui |
| Événement | `EnergyTransferred(...)` | C'est une conséquence | Visible dans le reçu |

---

<a id="s10"></a>

## 10. Remix IDE — tutoriel de déploiement réel

### 10.1 Deux situations bien distinctes

| Situation | Ce qu'il faut faire |
| --- | --- |
| Utiliser l'application SolarChain aujourd'hui | **Ne pas redéployer.** Utiliser l'adresse existante et la configuration `.env`. |
| Reproduire le déploiement dans un environnement de test séparé | Suivre la procédure ci-dessous. Le nouveau contrat aura une autre adresse et un état neuf. |

Le déploiement historique a déjà été fait. Cette section explique comment il a été réalisé, pour la présentation et la reproduction académique.

### 10.2 Étapes dans Remix

1. **Ouvrir Remix.** Allez sur https://remix.ethereum.org/. Cet éditeur fonctionne dans le navigateur, sans installation.

2. **Ouvrir le fichier du contrat.** Dans l'explorateur de fichiers, créez `SolarChainEnergy.sol` et collez le contenu de `contracts/SolarChainEnergy.sol`, ou utilisez directement le fichier du projet.

3. **Vérifier la version Solidity attendue.** Le fichier commence par :

   ```solidity
   pragma solidity ^0.8.20;
   ```

   Choisissez donc un compilateur compatible, par exemple `0.8.26`, utilisé lors de la préparation du projet.

4. **Compiler.** Ouvrez l'onglet *Solidity Compiler*, sélectionnez la version, activez l'optimisation si vous le souhaitez, puis cliquez sur *Compile SolarChainEnergy.sol*.

5. **Comprendre les messages.** Une erreur bloque la compilation ; il faut la corriger. Un avertissement n'empêche pas le déploiement, mais doit être lu. Le contrat fourni est volontairement simple et ne dépend d'aucune bibliothèque externe.

6. **Ouvrir Deploy & Run Transactions.** Cet onglet permet d'envoyer le contrat sur un réseau.

7. **Choisir l'environnement.** Sélectionnez *Injected Provider - MetaMask*. Cela signifie que Remix demandera à MetaMask de fournir le compte.

8. **Connecter MetaMask.** Dans la fenêtre MetaMask, choisissez le compte de test et acceptez la connexion au site Remix.

9. **Choisir Sepolia.** Dans MetaMask, sélectionnez le réseau *Sepolia*. Vérifiez que le compte possède du SepoliaETH pour payer le gas.

10. **Vérifier le compte.** Remix affiche l'adresse connectée. Elle doit être celle qui deviendra `owner`.

11. **Vérifier le constructeur.** Aucun paramètre n'est attendu : le champ *Deploy* reste vide.

12. **Cliquer sur Deploy.** Remix prépare une transaction de création de contrat.

13. **Confirmer dans MetaMask.** Vérifiez le réseau, le compte et les frais, puis confirmez.

14. **Attendre la confirmation.** Une transaction de déploiement doit être incluse dans un bloc. Tant que le reçu n'existe pas, l'adresse du contrat n'est pas définitivement utilisable.

15. **Copier l'adresse.** Une fois le contrat déployé, Remix affiche son adresse. C'est cette valeur qui alimente `CONTRACT_ADDRESS`.

16. **Ouvrir le contrat déployé.** Dans la liste *Deployed Contracts*, utilisez les boutons fournis par Remix pour appeler `owner`, `householdCount`, `transferCount`, `tariffCentsPerKWh` et `getHousehold`.

17. **Vérifier l'état initial attendu.** Juste après déploiement : `householdCount = 4`, `transferCount = 0`, `tariffCentsPerKWh = 18`, chaque foyer ayant `36 kWh` et un quota de `72 kWh`.

### 10.3 Ce que le déploiement ne fait pas

Le déploiement ne connecte pas automatiquement le tableau de bord. Il faut ensuite renseigner `.env` puis redémarrer le serveur, comme expliqué à la section 14.

---

<a id="s11"></a>

## 11. MetaMask — tutoriel complet pour débutant

### 11.1 Qu'est-ce qu'un portefeuille ?

Un **portefeuille** est un outil qui gère votre identité blockchain. Il ne « contient » pas vraiment des pièces comme une poche : il contient surtout une **clé privée** qui prouve que vous êtes le propriétaire d'une adresse.

### 11.2 Adresse publique et clé privée

| Élément | Analogie | Règle |
| --- | --- | --- |
| Adresse publique | Numéro de compte visible | Peut être partagée. |
| Clé privée | Mot de passe maître | Ne jamais la partager, ne jamais la coller dans un document. |

L'adresse publique du propriétaire du contrat est visible dans ce tutoriel. La clé privée n'y figure **jamais**.

### 11.3 Qu'est-ce qu'un réseau ?

Un réseau blockchain est l'environnement auquel le portefeuille se connecte. SolarChain utilise **Sepolia**, un réseau de test Ethereum. Les transactions y sont réelles techniquement, mais l'ETH utilisé n'a pas de valeur commerciale.

### 11.4 Obtenir du SepoliaETH

1. Dans MetaMask, sélectionnez *Sepolia*.
2. Copiez l'adresse publique du compte.
3. Utilisez un faucet, par exemple https://faucet.sepolia.dev/, pour recevoir une petite quantité de SepoliaETH de test.
4. Attendez quelques instants, puis vérifiez le solde affiché dans MetaMask.

Si le faucet refuse, vérifiez le réseau sélectionné, l'adresse copiée et les limites du service.

### 11.5 Rôle réel de MetaMask dans SolarChain

MetaMask a été utilisé pendant :

- la création ou la sélection du compte de test ;
- l'ajout / la sélection du réseau Sepolia ;
- la connexion de Remix ;
- l'approbation de la transaction de déploiement.

### 11.6 Rôle réel pendant les échanges

> **Point fondamental :** dans le tableau de bord actuel, l'utilisateur **ne voit pas de popup MetaMask à chaque échange**.

Le workflow normal utilise le compte configuré dans `.env` côté serveur :

```text
OPERATOR_PRIVATE_KEY → backend → ethers.js Wallet → signature → Sepolia
```

Cette clé reste dans le fichier `.env` du serveur. Elle n'est jamais envoyée au navigateur.

Ainsi :

- MetaMask sert à préparer et déployer ;
- le backend signe les exécutions avec le wallet opérateur ;
- l'utilisateur valide l'échange par le bouton *Execute exchange* de l'interface.

C'est un choix d'architecture de prototype, pas une absence de sécurité blockchain : le contrat vérifie que le signataire est bien `owner`.

---

<a id="s12"></a>

## 12. Ethereum Sepolia — notre contrat déployé

### 12.1 Informations vérifiées

| Élément | Valeur |
| --- | --- |
| Réseau | Ethereum Sepolia |
| Chain ID | `11155111` |
| Contrat | `0x339F603E611f7085f12De695f80a568fdC716460` |
| Propriétaire / opérateur | `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF` |
| Bloc de déploiement | `12220347` |
| Explorateur | https://sepolia.etherscan.io |
| Lien direct contrat | https://sepolia.etherscan.io/address/0x339F603E611f7085f12De695f80a568fdC716460 |

### 12.2 Que signifie le chain ID ?

Le **chain ID** identifie uniquement un réseau Ethereum. `11155111` désigne Sepolia. Une transaction préparée pour Sepolia ne doit pas être envoyée sur un autre réseau : le backend vérifie justement le chain ID retourné par le RPC.

### 12.3 Que signifie l'adresse du contrat ?

L'adresse est l'identifiant public du programme déployé. Elle permet de :

- lire ses fonctions publiques ;
- lui envoyer des transactions ;
- retrouver son code et ses événements sur Etherscan.

### 12.4 Pourquoi ne pas redéployer à chaque démarrage ?

Un contrat déployé coûte des frais et possède un état durable. Le redéployer créerait :

- une nouvelle adresse ;
- de nouveaux soldes initiaux à `36 kWh` ;
- un nouveau `transferCount` à `0` ;
- un historique vide.

L'application doit donc **se connecter** au contrat existant, pas en créer un nouveau.

### 12.5 État vérifié au moment de la rédaction

Une vérification en lecture seule a confirmé :

| Valeur | Résultat |
| --- | ---: |
| `owner` | `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF` |
| `householdCount` | `4` |
| `tariffCentsPerKWh` | `18` |
| `transferCount` | `2` |
| Solde Aurora / Helios / Cedar / Meridian | `35,63 / 36,26 / 36,00 / 36,11 kWh` |
| Quota de chaque foyer | `72 kWh` |

Deux transactions confirmées ont été vérifiées avec un reçu `status = 0x1` et un log `EnergyTransferred` :

| ID transfert | Vendeur → Acheteur | Montant | Hash | Bloc |
| --- | --- | ---: | --- | ---: |
| 1 | Aurora (1) → Helios (2) | 0,26 kWh | `0xc9e59f3856a292066ba4cce94b8a7d31d46bcd34cc3dbf04b08ffdb4860a9635` | 12220564 |
| 2 | Aurora (1) → Meridian (4) | 0,11 kWh | `0x2fb0d1d5f3ebf3b4c76fc07e21a9de475a6b3f031c418807969fe5fa492eaccd` | 12220565 |

Ces deux réussites sont affirmées parce que les reçus publics ont été vérifiés. Aucune autre réussite n'est supposée.

---

<a id="s13"></a>

## 13. ethers.js et connexion blockchain du backend

Fichier : `server/blockchain.js`.

### 13.1 Ce qu'est ethers.js

ethers.js est une bibliothèque JavaScript qui sait :

- parler à un nœud Ethereum via RPC ;
- lire des fonctions d'un contrat ;
- créer une signature avec une clé privée ;
- envoyer une transaction ;
- attendre un reçu ;
- décoder les événements.

### 13.2 Chargement de l'ABI

```javascript
const ABI = JSON.parse(
  fs.readFileSync(
    new URL('../contracts/SolarChainEnergy.abi.json', import.meta.url),
    'utf8',
  ),
);
```

Le backend ne devine pas les fonctions : il lit le fichier ABI fourni.

### 13.3 Provider, wallet et contract

```javascript
this.provider = new JsonRpcProvider(rpcUrl);
this.wallet = new Wallet(operatorPrivateKey, this.provider);
this.contract = new Contract(contractAddress, ABI, this.wallet);
```

| Objet | Rôle |
| --- | --- |
| `JsonRpcProvider` | Connexion en lecture/écriture au nœud Sepolia. |
| `Wallet` | Représente le compte opérateur et signe les transactions. |
| `Contract` | Objet JavaScript correspondant au contrat déployé. |

Le wallet est créé côté serveur seulement. Le frontend ne reçoit jamais la clé.

### 13.4 Vérifications au démarrage

`init()` vérifie dans l'ordre :

1. présence des trois variables blockchain obligatoires ;
2. validité de `CONTRACT_ADDRESS` avec `isAddress()` ;
3. connexion RPC avec `getNetwork()` ;
4. lecture du chain ID ;
5. présence de bytecode avec `getCode()` ;
6. lecture de `owner`, `householdCount`, `tariffCentsPerKWh`, `transferCount` ;
7. correspondance entre `owner` et l'adresse dérivée de la clé opérateur ;
8. présence exacte de quatre foyers ;
9. lecture des soldes via `getHousehold()` ;
10. chargement de l'historique via `queryFilter()`.

Le mode `connected` n'est annoncé qu'à la fin de ces vérifications.

### 13.5 Lecture des foyers

```javascript
const [name, balance, quota] = await this.contract.getHousehold(chainId);
```

Les montants retournés sont convertis avec `formatUnits(balance, 18)` pour passer des unités internes aux kWh lisibles.

### 13.6 Préparation et envoi d'une transaction

```javascript
const amount = parseUnits(energyKwh.toFixed(2), 18);

const gasEstimate = await this.contract.transferEnergy.estimateGas(
  sellerChainId,
  buyerChainId,
  amount,
);
const gasLimit = (gasEstimate * 120n) / 100n;

const tx = await this.contract.transferEnergy(
  sellerChainId,
  buyerChainId,
  amount,
  { gasLimit, nonce: this.nextNonce },
);
```

Étapes :

1. conversion kWh → unités internes ;
2. estimation du gas ;
3. ajout d'une marge de 20 % ;
4. récupération du nonce `pending` ;
5. signature par le wallet ;
6. diffusion via le RPC ;
7. incrémentation locale du nonce après l'acceptation de la transaction.

### 13.7 Reçu et décodage de l'événement

```javascript
const receipt = await tx.wait(1);
if (!receipt || receipt.status !== 1) {
  throw new Error('The transfer transaction was not confirmed.');
}

for (const log of receipt.logs) {
  const parsed = this.contract.interface.parseLog(log);
  if (parsed?.name === 'EnergyTransferred') {
    event = parsed;
    break;
  }
}
```

Le transfert n'est considéré comme réussi que si :

- le reçu existe ;
- `receipt.status === 1` ;
- un événement `EnergyTransferred` est présent.

### 13.8 Historique

```javascript
const events = await this.contract.queryFilter(
  this.contract.filters.EnergyTransferred(),
  this.config.chain.fromBlock,
  'latest',
);
```

Chaque événement est transformé en objet lisible avec `transferId`, vendeur, acheteur, kWh, coût, horodatage, hash et numéro de bloc.

### 13.9 Gestion du nonce

`this.nextNonce` est lu avec :

```javascript
this.provider.getTransactionCount(this.operatorAddress, 'pending')
```

Si une erreur de nonce survient avant l'envoi, le backend rafraîchit une fois le nonce et réessaie. Si un hash existe déjà, il ne réessaie pas : deux transferts pourraient sinon être soumis.

---

<a id="s14"></a>

## 14. Configuration de l'environnement

### 14.1 Principe général

Le fichier `.env` contient des réglages locaux. Il est lu par `server/config.js` au démarrage. Les variables déjà présentes dans `process.env` priment sur celles du fichier.

> **Règle de sécurité :** `.env` est ignoré par Git. Il ne doit jamais être partagé. Il contient une clé privée de test.

### 14.2 Variables réellement utilisées

| Variable | Défaut | Utilisation réelle dans le code |
| --- | --- | --- |
| `PORT` | `3000` | Port du serveur HTTP. |
| `SCENARIO_WINDOW_HOURS` | `0,25` | Fenêtre d'énergie d'un scénario. |
| `SETTLEMENT_WINDOW_HOURS` | `0,25` | Utilisé seulement si `SCENARIO_WINDOW_HOURS` est absent. |
| `TARIFF_EUR_PER_KWH` | `0,18` | Tarif affiché en mode simulation. En mode connected, le contrat est la source. |
| `RPC_URL` | vide | Endpoint JSON-RPC. |
| `CONTRACT_ADDRESS` | vide | Adresse du contrat déployé. |
| `OPERATOR_PRIVATE_KEY` | vide | Clé du wallet opérateur, côté serveur uniquement. |
| `EXPLORER_URL` | vide | Base des liens Etherscan, slash final supprimé. |
| `CHAIN_FROM_BLOCK` | `0` | Premier bloc scanné pour les événements. |

### 14.3 Variables présentes mais inactives

`.env.example` contient encore :

```dotenv
SIMULATION_TICK_MS=4000
SETTLEMENT_INTERVAL_MS=20000
```

Ces deux variables sont **ignorées** par `server/config.js`. Il n'existe aucun timer de simulation ou de règlement dans cette version.

### 14.4 Template sûr

```dotenv
# Port du serveur local
PORT=3000

# Fenêtre d'énergie : 0,25 = 15 minutes
SCENARIO_WINDOW_HOURS=0.25
SETTLEMENT_WINDOW_HOURS=0.25

# Tarif indicatif en mode simulation
TARIFF_EUR_PER_KWH=0.18

# Blockchain - laisser vide pour le mode simulation
RPC_URL=
CONTRACT_ADDRESS=
OPERATOR_PRIVATE_KEY=

# Explorateur et bloc de départ des événements
EXPLORER_URL=
CHAIN_FROM_BLOCK=0
```

> Remplacez les trois champs blockchain par vos propres valeurs uniquement dans votre `.env` local. Ne publiez jamais la valeur de `OPERATOR_PRIVATE_KEY`.

### 14.5 Commandes utiles

**Commande 1 — Copier le modèle de configuration.**

- **Où :** dans le dossier du projet `C:\Users\DELL\Desktop\2026\blockchain\solarchain`.
- **Ce que fait la commande :** crée `.env` à partir de `.env.example`.

```bash
cp .env.example .env
```

- **Sortie attendue :** aucune sortie ; le fichier `.env` apparaît.
- **Si cela échoue :** sous PowerShell, `cp` est un alias de `Copy-Item`. Vérifiez le dossier courant et les droits d'écriture. Si `.env` existe déjà, conservez-le ou faites une copie de sauvegarde avant de le remplacer.

**Commande 2 — Installer les dépendances.**

- **Où :** à la racine du projet.
- **Ce que fait la commande :** installe Next.js, React, ethers et les dépendances du `package.json`.

```bash
npm install
```

- **Sortie attendue :** un résumé indiquant les paquets installés, puis le retour à l'invite.
- **Si cela échoue :** vérifiez votre connexion Internet, la version de Node.js et le fichier `package-lock.json`.

**Commande 3 — Lancer le serveur en développement.**

- **Où :** à la racine du projet.
- **Ce que fait la commande :** démarre `node server.mjs`, prépare Next.js et ouvre le port configuré.

```bash
npm run dev
```

- **Sortie attendue :**

```text
SolarChain · P2P solar energy microgrid
Local:    http://localhost:3000
Mode:     blockchain connected · sepolia · 0x339F...6460
Workflow: manual · Run simulation → Execute exchanges
```

- **Si cela échoue :** si vous voyez `EADDRINUSE`, arrêtez l'ancien serveur avant d'en démarrer un autre. Si le mode est `simulation mode`, vérifiez les trois variables blockchain et relancez. Si le mode est `blockchain error`, lisez le message dans la console.

**Commande 4 — Lire l'état du serveur.**

- **Où :** dans un terminal, pendant que le serveur tourne.
- **Ce que fait la commande :** demande l'état JSON sans rien modifier.

```bash
curl -s http://127.0.0.1:3000/api/state
```

- **Sortie attendue :** un JSON contenant `simulation`, `summary`, `households`, `blockchain`, etc.
- **Si cela échoue :** le serveur n'est pas démarré, le port est different ou le pare-feu bloque l'accès local.

**Commande 5 — Lire l'historique complet.**

- **Où :** dans un terminal, pendant que le serveur tourne.
- **Ce que fait la commande :** récupère toutes les transactions connues.

```bash
curl -s http://127.0.0.1:3000/api/transactions
```

- **Sortie attendue :** un JSON avec `transactions`, `total`, `blockchain` et `tariff`.
- **Si cela échoue :** mêmes vérifications que la commande 4.

**Commande 6 — Construire la version de production.**

- **Où :** à la racine du projet.
- **Ce que fait la commande :** compile les pages Next.js dans le dossier `.next`.

```bash
npm run build
```

- **Sortie attendue :** une liste de routes compilées, puis une fin sans erreur.
- **Si cela échoue :** lisez le premier message d'erreur, corrigez-le, puis relancez. N'utilisez pas en même temps le cache `.next` et `.next-dev`.

**Commande 7 — Démarrer en production.**

- **Où :** à la racine du projet, après `npm run build`.
- **Ce que fait la commande :** lance `node server.mjs --prod`.

```bash
npm run start
```

- **Sortie attendue :** le même bandeau de démarrage, avec les pages optimisées.
- **Si cela échoue :** assurez-vous que le build a réussi et qu'aucun autre serveur n'occupe le port.

### 14.6 Pourquoi redémarrer après modification de `.env` ?

`loadEnvFile()` est appelé une seule fois au démarrage de `server.mjs`. Modifier `.env` pendant que le serveur tourne n'a aucun effet immédiat. Il faut arrêter puis relancer le serveur.

### 14.7 Pourquoi la clé ne doit jamais aller au frontend ?

Si la clé était envoyée au navigateur, n'importe qui pourrait signer des transactions à la place de l'opérateur. Ici, seule la couche serveur l'utilise. Le navigateur reçoit uniquement l'adresse publique dérivée, via `blockchain.operatorAddress`.

---

<a id="s15"></a>

## 15. Échange complet — pas à pas

### 15.1 Exemple pédagogique

Nous prenons l'exemple :

```text
Cedar House (ID 3) → Helios House (ID 2)
Montant : 0,27 kWh
```

Les valeurs des capteurs sont aléatoires : cette paire exacte peut ou non apparaître lors d'une simulation réelle. Le montant `0,27 kWh` est conforme aux règles : supérieur à `0,1 kWh` et convertible en 18 décimales.

### 15.2 Les 23 étapes

| Étape | Responsable | Action |
| ---: | --- | --- |
| 1 | Utilisateur | Clique sur *Run simulation*. |
| 2 | Frontend | Envoie `POST /api/simulate`. |
| 3 | Backend | `buildScenario()` tire les lectures des quatre foyers. |
| 4 | Backend | Calcule `delta = production - consommation`. |
| 5 | Matching | Crée une proposition Cedar → Helios de 0,27 kWh. |
| 6 | Backend | Renvoie `state` avec `proposedMatches`. |
| 7 | Frontend | Affiche la carte *Proposed*. |
| 8 | Utilisateur | Vérifie vendeur, acheteur, kWh et coût. |
| 9 | Utilisateur | Clique sur *Execute exchange*. |
| 10 | Frontend | Envoie `POST /api/execute-match` avec `{"matchId":"M-1"}`. |
| 11 | Backend | Relit les soldes du contrat et appelle `validateMatch()`. |
| 12 | Backend | Convertit `0.27` en `270000000000000000` avec `parseUnits`. |
| 13 | ethers.js | Estime le gas puis applique la marge de 20 %. |
| 14 | ethers.js | Le wallet opérateur signe la transaction. |
| 15 | RPC | La transaction est diffusée vers Sepolia. |
| 16 | Ethereum | La transaction est incluse dans un bloc. |
| 17 | Contrat | Vérifie ses règles puis débite/crédite les soldes. |
| 18 | Contrat | Émet `EnergyTransferred`. |
| 19 | Backend | Reçoit le reçu avec `status = 1` et décode l'event. |
| 20 | Backend | Ajoute `TX-000003` à l'historique et met à jour les soldes. |
| 21 | Backend | Renvoie un nouveau `state`. |
| 22 | Frontend | La carte passe à *Executed* avec le hash. |
| 23 | Utilisateur | Ouvre Etherscan pour vérifier le reçu et les logs. |

> **`TX-000003` est un exemple de numérotation.** Le vrai ID dépend de `transferCount` au moment de l'exécution.

### 15.3 Diagramme de séquence

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant FE as Frontend React
    participant API as server/api.js
    participant EN as server/simulation.js
    participant MA as server/matching.js
    participant BC as server/blockchain.js
    participant ETH as ethers.js
    participant RPC as RPC Sepolia
    participant SC as Contrat SolarChainEnergy

    U->>FE: Clic Run simulation
    FE->>API: POST /api/simulate
    API->>EN: runSimulation()
    EN->>EN: buildScenario()
    EN->>MA: buildMatches(households)
    MA-->>EN: propositions M-1, M-2...
    EN-->>API: ok + state
    API-->>FE: JSON
    FE-->>U: Cartes Proposed affichées

    U->>FE: Clic Execute exchange M-1
    FE->>API: POST /api/execute-match
    API->>EN: executeMatch("M-1")
    EN->>BC: refreshHouseholds()
    BC->>ETH: getHousehold(1..4)
    ETH->>RPC: eth_call
    RPC-->>ETH: soldes et quota
    ETH-->>BC: valeurs lues
    BC-->>EN: état à jour
    EN->>EN: validateMatch()
    EN->>BC: executeTransfer(match)
    BC->>ETH: estimateGas + transferEnergy
    ETH->>RPC: transaction signée
    RPC->>SC: appel transferEnergy
    SC->>SC: vérifie owner, IDs, montant, solde, quota
    SC-->>RPC: event EnergyTransferred
    RPC-->>ETH: reçu status 1
    ETH-->>BC: reçu + log décodé
    BC-->>EN: transaction confirmée
    EN-->>API: ok + state mis à jour
    API-->>FE: JSON
    FE-->>U: Carte Executed + hash
```

### 15.4 Ce qui se passe si le reçu est négatif

Si `receipt.status !== 1` ou si l'événement est absent :

- aucune transaction réussie n'est enregistrée ;
- aucun solde n'est modifié dans l'interface ;
- la carte passe à `Failed` ;
- le message affiché est simple ;
- un retry n'est autorisé que si aucun hash n'a été soumis.

---

<a id="s16"></a>

## 16. Gas et échecs de transaction

### 16.1 Definitions simples

| Terme | Explication avec une analogie |
| --- | --- |
| Gas | Le « carburant » nécessaire pour exécuter une instruction blockchain. |
| Gas Used | La quantité réellement brûlée à la fin. |
| Gas Limit | Le réservoir maximum que vous autorisez avant le départ. |
| Gas Price | Le prix payé pour chaque unité de carburant. |
| Transaction Fee | La facture totale, environ `Gas Used × Gas Price`. |
| SepoliaETH | L'ETH de test utilisé pour payer cette facture sur Sepolia. |

### 16.2 Le problème réellement rencontré

Le backend utilisait auparavant une limite fixe :

```javascript
gasLimit: 150000n
```

Or une estimation réelle de `transferEnergy` a donné environ `167513` gas. Le réservoir était donc trop petit.

Trois transactions historiques ont été vérifiées comme échouées :

| Hash court | Bloc | Status | Gas Used | Logs |
| --- | ---: | --- | ---: | ---: |
| `0xf9f0400b3e6e…` | 12220491 | `0x0` | 150000 | 0 |
| `0xba0368aaa1ab…` | 12220492 | `0x0` | 150000 | 0 |
| `0x78dcea6d730a…` | 12220477 | `0x0` | 150000 | 0 |

`status = 0x0` signifie échec. Aucun log `EnergyTransferred` n'a été émis. Les frais de test ont tout de même été consommés.

> Une transaction échouée peut donc coûter du gas sans rien changer dans le contrat.

### 16.3 La correction réellement présente dans le code

`server/blockchain.js` contient maintenant :

```javascript
const gasEstimate = await this.contract.transferEnergy.estimateGas(
  sellerChainId,
  buyerChainId,
  amount,
);
const gasLimit = (gasEstimate * 120n) / 100n;
```

Avec une estimation de `167513` :

```text
167513 × 120 / 100 = 201015 gas
```

La marge de 20 % absorbe les petites variations.

Les deux transactions confirmées vérifiées à la section 12 montrent que le nouveau chemin a fonctionné : leurs reçus ont `status = 0x1` et contiennent un log.

### 16.4 Messages affichés à l'utilisateur

Le code transforme les erreurs techniques en phrases courtes. Par exemple :

```text
The network transaction could not complete, so no energy was moved.
The platform is correcting the network transaction parameters.
You can retry this exchange from the card.
```

Si la transaction a déjà été soumise, le message indique qu'il n'y aura pas de second envoi et qu'il faut lancer une nouvelle simulation.

Les détails RPC bruts restent dans la console du serveur pour le débogage.

### 16.5 Failed, pending, confirmed

| État | Signification | Que faire ? |
| --- | --- | --- |
| **Pending** | La transaction est envoyée mais pas encore incluse dans un bloc. | Ne pas cliquer frénétiquement sur Retry. Attendre le reçu. |
| **Failed** | Le reçu existe avec `status = 0`. | Aucun solde n'a changé. Lire le message et relancer une simulation si nécessaire. |
| **Confirmed** | Le reçu a `status = 1` et l'event est présent. | Ouvrir Etherscan avec le hash. |

### 16.6 Pourquoi les soldes n'attendent pas le reçu ?

Le backend n'applique le changement d'état local qu'après :

```javascript
receipt.status === 1 && event.name === 'EnergyTransferred'
```

Ainsi, une erreur de gas ne peut pas afficher un transfert qui n'a jamais eu lieu.

### 16.7 Protection contre les doubles envois

Le moteur vérifie :

- `match.status === 'executed'` ;
- `match.status === 'processing'` ;
- `executionKey = scenarioId:matchId` déjà présente ;
- hash déjà présent ;
- `transferId` déjà présent ;
- `error.submitted` après une erreur post-envoi.

Le frontend désactive aussi ses boutons pendant `executing`.

---

<a id="s17"></a>

## 17. Etherscan — tutoriel de vérification

### 17.1 Ouvrir la transaction

1. Allez sur https://sepolia.etherscan.io/.
2. Collez le hash dans la barre de recherche.
3. Appuyez sur Entrée.
4. Vous arrivez sur la page de la transaction.

Exemple de hash confirmé :

```text
0xc9e59f3856a292066ba4cce94b8a7d31d46bcd34cc3dbf04b08ffdb4860a9635
```

### 17.2 Que lire dans la page

| Champ | Signification dans SolarChain |
| --- | --- |
| Status | `Success` seulement si le reçu vaut `1`. |
| Block | Le bloc qui contient la transaction. |
| From | L'adresse de l'opérateur, donc le `owner` attendu. |
| To | L'adresse du contrat `0x339F…6460`. |
| Value | `0 ETH` : nous transférons des tokens de comptabilité, pas de l'ETH. |
| Gas Price | Prix unitaire payé sur Sepolia. |
| Transaction Fee | Frais réels payés en SepoliaETH. |
| Logs | Événements émis pendant l'exécution. |

### 17.3 Trouver `EnergyTransferred`

Dans l'onglet *Logs*, cherchez l'événement nommé `EnergyTransferred`. Ses paramètres attendus sont :

- `transferId` ;
- `sellerId` ;
- `buyerId` ;
- `amount` ;
- `costCents` ;
- `timestamp`.

Les trois premiers sont `indexed`, ce qui signifie qu'ils sont plus faciles à filtrer dans l'explorateur.

### 17.4 Les quatre niveaux de certitude

| Niveau | Ce que cela prouve | Ce que cela ne prouve pas |
| --- | --- | --- |
| **Submitted** | Une requête a été acceptée par le nœud. | Que la transaction a réussi. |
| **Included in a block** | Le réseau l'a traitée. | Que le reçu est `1`. |
| **Receipt status 1** | L'exécution n'a pas revert. | Que l'événement attendu est présent. |
| **Event + status 1** | Le transfert a bien été enregistré par le contrat. | Qu'une livraison électrique physique a eu lieu. |

### 17.5 Ne pas se tromper

Une page Etherscan existe même pour une transaction échouée. Il faut donc toujours vérifier :

1. `Status = Success` ;
2. `Logs` contient `EnergyTransferred` ;
3. les IDs et le montant correspondent à la carte du tableau de bord.

---

<a id="s18"></a>

## 18. Promenade dans le tableau de bord

### 18.1 Overview

- **But :** voir l'état général du micro-réseau.
- **Actions :** Run simulation, Execute exchanges, navigation.
- **Source :** `/api/state` toutes les 2 secondes.
- **Résultat attendu :** résumé, graphique, quatre cartes, échanges récents.

### 18.2 Households

- **But :** comprendre chaque foyer.
- **Actions :** lecture seule.
- **Source :** `/api/state`.
- **Résultat attendu :** production, consommation, surplus/déficit, solde, quota.
- **Attention :** les valeurs kW viennent de la dernière simulation ; les tokens viennent du contrat ou du registre local.

### 18.3 Energy Exchanges

- **But :** examiner et exécuter.
- **Actions :** simuler, exécuter une carte, exécuter le reste.
- **Sources :** `/api/state`, `/api/simulate`, `/api/execute-match`, `/api/execute`.
- **Résultat attendu :** statuts Proposed → Processing → Executed ou Failed.

### 18.4 Transaction History

- **But :** vérifier toutes les écritures.
- **Source :** `/api/transactions` toutes les 3 secondes.
- **Résultat attendu :** tableau trié du plus récent au plus ancien, 10 lignes par page.

### 18.5 La carte Network

Quand tout est correct, la barre latérale affiche :

```text
Ethereum connected · sepolia · 0x339F…6460
```

Cela confirme que :

- le backend a réussi sa connexion RPC ;
- le chain ID est celui de Sepolia ;
- le bytecode existe à l'adresse ;
- l'opérateur correspond au `owner` ;
- quatre foyers ont été lus ;
- l'historique des événements a pu être chargé.

Cela **ne garantit pas** :

- que MetaMask est connecté dans le navigateur ;
- que la prochaine transaction réussira ;
- que des panneaux physiques existent ;
- qu'un paiement en euros a eu lieu.

---

<a id="s19"></a>

## 19. Registre local et enregistrements blockchain

### 19.1 Les deux familles d'enregistrements

| Type | Format ID | Hash | Source | Preuve ? |
| --- | --- | --- | --- | --- |
| Simulé | `SIM-000001` | `Off-chain` | Exécution locale | Non, simple trace pédagogique. |
| Confirmé | `TX-000001` | Hash réel | Event `EnergyTransferred` | Oui, vérifiable sur Etherscan. |

### 19.2 Que persiste réellement ?

| Donnée | Persistance |
| --- | --- |
| Scénario et propositions | Mémoire uniquement ; perdus au redémarrage. |
| Statuts des cartes | Mémoire uniquement. |
| Enregistrements SIM | `simulated-ledger.json`, ignoré par Git. |
| Enregistrements TX | Blockchain Sepolia ; relus à chaque démarrage. |

Au démarrage en mode connected, le moteur fusionne les enregistrements simulés persistés avec les événements on-chain. Il ne remplace pas les SIM par les TX.

### 19.3 Pourquoi SIM n'est pas une preuve blockchain ?

Un enregistrement `SIM` est créé par une ligne de code locale. Il n'a pas de hash, pas de bloc et pas de reçu. Il peut être supprimé avec le fichier JSON. Il sert à démontrer le workflow quand Sepolia est indisponible.

### 19.4 Accéder au même contrat depuis un autre ordinateur

Le contrat est public. Une autre instance de l'application peut lire le même historique si elle configure :

```dotenv
RPC_URL=https://votre-fournisseur-sepolia.example
CONTRACT_ADDRESS=0x339F603E611f7085f12De695f80a568fdC716460
EXPLORER_URL=https://sepolia.etherscan.io
CHAIN_FROM_BLOCK=12220347
```

Pour exécuter des transferts, elle doit aussi disposer de la clé de l'opérateur autorisé. Sans cette clé correspondant à `owner`, le mode `connected` refuse de démarrer.

> Le domaine `votre-fournisseur-sepolia.example` est un placeholder : remplacez-le par une vraie URL RPC. Ne copiez jamais une clé privée dans un document partagé.

### 19.5 État local au moment de la rédaction

La lecture de l'API a montré :

- 5 enregistrements `SIM` ;
- 2 enregistrements `Confirmed` ;
- un scénario en cours avec 2 propositions.

Certains horodatages SIM anciens peuvent afficher `—` car leur date d'origine n'était pas récupérable dans le fichier persistant.

---

<a id="s20"></a>

## 20. Démonstration complète pour un professeur

### 20.1 Préparation avant la présentation

1. Ouvrez le terminal à la racine du projet.
2. Démarrez le serveur comme indiqué à la section 14, commande 3.
3. Ouvrez http://127.0.0.1:3000.
4. Vérifiez la carte Network : `Ethereum connected · sepolia · 0x339F…6460`.
5. Gardez un onglet ouvert sur https://sepolia.etherscan.io/address/0x339F603E611f7085f12De695f80a568fdC716460.
6. N'exécutez aucune transaction avant le moment prévu de la démonstration.

### 20.2 Script à réciter et à montrer

| Étape | À ouvrir / à cliquer | Ce qu'il faut dire | Résultat attendu |
| --- | --- | --- | --- |
| 1 | Overview | « Voici quatre foyers virtuels. Les kW viennent d'une simulation locale. » | Quatre cartes avec rôles. |
| 2 | Carte Network | « Le backend est connecté à Sepolia et au contrat vérifié. » | `Ethereum connected`. |
| 3 | Bouton *Run simulation* | « Je génère un scénario. Rien n'est encore envoyé à la blockchain. » | Nouveau `SCN-...`, propositions. |
| 4 | Page Households | « Le surplus et le déficit sont calculés par production moins consommation. » | Rôles visibles. |
| 5 | Page Energy Exchanges | « Chaque carte est une proposition que je peux refuser ou exécuter. » | Cartes Proposed. |
| 6 | Une carte | « Je vérifie vendeur, acheteur, kWh et coût indicatif. » | Détails lisibles. |
| 7 | *Execute exchange* | « Je déclenche volontairement la transaction depuis le backend. » | Statut Processing puis Executed ou Failed. |
| 8 | Page History | « Une ligne Confirmed possède un vrai hash ; une ligne SIM n'en a pas. » | Tableau à jour. |
| 9 | Etherscan | « Je vérifie le reçu, pas seulement la page de transaction. » | Status Success et logs. |
| 10 | Retour Overview | « Les tokens ont bougé, les lectures kW restent celles du scénario. » | Soldes cohérents. |

### 20.3 Ce qu'il faut montrer sur Etherscan

Pour une transaction confirmée :

1. collez le hash ;
2. montrez `Status: Success` ;
3. montrez `To` avec l'adresse du contrat ;
4. montrez `Value: 0 ETH` ;
5. ouvrez *Logs* ;
6. montrez `EnergyTransferred` avec les IDs et le montant.

Les deux hashs confirmés vérifiés sont :

```text
0xc9e59f3856a292066ba4cce94b8a7d31d46bcd34cc3dbf04b08ffdb4860a9635
0x2fb0d1d5f3ebf3b4c76fc07e21a9de475a6b3f031c418807969fe5fa492eaccd
```

### 20.4 Que dire si la transaction échoue ?

> « Le contrat n'a rien modifié. Le reçu indique un échec et aucun événement n'a été émis. Le message de l'interface est volontairement simple ; le détail technique est dans le journal du serveur. Nous allons lancer une nouvelle simulation plutôt que de réessayer à l'aveugle. »

À montrer alors :

- la carte `Failed` ;
- l'absence de changement des soldes ;
- le cas échéant, le hash avec `Status: Failed` sur Etherscan ;
- l'absence de log `EnergyTransferred`.

### 20.5 Ce qu'il ne faut pas faire pendant la démo

- ne pas redéployer le contrat ;
- ne pas modifier le contrat ;
- ne pas coller la clé privée à l'écran ;
- ne pas cliquer plusieurs fois sur Execute ;
- ne pas afficher une page Etherscan comme preuve sans vérifier le `status`.

---

<a id="s21"></a>

## 21. Dépannage pratique

| Problème | Cause possible | Diagnostic | Correction |
| --- | --- | --- | --- |
| Ethereum disconnected | Variables blockchain absentes ou serveur ancien | Lire la carte Network et le bandeau de démarrage | Renseigner `.env`, redémarrer le serveur. |
| Wrong network | `RPC_URL` pointe vers un autre réseau | Comparer `chainId` affiché avec `11155111` | Utiliser un RPC Sepolia valide. |
| Wrong contract address | Adresse invalide ou autre contrat | `getCode` vide ou `householdCount` différent de 4 | Corriger `CONTRACT_ADDRESS` avec l'adresse vérifiée. |
| Invalid operator key | Clé privée mal copiée | Le wallet dérivé ne correspond pas à `owner` | Utiliser la clé du compte déployeur. |
| Operator not owner | Le contrat appartient à un autre compte | Message : `OPERATOR_PRIVATE_KEY does not belong to the contract owner` | Utiliser le bon compte ou déployer dans un environnement de test séparé. |
| Missing SepoliaETH | Compte opérateur sans solde de test | Transaction rejetée avant inclusion | Alimenter le compte via un faucet Sepolia. |
| RPC unavailable | Fournisseur hors service ou timeout | `lastError` dans `/api/state`, journal serveur | Changer de RPC ou vérifier la connexion réseau. |
| Gas estimation failure | La transaction reverserait déjà | Erreur avant l'envoi, aucun hash | Vérifier soldes, quota, IDs et montant ; lancer une nouvelle simulation. |
| Insufficient seller balance | Vendeur sous la quantité demandée | Message sur la carte ou `validateMatch()` | Lancer une nouvelle simulation ; le matching recalculera avec les soldes à jour. |
| Buyer quota exceeded | Acheteur dépasserait 72 kWh | Message sur la carte ou erreur `QuotaExceeded` | Choisir un autre scénario ; le quota est une règle du contrat. |
| Failed transaction | Gas insuffisant ou règle contractuelle violée | Hash présent, `status = 0x0`, 0 log | Vérifier Etherscan ; ne pas réessayer aveuglément ; nouvelle simulation. |
| Pending transaction | Transaction diffusée mais pas encore incluse | Hash présent, pas encore de reçu | Attendre ; ne pas soumettre une deuxième transaction. |
| INCORRECT `.env` configuration | Ancien serveur toujours actif ou mauvaise fenêtre | Comparer startup, `/api/state` et contenu du `.env` | Arrêter le serveur, corriger, redémarrer. |
| Port 3000 déjà utilisé | Un ancien processus écoute | Message `EADDRINUSE` | Arrêter l'ancien processus puis redémarrer. |
| Erreurs 404 après build | Mélange des caches `.next` et `.next-dev` | Pages absentes alors que l'API répond | Utiliser `npm run dev` ou `npm run build` + `npm run start` sans mélanger. |
| Enregistrements SIM disparus | Fichier `simulated-ledger.json` supprimé |Historique sans `SIM-...` | Conserver le fichier généré ; il est ignoré par Git mais persistant localement. |

---

<a id="s22"></a>

## 22. Limites et améliorations futures

### 22.1 Fonctionnalités réellement implémentées

- simulation manuelle de quatre compteurs virtuels ;
- calcul surplus / déficit ;
- matching glouton avec maximum trois propositions ;
- validation côté backend et côté contrat ;
- exécution manuelle d'une ou plusieurs propositions ;
- écriture on-chain optionnelle via Sepolia ;
- registre local simulé persistant ;
- historique fusionné et clairement étiqueté ;
- liens Etherscan ;
- messages d'erreur simplifiés ;
- estimation automatique du gas avec marge.

### 22.2 Ce qui n'est pas implémenté

| Domaine | État réel |
| --- | --- |
| Capteurs IoT | Aucun. Les lectures sont générées par `Math.random()`. |
| Compteurs physiques | Aucun. |
| Livraison électrique réelle | Aucune. Le transfert est un changement de solde. |
| Paiement en euros | Aucun. Le coût est indicatif. |
| ERC-20 | Aucun. Le contrat n'est pas un token standard. |
| Mint / burn | Aucun. |
| Gouvernance | Aucune. |
| Intelligence artificielle | Aucune. |
| Exécution automatique | Aucune. Chaque action vient d'un clic. |
| Wallet par transaction | Aucun popup MetaMask pendant l'usage normal. |
| Gestion multi-utilisateurs | Aucune. Un seul opérateur signe. |

### 22.3 Améliorations possibles, non présentes aujourd'hui

1. Connecter de vrais compteurs via une API sécurisée.
2. Ajouter des prévisions météo ou de production, avec des données réelles.
3. Remplacer le soleil aléatoire par un modèle statistique documenté.
4. Ajouter une file d'attente pour suivre les transactions `pending`.
5. Afficher l'historique des changements de tarif.
6. Séparer les rôles utilisateur avec plusieurs wallets.
7. Ajouter des tests automatisés pour le matching et la validation.
8. Créer un environnement de démonstration avec un RPC local.
9. Documenter davantage la sécurité de la clé opérateur, par exemple avec un coffre serveur.
10. Étendre le contrat avec des fonctionnalités de gouvernance, uniquement si le cadre académique le demande.

> Ces éléments sont des idées futures. Ils ne doivent pas être présentés comme existants.

---

<a id="s23"></a>

## 23. Glossaire alphabétique

| Terme | Explication simple |
| --- | --- |
| **ABI** | Fichier JSON qui décrit les fonctions d'un smart contract pour un programme JavaScript. |
| **API** | Moyen pour deux programmes de se parler, ici via des URLs HTTP. |
| **Balance** | Solde de tokens d'un foyer, exprimé en kWh. |
| **Bloc** | Groupe de transactions validées et ajoutées à la blockchain. |
| **Blockchain** | Registre public partagé, où les écritures sont vérifiables. |
| **Chain ID** | Numéro qui identifie un réseau blockchain, ici `11155111`. |
| **Contrat intelligent / Smart contract** | Programme public qui applique des règles et conserve un état. |
| **Déficit** | Situation où la consommation dépasse la production. |
| **Energy Token** | Unité de comptabilité du projet ; 1 token = 1 kWh. |
| **ERC-20** | Standard de token fongible Ethereum. SolarChain ne l'utilise pas. |
| **Etherscan** | Site web pour lire les transactions et les contrats sur Ethereum. |
| **ethers.js** | Bibliothèque JavaScript utilisée par le backend pour parler à Ethereum. |
| **Event** | Note émise par un contrat, visible dans le reçu de transaction. |
| **Faucet** | Service qui distribue des crypto-monnaies de test. |
| **Frontend** | Partie visible de l'application dans le navigateur. |
| **Gas** | Unité de mesure du travail nécessaire à une transaction. |
| **Gas Limit** | Maximum de gas que l'on autorise pour une transaction. |
| **Gas Price** | Prix payé pour chaque unité de gas. |
| **Gas Used** | Quantité de gas réellement consommée. |
| **Hash** | Identifiant unique d'une transaction. |
| **HTTP** | Protocole utilisé par le navigateur pour demander une page ou une donnée. |
| **JSON** | Format de texte structuré utilisé par les API. |
| **kWh** | Kilowattheure, quantité d'énergie consommée ou produite sur une durée. |
| **kW** | Kilowatt, puissance à un instant donné. |
| **Matching** | Opération qui associe un surplus à un déficit. |
| **MetaMask** | Portefeuille navigateur utilisé ici pour la préparation et le déploiement. |
| **Micro-réseau** | Petit réseau énergétique local reliant plusieurs foyers. |
| **Nonce** | Numéro d'ordre d'une transaction envoyée par un compte. |
| **Node.js** | Programme qui exécute JavaScript sur un serveur. |
| **P2P** | *Peer-to-peer*, échange direct entre deux pairs, ici deux foyers. |
| **Provider / RPC** | Connexion qui permet de lire la blockchain et d'envoyer des transactions. |
| **Quota** | Solde maximum autorisé pour un foyer, ici 72 kWh. |
| **Receipt / Reçu** | Preuve d'exécution d'une transaction, avec `status` et `logs`. |
| **Remix IDE** | Éditeur web utilisé pour compiler et déployer le contrat. |
| **Revert** | Annulation d'une transaction : aucun changement n'est conservé. |
| **Sepolia** | Réseau de test Ethereum utilisé par le projet. |
| **SepoliaETH** | ETH de test utilisé pour payer le gas sur Sepolia. |
| **Signer / Wallet** | Compte qui signe une transaction avec une clé privée. |
| **Simulation** | Génération locale de lectures, sans blockchain et sans capteurs réels. |
| **Smart contract** | Voir « Contrat intelligent ». |
| **Solidity** | Langage de programmation des smart contracts Ethereum. |
| **Surplus** | Situation où la production dépasse la consommation. |
| **Transaction** | Écriture envoyée à la blockchain et potentiellement incluse dans un bloc. |
| **Transaction Fee** | Frais payés pour faire traiter une transaction. |

---

<a id="s24"></a>

## 24. Résumé final

### 24.1 Résumé d'architecture en une page

```text
 Utilisateur
     │ clic
     ▼
 Next.js / React  ──── GET /api/state toutes les 2 s
     │ POST /api/simulate ou /api/execute-match
     ▼
 server.mjs → server/api.js → server/simulation.js
                                  │
                    server/matching.js
                                  │
                       server/blockchain.js
                                  │
                              ethers.js
                                  │
                        RPC Sepolia (11155111)
                                  │
                    SolarChainEnergy (0x339F...6460)
                                  │
                 reçu status 1 + EnergyTransferred
                                  │
                     historique + soldes mis à jour
                                  ▼
                         tableau de bord actualisé
```

### 24.2 Workflow complet d'un échange

```text
1. Run simulation
2. Lire surplus = production - consommation
3. Calculer kWh de la fenêtre = puissance × 0,25 h
4. buildMatches() crée jusqu'à 3 propositions
5. L'utilisateur examine les cartes
6. L'utilisateur clique sur Execute
7. Le backend revalide solde, quota, IDs et doublons
8. ethers.js estime le gas avec marge de 20 %
9. L'opérateur signe et la transaction part sur Sepolia
10. Le contrat vérifie ses règles
11. Le contrat met à jour les soldes
12. Le contrat émet EnergyTransferred
13. Le backend lit le reçu
14. L'historique et l'interface affichent le résultat
```

### 24.3 Responsabilités des technologies

| Technologie | Responsabilité dans SolarChain |
| --- | --- |
| Next.js / React | Interface et quatre pages. |
| Node.js | Serveur HTTP et orchestration. |
| JavaScript | Langage commun du frontend et du backend. |
| Solidity | Règles du contrat. |
| Sepolia | Réseau de test public. |
| ethers.js | Lecture, signature, envoi et décodage. |
| ABI | Traduction des fonctions du contrat. |
| RPC | Accès au réseau. |
| Etherscan | Vérification publique. |
| MetaMask / Remix | Préparation et déploiement historique. |

### 24.4 Informations importantes à retenir

| Information | Valeur |
| --- | --- |
| Réseau | Sepolia |
| Chain ID | `11155111` |
| Contrat | `0x339F603E611f7085f12De695f80a568fdC716460` |
| Etherscan | https://sepolia.etherscan.io/address/0x339F603E611f7085f12De695f80a568fdC716460 |
| Propriétaire | `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF` |
| Bloc de déploiement | `12220347` |
| Solde initial | 36 kWh par foyer |
| Quota | 72 kWh par foyer |
| Tarif du contrat | 18 centimes / kWh |
| Minimum de transfert | 0,1 kWh |
| Fenêtre par défaut | 0,25 h, soit 15 minutes |
| Gas | Estimation automatique + marge de 20 % |

### 24.5 Checklist finale pour reproduire la démo

- [ ] Le fichier `README.md` d'origine est conservé.
- [ ] Le projet est ouvert dans le bon dossier.
- [ ] `npm install` a réussi.
- [ ] `.env` contient les valeurs locales, jamais une clé partagée.
- [ ] `.env` reste ignoré par Git.
- [ ] Le serveur est démarré avec `npm run dev` ou `npm run start`.
- [ ] La carte Network indique `Ethereum connected · sepolia · 0x339F…6460`.
- [ ] `/api/state` répond avec `lastError: null`.
- [ ] Aucun redéploiement n'a été fait.
- [ ] *Run simulation* a créé un scénario.
- [ ] Les propositions ont été examinées avant exécution.
- [ ] Chaque transfert confirmé possède un hash et un event vérifié.
- [ ] Les lignes `SIM` restent clairement séparées des lignes `Confirmed`.
- [ ] En cas d'échec, aucun solde n'a été présenté comme modifié.

### 24.6 Conclusion

SolarChain est un prototype académique complet pour expliquer, simplement, comment une simulation locale peut proposer des échanges d'énergie entre voisins, puis comment une blockchain de test peut enregistrer ces échanges avec des règles claires et vérifiables.

Sa force pédagogique est la séparation nette entre :

- ce qui est **simulé** ;
- ce qui est **calculé** ;
- ce qui est **signé** ;
- ce qui est **confirmé on-chain** ;
- ce qui reste une **amélioration future**.

Le projet ne prétend pas distribuer de l'électricité réelle. Il démontre rigoureusement un mécanisme de confiance, de validation et de traçabilité appliqué à un micro-réseau solaire virtuel.
