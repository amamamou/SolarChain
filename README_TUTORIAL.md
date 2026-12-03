# SolarChain — Tutoriel complet et guide technique

> Document francophone destiné à la présentation du projet. Pour l'installation rapide, voir d'abord `README.md`. Ce tutoriel décrit l'architecture actuelle : **quatre foyers, quatre portefeuilles Ethereum indépendants, l'acheteur signe et paie chaque échange**.

---

## Captures de l'application

Ces captures présentent les quatre vues principales de SolarChain. Les fichiers image doivent rester dans le dossier `images/` à côté de ce document.

### Vue d'ensemble
![Vue d'ensemble SolarChain](images/01-overview.png)

### Foyers
![Foyers SolarChain](images/02-households.png)

### Échanges d'énergie
![Échanges d'énergie SolarChain](images/03-energy-exchanges.png)

### Historique des transactions
![Historique des transactions SolarChain](images/04-transaction-history.png)

---

## Table des matières

1. [Objectif du projet](#1-objectif-du-projet)
2. [Ce qui a changé : de l'opérateur unique aux wallets des foyers](#2-ce-qui-a-changé)
3. [Concepts d'énergie](#3-concepts-dénergie)
4. [Les quatre foyers](#4-les-quatre-foyers)
5. [Architecture réelle](#5-architecture-réelle)
6. [Le smart contract](#6-le-smart-contract)
7. [Rôles des clés et des portefeuilles](#7-rôles-des-clés-et-des-portefeuilles)
8. [Simulation et matching](#8-simulation-et-matching)
9. [Workflow manuel et automatique](#9-workflow-manuel-et-automatique)
10. [Déploiement Remix et enregistrement des wallets](#10-déploiement-remix-et-enregistrement-des-wallets)
11. [Configuration `.env`](#11-configuration-env)
12. [ethers.js dans le backend](#12-ethersjs-dans-le-backend)
13. [Gas, nonces et erreurs](#13-gas-nonces-et-erreurs)
14. [Historique et statuts](#14-historique-et-statuts)
15. [Tests et vérifications locales](#15-tests-et-vérifications-locales)
16. [Procédure de test contrôlée sur Sepolia](#16-procédure-de-test-contrôlée-sur-sepolia)
17. [Sécurité](#17-sécurité)
18. [Démonstration devant un professeur](#18-démonstration-devant-un-professeur)
19. [Dépannage](#19-dépannage)
20. [Glossaire](#20-glossaire)
21. [État final et séparation des preuves](#21-état-final-et-séparation-des-preuves)

---

## 1. Objectif du projet

SolarChain est un tableau de bord universitaire pour un micro-réseau solaire de quatre foyers virtuels. Il permet de :

1. générer des mesures de production et de consommation ;
2. calculer jusqu'à trois échanges possibles entre un foyer vendeur et un foyer acheteur ;
3. exécuter un échange buyer-paid sur Ethereum Sepolia, ou enregistrer une simulation dans un registre local clairement étiqueté.

Un token d'énergie représente **1 kWh**, avec 18 décimales. Le montant en euros sert de base au devis de paiement. En mode connecté buyer-paid, l'acheteur envoie l'ETH au contrat, qui le transfère au vendeur.

Le projet ne fait pas : trading de cryptomonnaie, paiement par carte, gouvernance, intelligence artificielle, IoT ou portefeuille dans le navigateur. Sur Sepolia, le paiement de démonstration est un transfert d'ETH de test, pas un paiement en monnaie réelle.

---

## 2. Ce qui a changé

### Ancien modèle

Un seul compte opérateur détenait la clé privée et signait tous les transferts. Le backend fournissait au contrat le vendeur et l'acheteur. Ce modèle est abandonné.

### Nouveau modèle

Chaque foyer possède son propre portefeuille Ethereum :

| Foyer | Adresse publique |
| --- | --- |
| H-01 Aurora | Remplacement obligatoire — l'ancienne adresse opérateur est exposée |
| H-02 Helios | `0x3ea5B728C9A719b55839C119320A46b587cc7251` |
| H-03 Cedar | `0x6249502e1c540F6c9842BEC5E08cC8c45c3bfaBe` |
| H-04 Meridian | `0x91D4049103da0c1F2d1B7A44C90a4C304E2566aD` |

L'ancienne adresse `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF` ne doit **jamais** être réutilisée comme wallet actif. L'ancien contrat reste lisible pour l'historique, mais il est marqué **Legacy** et ne reçoit aucun nouveau transfert.

Dans le flux buyer-paid, le contrat identifie l'acheteur à partir de `msg.sender` :

```solidity
uint256 buyerId = householdIdByWallet[msg.sender];
```

Le backend sélectionne le portefeuille de l'acheteur pour signer `buyEnergy(sellerId, amount)`. Le vendeur est le foyer destinataire indiqué à l'appel. Le contrat met à jour les crédits d'énergie et transfère l'ETH au vendeur. L'administrateur n'est pas le bénéficiaire du paiement.

---

## 3. Concepts d'énergie

### Production solaire

Puissance instantanée produite par les panneaux, en kW. Elle dépend d'un facteur d'ensoleillement et de l'orientation du toit.

### Consommation

Puissance instantanée consommée par le foyer, en kW. Elle varie selon l'heure, l'occupation et quelques appareils.

### Surplus et déficit

```text
surplus = max(production - consommation, 0)
déficit = max(consommation - production, 0)
```

Un foyer peut être producteur, consommateur ou équilibré selon le scénario. Aucun rôle n'est fixé à l'avance.

### kW et kWh

- **kW** : puissance instantanée.
- **kWh** : énergie sur une fenêtre. Exemple : `2 kW × 0,25 h = 0,5 kWh`.
- Le token d'énergie utilise 18 décimales : `1 kWh = 1 × 10^18` unités.

### Règles du micro-réseau

| Règle | Valeur |
| --- | ---: |
| Solde initial | 36 kWh |
| Quota maximal | 72 kWh |
| Tarif par défaut | 18 centimes/kWh |
| Transfert minimal | 0,10 kWh |
| Nombre de foyers | 4 |

Un transfert est refusé si le vendeur n'a pas assez de tokens, si l'acheteur dépasserait son quota, si le montant est inférieur au minimum, ou si vendeur et acheteur sont le même foyer.

---

## 4. Les quatre foyers

| ID | Nom | Capacité PV | Plage de charge |
| --- | --- | ---: | ---: |
| H-01 | Aurora House | 7,4 kW | 3,0–6,0 kW |
| H-02 | Helios House | 6,6 kW | 3,4–7,0 kW |
| H-03 | Cedar House | 5,8 kW | 2,1–5,4 kW |
| H-04 | Meridian House | 5,4 kW | 3,6–7,0 kW |

Chaque simulation choisit deux vendeurs et deux acheteurs, puis génère des valeurs cohérentes. Les soldes de tokens, eux, ne changent qu'après une exécution confirmée.

---

## 5. Architecture réelle

```text
Navigateur
  │  GET /api/state, /api/transactions
  │  POST /api/simulate, /api/execute, /api/execute-match, /api/execution-mode
  ▼
Serveur Node personnalisé (server.mjs)
  │
  ├── simulation.js ── matching.js ── households.js
  │     scénarios, propositions, comptabilité, historique
  │
  └── blockchain.js ── household-wallets.js
        │
        ├── lecture du contrat et des événements EnergyTransferred
        └── choix du signataire de l'ACHETEUR
              buyEnergy(sellerId, amount)
              acheteur → contrat (ETH), puis contrat → vendeur (ETH interne)
```

Le frontend ne détient aucune clé. Le backend ne renvoie que des adresses publiques, des soldes de gas, des nonces et des statuts.

---

## 6. Le smart contract

Fichier : `contracts/SolarChainEnergy.sol`.

### Constantes

- `UNIT = 1e18`
- `INITIAL_BALANCE = 36 * UNIT`
- `HOUSEHOLD_QUOTA = 72 * UNIT`
- `MIN_TRANSFER = UNIT / 10`
- `MAX_HOUSEHOLDS = 4`

### Structures et mappings

```solidity
mapping(uint256 => Household) private _households;
mapping(uint256 => address) public householdWallets;
mapping(address => uint256) public householdIdByWallet;
```

`householdWallets[id]` donne le wallet officiel du foyer. `householdIdByWallet[adresse]` fait la correspondance inverse. Cette double correspondance est vérifiée au démarrage du backend.

### Enregistrement d'un wallet

```solidity
registerHouseholdWallet(uint256 householdId, address wallet)
```

- réservé à l'administrateur (`onlyOwner`) ;
- refuse une adresse nulle ;
- refuse un wallet déjà utilisé par un autre foyer ;
- remplace proprement l'ancien wallet et supprime l'ancienne correspondance inverse ;
- émet `HouseholdWalletRegistered`.

### Transfert d'énergie

```solidity
buyEnergy(uint256 sellerId, uint256 amount) external payable returns (uint256)
```

L'acheteur est identifié par `msg.sender`. Le vendeur est fourni comme cible de l'échange dans `buyEnergy(sellerId, amount)`. Le contrat :

1. vérifie que l'appelant est un wallet enregistré ;
2. refuse vendeur = acheteur ;
3. refuse un montant inférieur à 0,10 kWh ;
4. vérifie les deux foyers ;
5. vérifie le solde du vendeur ;
6. vérifie que l'acheteur ne dépasse pas son quota ;
7. met à jour les soldes ;
8. incrémente `transferCount` ;
9. calcule le coût en centimes ;
10. émet l'événement.

### Événement conservé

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

La forme de l'événement est identique à l'ancienne version, ce qui permet de réutiliser la lecture d'historique.

### Administration

L'administrateur peut :

- enregistrer ou remplacer les wallets ;
- modifier le tarif avec `setTariff`.

Il ne peut pas appeler `buyEnergy` à la place d'un foyer acheteur. C'est la différence essentielle avec l'ancien contrat.

---

## 7. Rôles des clés et des portefeuilles

### Quatre clés de foyers

Elles servent uniquement à signer les transferts où le foyer est **vendeur**. Elles sont stockées dans `.env` et chargées par `server/household-wallets.js`.

### Clé administrateur

Elle déploie le contrat et enregistre les wallets. Elle doit être différente des quatre clés de foyers. Elle ne signe jamais un transfert d'énergie.

### Ancienne clé opérateur

Elle est compromise et supprimée du fichier `.env` local. Elle ne doit plus être utilisée, ni dans le code, ni dans la documentation, ni dans une démonstration.

### Ce que le backend vérifie

- chaque clé privée dérive bien l'adresse publique configurée ;
- aucune adresse n'est utilisée par deux foyers ;
- chaque adresse est enregistrée sur le contrat ;
- la correspondance inverse pointe vers le bon identifiant ;
- chaque wallet vendeur possède assez de SepoliaETH pour le gas.

Si une seule vérification échoue, le mode connecté est refusé. Il n'existe **aucun repli** vers un opérateur.

---

## 8. Simulation et matching

Une simulation est déclenchée par un clic. Elle :

1. choisit deux vendeurs et deux acheteurs ;
2. génère la production et la consommation ;
3. calcule surplus et déficit ;
4. construit jusqu'à trois propositions.

### Règles de matching

- offre vendeur = `surplusKw × windowHours`, plafonnée par le solde de tokens ;
- besoin acheteur = `déficitKw × windowHours`, plafonné par le quota restant ;
- montant minimum : 0,10 kWh ;
- arrondi vers le bas au centième ;
- plus gros surplus vers plus gros déficit ;
- chaque quantité est consommée une seule fois ;
- maximum trois propositions.

### Ce que la simulation ne fait pas

Elle ne modifie pas les soldes. Elle ne signe rien. Elle ne soumet aucune transaction. Les soldes et l'historique ne changent qu'après une exécution confirmée.

---

## 9. Workflow manuel et automatique

### Mode manuel (par défaut)

```text
Lancer la simulation → Examiner les propositions → Exécuter → Vérifier le reçu
```

Boutons disponibles :

- **Execute exchange** sur une carte ;
- **Execute all remaining exchanges** pour les propositions restantes.

### Mode automatique

```text
Lancer la simulation → le vendeur de chaque proposition éligible signe → vérification → historique
```

Le mode automatique n'est actif que si :

- `EXECUTION_MODE=automatic` ou basculement dans l'interface ;
- le contrat actif est le contrat à wallets de foyers ;
- le backend est en mode `connected`.

En mode simulation, legacy ou erreur, il reste inactif. Il n'y a ni minuterie, ni tâche de fond, ni transaction au chargement de la page.

### Garanties

- une seule passe d'exécution par simulation ;
- contrôle des doublons par scénario/match, hash et identifiant de transfert ;
- aucun nouvel envoi automatique après un hash déjà soumis ;
- un reçu négatif, un événement incorrect ou une inadéquation d'expéditeur donne **Failed** ;
- une transaction sans reçu donne **Pending**, jamais **Confirmed** ;
- les lignes Pending et Failed ne comptent pas dans les totaux réglés.

---

## 10. Déploiement Remix et enregistrement des wallets

### Préparation

1. Ouvrir `contracts/SolarChainEnergy.sol` dans Remix.
2. Compiler avec Solidity `0.8.26`.
3. Choisir l'environnement **Injected Provider — MetaMask** sur Sepolia.
4. Utiliser un compte administrateur dédié.

### Déploiement

1. Déployer `SolarChainEnergy`.
2. Noter l'adresse du contrat et le numéro de bloc.
3. Le compte déployeur devient `owner`.

### Enregistrement

Depuis le même compte administrateur, appeler quatre fois :

```text
registerHouseholdWallet(1, <nouvelle adresse Aurora>)
registerHouseholdWallet(2, 0x3ea5B728C9A719b55839C119320A46b587cc7251)
registerHouseholdWallet(3, 0x6249502e1c540F6c9842BEC5E08cC8c45c3bfaBe)
registerHouseholdWallet(4, 0x91D4049103da0c1F2d1B7A44C90a4C304E2566aD)
```

L'adresse Aurora doit être un **nouveau** wallet généré localement. Ne jamais enregistrer `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF`.

### Financement

Envoyer un petit montant de SepoliaETH à chaque wallet vendeur. Le gas est payé par l'acheteur, pas par l'administrateur. Un wallet sans ETH ne peut pas signer.

### Vérification

Redémarrer le serveur. Le mode connecté n'apparaît que si le contrat, les quatre foyers, les quatre wallets et les correspondances inverses sont valides.

---

## 11. Configuration `.env`

Exemple minimal pour le nouveau contrat :

```dotenv
PORT=3000
SCENARIO_WINDOW_HOURS=0.25
TARIFF_EUR_PER_KWH=0.18
EXECUTION_MODE=manual

RPC_URL=https://votre-rpc-sepolia
CONTRACT_ADDRESS=0xVotreNouveauContrat
EXPECTED_CHAIN_ID=11155111
EXPLORER_URL=https://sepolia.etherscan.io
CHAIN_FROM_BLOCK=<bloc de déploiement>

LEGACY_CONTRACT_ADDRESS=0x339F603E611f7085f12De695f80a568fdC716460
LEGACY_CHAIN_FROM_BLOCK=12220347

HOUSEHOLD_1_PRIVATE_KEY=
HOUSEHOLD_1_ADDRESS=
HOUSEHOLD_2_PRIVATE_KEY=
HOUSEHOLD_2_ADDRESS=0x3ea5B728C9A719b55839C119320A46b587cc7251
HOUSEHOLD_3_PRIVATE_KEY=
HOUSEHOLD_3_ADDRESS=0x6249502e1c540F6c9842BEC5E08cC8c45c3bfaBe
HOUSEHOLD_4_PRIVATE_KEY=
HOUSEHOLD_4_ADDRESS=0x91D4049103da0c1F2d1B7A44C90a4C304E2566aD
```

Règles :

- `.env` est ignoré par Git ;
- ne jamais mettre une clé privée dans `.env.example`, le README, une capture ou un message ;
- les valeurs `process.env` existantes ont priorité sur le fichier ;
- redémarrer le serveur après modification ;
- l'ancien `OPERATOR_PRIVATE_KEY` n'est plus lu par le code.

### Mode legacy

Pour lire l'ancien contrat sans exécuter de transfert :

```dotenv
CONTRACT_ADDRESS=0x339F603E611f7085f12De695f80a568fdC716460
CHAIN_FROM_BLOCK=12220347
```

L'interface affiche alors **Legacy contract · read-only**, l'historique ancien est étiqueté `LEGACY-…`, et aucune transaction ne peut être envoyée.

---

## 12. ethers.js dans le backend

### Provider

Un seul `JsonRpcProvider` connecte le backend à Sepolia. Le chain ID est vérifié contre `EXPECTED_CHAIN_ID`.

### Quatre signataires

`server/household-wallets.js` crée un `Wallet` par foyer et le connecte au provider. Chaque wallet a :

- son adresse ;
- son signataire ;
- son nonce pending indépendant ;
- son solde de gas ;
- son statut.

Le signataire acheteur est choisi dynamiquement :

```js
const entry = walletManager.getEntry(match.buyerChainId);
const buyerContract = contract.connect(entry.signer);
await buyerContract.buyEnergy(match.sellerChainId, amount, {
  gasLimit,
  nonce,
});
```

Aucun signataire global n'est utilisé.

### Lecture

Le backend lit :

- `owner`, `householdCount`, `tariffCentsPerKWh`, `transferCount` ;
- `householdWallets(id)` et `householdIdByWallet(adresse)` ;
- `getHousehold(id)` pour nom, solde et quota ;
- les événements `EnergyTransferred`.

### Vérification après exécution

Avant d'écrire une ligne confirmée, le backend vérifie :

- `receipt.status === 1` ;
- `receipt.from` = wallet acheteur ;
- `receipt.to` = adresse du contrat ;
- valeur = montant ETH attendu ;
- événement présent ;
- vendeur, acheteur et montant identiques à la proposition.

Une seule de ces conditions suffit à refuser la confirmation.

---

## 13. Gas, nonces et erreurs

### Gas

Le backend estime le gas avec le vrai signataire vendeur, ajoute 20 % de marge, lit le prix du réseau et vérifie le solde SepoliaETH du vendeur avant l'envoi. Si le solde est insuffisant, aucune transaction n'est soumise et le message indique le wallet à financer.

### Nonces

Chaque foyer possède son propre nonce pending. Un transfert de H-02 ne consomme jamais le nonce de H-03. En cas d'erreur de nonce avant soumission, le nonce du vendeur est rafraîchi une fois et l'exécution peut être retentée. Après l'obtention d'un hash, aucun retry automatique n'est autorisé.

### Délai de reçu

Le backend attend le reçu avec un délai de 3 minutes. Sans reçu, la transaction est enregistrée **Pending** avec son hash. Si le reçu arrive ensuite, il reste possible de le vérifier manuellement, mais l'application ne le déclare pas confirmé toute seule.

### Messages

Les erreurs brutes du RPC restent dans les logs du serveur. L'interface affiche une explication courte et l'action à effectuer. Un échec après soumission ne crée jamais une seconde transaction.

---

### Lire une transaction buyer-paid sur Etherscan

Une transaction `buyEnergy()` présente trois informations distinctes :

- `From` dans la transaction principale : wallet de l'acheteur, qui signe et envoie l'appel.
- `To` dans la transaction principale : adresse du smart contract SolarChain.
- Transfert ETH interne : le smart contract envoie le paiement au wallet du vendeur.

Il est donc normal que le champ `To` principal affiche le contrat et non le vendeur. L'interface doit montrer le destinataire du paiement interne séparément.

---

## 14. Historique et statuts

| Type | Identifiant | Source | Confiance |
| --- | --- | --- | --- |
| On-chain actuel | `TX-000001` | Événements du nouveau contrat | Confirmé |
| On-chain ancien | `LEGACY-000001` | Ancien contrat owner-only | Confirmé sur l'ancien contrat, étiqueté Legacy |
| Simulé | `SIM-000001` | Registre local | Hors chaîne, non immuable |
| Échec soumis | `FAILED-000001` | Hash réel mais transaction échouée | Non réglé |
| En attente | `PENDING-000001` | Hash réel sans reçu | Non réglé |

Le tableau affiche :

- le vendeur et son wallet ;
- l'acheteur et son wallet ;
- l'expéditeur réel (`From`) ;
- le destinataire contrat (`To`) ;
- la valeur (0 ETH) ;
- le bloc et le hash ;
- le lien Etherscan ;
- le statut ;
- pour les lignes Legacy, la mention **Legacy operator-signed**.

Les lignes Pending et Failed ne sont jamais comptées comme confirmées. Les totaux réglés n'additionnent que les lignes Confirmed et Simulated.

Le registre `simulated-ledger.json` est généré localement et ignoré par Git. Les historiques on-chain sont reconstruits à partir des événements à chaque démarrage.

---

## 15. Tests et vérifications locales

Commandes :

```bash
npm test
npm run build
node --check server.mjs
node --check server/blockchain.js
node --check server/household-wallets.js
node --check server/simulation.js
npx --yes solc@0.8.26 --abi --bin -o .contract-build contracts/SolarChainEnergy.sol
```

### Couverture des tests

- ABI : `buyEnergy(uint256 sellerId, uint256 amount)`, acheteur identifié par `msg.sender` ;
- événement `EnergyTransferred` inchangé ;
- constantes 36 kWh, 72 kWh, 0,10 kWh, 18 centimes ;
- quatre signataires indépendants et sélection dynamique du vendeur ;
- rejet des clés manquantes, dupliquées ou incohérentes ;
- validation des enregistrements on-chain ;
- nonces séparés ;
- contrôle du solde de gas ;
- matching, quota, minimum, tarif ;
- mode automatique uniquement sur contrat connecté ;
- historique actuel vs legacy ;
- exclusion des lignes Pending/Failed des totaux ;
- rejet des doublons.

Les tests utilisent des wallets aléatoires éphémères et un faux provider. Ils ne contactent pas Sepolia et ne soumettent aucune transaction.

---

## 16. Procédure de test contrôlée sur Sepolia

> Cette procédure n'a pas encore été exécutée pour le nouveau contrat. Elle doit l'être uniquement après autorisation explicite.

### Préconditions

- nouveau contrat déployé ;
- quatre wallets enregistrés ;
- quatre clés configurées localement ;
- quatre wallets vendeurs financés en SepoliaETH ;
- `CONTRACT_ADDRESS` et `CHAIN_FROM_BLOCK` mis à jour ;
- `LEGACY_CONTRACT_ADDRESS` conservé ;
- serveur redémarré en mode `connected`.

### Vérifications sans transaction

1. Ouvrir `/api/state` et vérifier `mode=connected`, `chainId=11155111`.
2. Vérifier que chaque foyer affiche son wallet, son statut d'enregistrement et son solde de gas.
3. Vérifier que les quatre adresses correspondent à `householdWallets(1..4)`.
4. Vérifier que l'historique legacy est toujours présent et étiqueté `LEGACY-…`.

### Premier transfert réel

1. Laisser le mode manuel.
2. Lancer une simulation.
3. Choisir une proposition dont le vendeur est un wallet financé.
4. Cliquer sur **Execute exchange**.
5. Sur Etherscan, vérifier :
   - `From` = wallet de l'acheteur ;
   - `To` = adresse du contrat ;
   - `Value` = montant ETH attendu ;
   - transfert interne ETH du contrat vers le wallet vendeur ;
   - événement `EnergyTransferred` avec les bons identifiants ;
   - statut `Success`.
6. Revenir au tableau de bord et vérifier :
   - ligne `TX-000001` Confirmée ;
   - vendeur et acheteur corrects ;
   - expéditeur réel = wallet acheteur ;
   - soldes mis à jour ;
   - aucune ligne Legacy mélangée.

### Test automatique

Après le premier succès manuel, basculer en automatique, lancer une simulation et vérifier que chaque proposition éligible est signée par son propre vendeur. Ne jamais activer ce mode sans surveillance pendant une démonstration sensible.

---

## 17. Sécurité

- Ne jamais réutiliser la clé opérateur exposée.
- Ne jamais coller une clé privée dans un chat, un ticket, un README, une capture ou un log.
- Garder `.env` hors Git.
- Utiliser uniquement des wallets de testnet.
- Séparer la clé administrateur des quatre clés de foyers.
- Financer les wallets vendeurs avec le minimum nécessaire.
- Vérifier sur Etherscan l'expéditeur réel, le destinataire et la valeur.
- En cas de doute sur une clé, remplacer le wallet on-chain et générer une nouvelle clé.
- L'ancien contrat reste contrôlé par l'adresse exposée : ne pas l'utiliser pour de nouveaux travaux.

---

## 18. Démonstration devant un professeur

### Ce qu'il faut montrer

1. Les quatre foyers et leurs wallets distincts.
2. Une simulation avec deux vendeurs et deux acheteurs.
3. Une proposition avec le wallet vendeur affiché.
4. Une exécution manuelle signée par ce vendeur.
5. Etherscan : `From` acheteur, `To` contrat, `Value` = paiement ETH ; le transfert interne du contrat doit payer le vendeur.
6. L'historique : `TX-…`, statut Confirmé, expéditeur réel.
7. L'historique legacy séparé : `LEGACY-…`, mention operator-signed.

### Ce qu'il faut expliquer

- Le contrat ne reçoit pas de `sellerId` du backend.
- Le vendeur est déduit de `msg.sender`.
- L'acheteur ne signe pas.
- L'administrateur ne peut pas déplacer les tokens.
- Aucun mode ne retombe sur l'ancienne clé opérateur.
- Les lignes Pending/Failed ne sont pas des preuves de transfert.

### Ce qu'il ne faut pas faire

- Afficher `.env`.
- Montrer une clé privée.
- Affirmer qu'un contrat est déployé s'il ne l'est pas.
- Appeler une transaction « confirmée » sans reçu et sans événement.
- Utiliser l'ancien contrat pour un nouveau transfert.

---

## 19. Dépannage

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| `legacy contract read-only` | `CONTRACT_ADDRESS` pointe vers l'ancien contrat | Déployer le nouveau contrat et mettre à jour l'adresse. |
| `Household wallet configuration is invalid` | Clé manquante, dupliquée ou adresse incohérente | Corriger les quatre paires clé/adresse. Aucun repli opérateur. |
| `On-chain household wallet validation failed` | Enregistrement on-chain différent de `.env` | Enregistrer les wallets depuis Remix avec le compte admin. |
| `does not have enough SepoliaETH for gas` | Wallet vendeur non financé | Financer ce wallet précis. |
| `Sender mismatch` | L'expéditeur réel diffère du wallet vendeur enregistré | Enquêter ; ne pas considérer la ligne comme autorisée. |
| Le mode automatique ne fait rien | Chaîne legacy, simulation ou erreur | Connecter le contrat à wallets de foyers. |
| `EADDRINUSE` | Un autre serveur occupe le port 3000 | Arrêter l'ancien processus. |
| 404 après changement dev/prod | Caches Next.js mélangés | Utiliser `npm run dev` ou `npm run build && npm run start`. |

---

## 20. Glossaire

| Terme | Définition |
| --- | --- |
| **ABI** | Description JSON des fonctions et événements d'un contrat. |
| **Admin / owner** | Compte qui déploie le contrat, enregistre les wallets et fixe le tarif. |
| **Contrat** | Programme déployé sur Ethereum qui applique les règles. |
| **EOA** | Compte Ethereum contrôlé par une clé privée. |
| **Événement** | Trace immuable émise par le contrat et lue par le backend. |
| **Gas** | Frais payés en ETH pour exécuter une transaction. |
| **Legacy** | Ancien déploiement owner-only, conservé en lecture seule. |
| **Nonce** | Compteur de transactions d'un compte. |
| **Pending** | Hash soumis, reçu pas encore disponible. |
| **Receipt** | Preuve d'exécution d'une transaction. |
| **Sepolia** | Réseau de test Ethereum, chain ID 11155111. |
| **Signataire** | Objet ethers qui signe avec une clé privée. |
| **Token d'énergie** | Unité comptable interne, 1 token = 1 kWh. |
| **Wallet** | Adresse Ethereum et sa clé associée. |

---

## 21. État final et séparation des preuves

### Implémenté et testé localement

- nouveau contrat Solidity compilé avec solc 0.8.26 ;
- ABI régénéré et validé ;
- quatre signataires indépendants ;
- sélection dynamique du vendeur ;
- validation des enregistrements on-chain ;
- modes manuel et automatique ;
- vérification reçu/événement/expéditeur/destinataire/valeur ;
- historique actuel, legacy, simulé, pending et failed ;
- tests `node:test` et build de production.

### Vérifié en lecture seule sur Sepolia

- ancien contrat `0x339F603E611f7085f12De695f80a568fdC716460` ;
- quatre transferts historiques `LEGACY-000001` à `LEGACY-000004` ;
- expéditeur historique = ancienne adresse opérateur ;
- destinataire = ancien contrat ;
- valeur = montant ETH attendu ;
- mode legacy read-only, aucune transaction nouvelle.

### Non réalisé à ce stade

- déploiement du nouveau contrat ;
- enregistrement on-chain des quatre wallets ;
- financement des wallets vendeurs ;
- transfert réel avec signature d'un foyer vendeur ;
- vérification Etherscan du nouveau contrat.

Aucune de ces étapes ne doit être présentée comme terminée avant sa réalisation et sa vérification effective.


## Annexe — état Sepolia vérifié

Le déploiement actuellement utilisé pour les essais buyer-paid est :

- Réseau : Ethereum Sepolia (`chainId = 11155111`)
- Contrat : `0xF581117B94704848944310b40791D20775E3f041`
- Bloc de déploiement configuré : `12259938`
- Fonction d'achat : `buyEnergy()`

Un échange buyer-paid a été confirmé sur Sepolia. Pour chaque nouvelle transaction, il faut vérifier indépendamment le reçu, l'appel au contrat, les événements d'énergie et le transfert ETH interne vers le vendeur. Une transaction réussie ne suffit pas, à elle seule, à prouver que l'affichage de l'historique est exact.
