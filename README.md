# SolarChain

SolarChain is a university-project dashboard for a four-household peer-to-peer solar microgrid. It creates **on-demand** smart-meter scenarios, matches solar surplus with household demand, and settles eligible exchanges through a buyer-paid smart-contract flow on Ethereum Sepolia. The **buyer's household wallet signs `buyEnergy()` and sends the quoted ETH payment**; the contract forwards the payment to the seller and updates the energy-token balances.

The application has four views — **Overview**, **Households**, **Energy Exchanges** and **Transaction History** — and three core behaviours:

1. **Smart-meter simulation** for four virtual households.
2. **Validated buyer-paid P2P exchange**: the buyer signs and pays, while the contract transfers energy credits and forwards ETH to the seller.
3. **Transaction history** with buyer, seller, outer transaction sender and contract recipient, internal seller payment, kWh, billing amount, timestamp, hash and status.

There is no browser wallet, card payment gateway, cryptocurrency trading, governance, AI or IoT integration. Energy credits are accounted for by the smart contract (1 credit = 1 kWh, represented with 18 decimals). In connected buyer-paid mode, ETH is transferred by the contract to the seller; the EUR amount is the billing quote used to calculate that ETH payment.

---

## Contents

- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Execution modes](#execution-modes)
- [Workflow](#workflow)
- [Smart contract](#smart-contract)
- [Deploying the household-wallet contract](#deploying-the-household-wallet-contract)
- [Wallet and gas handling](#wallet-and-gas-handling)
- [History and persistence](#history-and-persistence)
- [HTTP API](#http-api)
- [Tests and verification](#tests-and-verification)
- [Project structure](#project-structure)
- [Current deployment status](#current-deployment-status)
- [Security notes](#security-notes)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)

---

## Dashboard screenshots

The screenshots below show the four main SolarChain views. They are stored in the `images/` folder, so keep that folder beside this README when copying the documentation into the project.

### Overview
![SolarChain overview](images/01-overview.png)

### Households
![SolarChain households](images/02-households.png)

### Energy Exchanges
![SolarChain energy exchanges](images/03-energy-exchanges.png)

### Transaction History
![SolarChain transaction history](images/04-transaction-history.png)

---

## Architecture

```text
Browser (Next.js dashboard)
        │  GET /api/state, GET /api/transactions
        │  POST /api/simulate, /api/execute, /api/execute-match, /api/execution-mode
        ▼
Node.js custom server (server.mjs)
        │
        ├── simulation.js ── matching.js ── households.js
        │       scenarios, proposals, history, accounting
        │
        └── blockchain.js ── household-wallets.js
                │
                ├── reads contract state and EnergyTransferred events
                └── selects the SELLER's own signer and submits
                        buyEnergy(sellerId, amount)
                        from seller wallet → contract, value 0 ETH
```

The backend supplies the seller household ID and energy amount to `buyEnergy()`. The contract derives the buyer from `msg.sender`, validates the buyer and seller, updates energy-credit balances, and forwards the ETH payment to the seller. The administrator manages contract configuration but is not the recipient of household payments.

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 15 (JavaScript, App Router), React 19 |
| Backend | Custom Node.js HTTP server serving Next.js and the API |
| Smart contract | Solidity `^0.8.20`, compiled with `0.8.26` |
| Chain library | ethers v6 (`6.17.0`) |
| Chain | Sepolia, chain ID `11155111` |
| Styling | Plain CSS with CSS variables |

---

## Quick start

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. `npm run dev` runs `node server.mjs`, not `next dev` directly. Development and production use separate caches (`.next-dev` and `.next`) to avoid stale route manifests.

Production:

```bash
npm run build
npm run start
```

Startup output reports the active mode, for example:

```text
  SolarChain · P2P solar energy microgrid
  Local:    http://localhost:3000
  Mode:     legacy contract read-only · 0x339F...6460 (deploy the household-wallet contract)
  Workflow: manual · Run simulation → Execute exchanges
```

If no chain is configured, the app runs in the clearly labelled local simulation mode. There are no timer-driven transactions or settlements.

---

## Configuration

Copy `.env.example` to `.env` and fill only what you need. `.env` is Git-ignored. Existing `process.env` values take precedence over file values.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port. |
| `SCENARIO_WINDOW_HOURS` | `0.25` | Energy window represented by one simulation (`0.25` = 15 minutes). |
| `TARIFF_EUR_PER_KWH` | `0.18` | Simulation billing tariff. Connected mode uses the contract tariff. |
| `EXECUTION_MODE` | `manual` | Initial UI mode: `manual` or `automatic`. |
| `RPC_URL` | empty | Sepolia JSON-RPC endpoint (for example a Tenderly gateway). |
| `CONTRACT_ADDRESS` | empty | Active `SolarChainEnergy` deployment. |
| `EXPECTED_CHAIN_ID` | `11155111` | Safety check; startup fails if the RPC reports another chain. |
| `EXPLORER_URL` | empty | Explorer base URL, e.g. `https://sepolia.etherscan.io`. |
| `CHAIN_FROM_BLOCK` | `0` | First block scanned for active-contract events. |
| `LEGACY_CONTRACT_ADDRESS` | empty | Old owner-only deployment, read-only for history. |
| `LEGACY_CHAIN_FROM_BLOCK` | `0` | Deployment block of the legacy contract. |
| `HOUSEHOLD_1_PRIVATE_KEY` … `HOUSEHOLD_4_PRIVATE_KEY` | empty | Household signing keys used by the configured buyer-paid execution flow. Never commit them. |
| `HOUSEHOLD_1_ADDRESS` … `HOUSEHOLD_4_ADDRESS` | defaults for H-02–H-04; H-01 requires a replacement | Public addresses used to cross-check each key. |

The old `OPERATOR_PRIVATE_KEY` is intentionally **not supported**. There is no operator fallback: if a household key is missing, invalid, duplicated or does not match the on-chain registration, the app refuses connected mode.

---

## Execution modes

The UI exposes two modes; the server enforces them.

| Mode | Behaviour |
| --- | --- |
| **Manual** (default) | Run simulation, review proposals, then click **Execute exchange** or **Execute all remaining exchanges**. |
| **Automatic** | After a successful simulation, every eligible proposal is submitted automatically with its buyer's wallet. Receipts and events are verified before a row becomes Confirmed. |

Automatic execution is allowed **only** when the active contract is the household-wallet contract and `blockchain.mode === 'connected'`. In simulation, legacy or error mode it stays inactive. Switching mode does not send a transaction, and there is no polling or timer that submits transactions. One simulation request can trigger at most one automatic execution pass. Duplicate execution by scenario/match key, transaction hash or transfer ID is rejected.

```
Run simulation → [automatic: buyer signs] → receipt + event verification → balances/history refresh
Run simulation → review → [manual: buyer signs] → receipt + event verification → balances/history refresh
```

Failed or pending submissions are shown as **Failed** or **Pending**, never as Confirmed, and are excluded from settled kWh/cost totals.

---

## Workflow

1. **Run simulation** creates one scenario (`SCN-000001`, …) with readings and up to three proposals. Nothing is transferred.
2. **Review proposals.** Each card shows seller, buyer, kWh, estimated cost, seller signing wallet and status.
3. **Execute** manually or let automatic mode execute eligible proposals.
4. **Confirm.** A row becomes Confirmed only after:
   - the receipt status is `1`;
   - the actual sender equals the registered buyer household wallet;
   - the outer transaction recipient is the configured SolarChain contract;
   - the transaction ETH value matches the quoted payment;
   - the contract's internal ETH transfer pays the registered seller wallet;
   - the relevant energy-transfer event and token movements match the buyer, seller and amount.
5. **Refresh.** On-chain balances, wallet gas status and history are re-read from the chain.

A transaction hash that has been submitted is never retried automatically, which prevents duplicate transfers. If the receipt is missing after the timeout, the row is Pending with the real hash. If the receipt exists but validation fails, the row is Failed.

---

## Smart contract

`contracts/SolarChainEnergy.sol` preserves the original accounting rules while changing authorization:

- four households registered in the constructor;
- initial balance `36 * 1e18`, quota `72 * 1e18`, tariff `18` cents/kWh, minimum `0.1 kWh`;
- `registerHouseholdWallet(uint256 householdId, address wallet)` — admin only, one wallet per household, reverse lookup enforced;
- `buyEnergy(uint256 sellerId, uint256 amount)` — buyer is derived from `msg.sender`; seller is supplied as the target household; buyer signs and pays;
- seller must have enough tokens; buyer must stay within quota;
- increments `transferCount` and emits the unchanged event:

```solidity
EnergyTransferred(
  uint256 indexed transferId,
  uint256 indexed sellerId,
  uint256 indexed buyerId,
  uint256 amount,
  uint256 costCents,
  uint256 timestamp
)
```

The owner is an administrator only: it can register/replace household wallets and update the tariff. It cannot initiate a household purchase on behalf of a buyer.

Recompile with:

```bash
npx --yes solc@0.8.26 --abi --bin -o .contract-build contracts/SolarChainEnergy.sol
```

The checked-in `contracts/SolarChainEnergy.abi.json` is the pretty-printed solc output. `npm test` checks the ABI shape, including the `buyEnergy` function and the energy-transfer event.

---

## Deploying the household-wallet contract

The new contract has **not** been deployed by this repository. Deployment is manual in Remix.

1. Open `contracts/SolarChainEnergy.sol` in Remix.
2. Compile with Solidity `0.8.26` (optimization optional).
3. Deploy from a dedicated admin account on Sepolia. This account becomes `owner`.
4. From the same admin account, register the four household wallets:

   ```text
   registerHouseholdWallet(1, <Aurora replacement address>)
   registerHouseholdWallet(2, 0x6E25Ef91Ed5122E6b54FDE38712Cc11Ab37f0152)
   registerHouseholdWallet(3, 0xD2F43390ED22D2552CEc5F1E28B3C222d3f78355)
   registerHouseholdWallet(4, 0xE9995dAf1da4D482159fB3e36118F517EAE95436)
   ```

   The Aurora address must be a **new** wallet. The old operator/Aurora address `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF` must not be registered or reused.
5. Fund each household seller wallet with a small amount of SepoliaETH. Gas is paid by the buyer, not by the admin.
6. Configure `.env`:

   ```dotenv
   RPC_URL=https://your-sepolia-rpc.example
   CONTRACT_ADDRESS=0xYourNewContract
   EXPECTED_CHAIN_ID=11155111
   EXPLORER_URL=https://sepolia.etherscan.io
   CHAIN_FROM_BLOCK=<new deployment block>

   LEGACY_CONTRACT_ADDRESS=0x339F603E611f7085f12De695f80a568fdC716460
   LEGACY_CHAIN_FROM_BLOCK=12220347
   ```

7. Add all four household keys and public addresses to `.env`. Never paste them into chat, Git, screenshots or logs.
8. Restart the server. Connected mode is reported only after startup verifies:
   - chain ID `11155111`;
   - contract bytecode;
   - four households;
   - all four configured keys derive their configured addresses;
   - each address is registered in `householdWallets` and maps back through `householdIdByWallet`;
   - no two households share a wallet.
9. Run a **small manual transfer** only after explicit authorization to use Sepolia. Verify the sender on Etherscan is the buyer's wallet, `To` is the contract, `Value` is 0 ETH, and the event matches the proposal.

Until the new contract is deployed, keep `CONTRACT_ADDRESS` pointed at the legacy address. The app then runs in **legacy read-only** mode: history and balances are visible, no new transfer can be submitted.

---

## Wallet and gas handling

`server/household-wallets.js` owns four independent `ethers.Wallet` instances, all connected to the same Sepolia provider.

- Private keys are read only from the server environment.
- Addresses are derived from the keys and compared with the configured address.
- Duplicate wallets are rejected.
- On-chain registration is authoritative; a mismatch stops startup.
- Pending nonces are tracked per wallet, so one household never consumes another's nonce.
- Gas price and balance are checked per seller wallet before submission.
- The API and UI expose only public addresses, gas balances, nonce and status; never keys.

`server/blockchain.js` estimates gas with the real buyer signer, applies a 20% margin, submits `buyEnergy(sellerId, amount)` with value 0, waits for a receipt, and verifies the sender, recipient, value and event. It does not use an operator signer anywhere.

---

### Understanding the Etherscan transaction fields

For a buyer-paid contract call, Etherscan's top-level fields are expected to show:

- **From:** the buyer household wallet that signed `buyEnergy()`.
- **To:** the SolarChain smart-contract address called by the buyer.
- **Internal ETH transfer:** the contract sends the payment to the seller household wallet.

Therefore, the seller is not expected to appear in the outer transaction's `To` field. The dashboard must validate and display the outer transaction and the internal seller payment as separate facts.

---

## History and persistence

| Record | ID format | Source | Trust level |
| --- | --- | --- | --- |
| Current on-chain | `TX-000001` | New contract `EnergyTransferred` events | Confirmed, immutable |
| Legacy on-chain | `LEGACY-000001` | Old owner-only deployment events | Confirmed on the old contract, labelled Legacy |
| Simulated | `SIM-000001` | Local ledger in simulation/fallback mode | Off-chain, not immutable |
| Submitted failure | `FAILED-000001` | Real hash but rejected/unconfirmed transaction | Not settled |
| Submitted pending | `PENDING-000001` | Real hash, no receipt yet | Not settled |

The history table shows seller/buyer household names and wallets, outer transaction `From` (buyer), outer `To` (contract), internal ETH payment recipient (seller), ETH value, block, hash, explorer link and status. Legacy rows are visually separated and explicitly say **Legacy operator-signed**. Pending/failed rows are never counted as confirmed and never contribute to settled totals.

`simulated-ledger.json` is generated, Git-ignored and holds only simulated rows. Current and legacy on-chain history is reconstructed from events at startup. Scenario proposals and execution state are in memory and reset on restart.

---

## HTTP API

| Method | Endpoint | Action |
| --- | --- | --- |
| `GET` | `/api/state` | Dashboard state |
| `GET` | `/api/transactions` | Full history |
| `POST` | `/api/simulate` | Generate one scenario; may auto-execute eligible proposals |
| `POST` | `/api/execution-mode` | Body `{"mode":"manual"}` or `{"mode":"automatic"}` |
| `POST` | `/api/execute-match` | Body `{"matchId":"M-1"}` |
| `POST` | `/api/execute` | Execute all remaining proposals |

`GET` endpoints are read-only. `POST /api/simulate` changes scenario data and can submit only when automatic mode is enabled and the household-wallet contract is connected. The two execute endpoints require an explicit user click. All responses are JSON with `no-store`.

`GET /api/state` includes simulation/execution mode, proposal counts, wallet statuses, gas balances, households, chart, matches, recent transactions and the blockchain status. `blockchain.mode` is one of `simulation`, `connected`, `legacy` or `error`.

---

## Tests and verification

Local checks that do not send transactions:

```bash
npm test
node --check server.mjs
node --check server/blockchain.js
node --check server/household-wallets.js
node --check server/simulation.js
npx --yes solc@0.8.26 --abi --bin -o .contract-build contracts/SolarChainEnergy.sol
npm run build
```

`npm test` uses `node:test` and covers:

- ABI: buyer-authorized `buyEnergy`, wallet registration, event shape, accounting constants;
- four independent signers, dynamic seller selection, duplicate/mismatched/missing keys, on-chain registration validation, per-wallet nonces, gas readiness;
- matching caps, quota, minimum, tariff floor and duplicate-prevention accounting;
- manual vs automatic eligibility, current vs legacy history, actual sender/recipient/value, and exclusion of pending/failed rows from totals.

The tests use random ephemeral wallets and a fake provider. They never contact Sepolia or submit a transaction.

---

## Project structure

```text
server.mjs                    Custom Node server + Next.js handler
server/config.js              .env loading and typed configuration
server/api.js                 API routes
server/simulation.js          Scenarios, execution, accounting and history assembly
server/matching.js            Greedy surplus/deficit allocator
server/households.js          Public household definitions and wallet metadata
server/household-wallets.js   Four signers, validation, nonces and gas checks
server/blockchain.js          Contract adapter, seller signing, receipt/event verification
contracts/SolarChainEnergy.sol
contracts/SolarChainEnergy.abi.json
tests/                        node:test suite (no network)
app/(dashboard)/              Overview, Households, Exchanges, History
components/                   Cards, banners, workspace, status pills, chart
lib/                          Formatting and polling helpers
.env.example                  Configuration template
```

---

## Current deployment status

The active Sepolia deployment used in the latest verified exchange is:

| Item | Status |
| --- | --- |
| Network | Ethereum Sepolia (`11155111`) |
| Active contract | `0xF581117B94704848944310b40791D20775E3f041` |
| Deployment block | `12259938` |
| Buyer-paid function | `buyEnergy()` |
| Verified exchange | One successful buyer-paid exchange has been observed on Sepolia |
| Verified transaction block | `12260546` |

The confirmed transaction demonstrates the buyer → contract → seller payment path. Do not infer that every dashboard validation or every future exchange is verified solely from this one transaction. Confirm each exchange independently from its receipt, logs and transfers.

---

## Security notes

- Never reuse the exposed operator key `0x6B3a…f0aF`. It has been removed from the local `.env` and must never become a household signer.
- Never commit `.env` or paste private keys into chats, issues, logs, screenshots or source files. Use testnet-only wallets.
- Keep the admin key separate from the four household keys. The admin registers wallets and sets the tariff but cannot sign energy transfers.
- The UI/API expose public addresses and balances only.
- If a key is suspected exposed, replace that household wallet on-chain and generate a new key. Do not reuse the old address.
- The legacy contract remains owned by the exposed address and is intentionally read-only in this app. Do not use it for new work.

---

## Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| `legacy contract read-only` | `CONTRACT_ADDRESS` is the old deployment | Deploy the new contract, register wallets, update `CONTRACT_ADDRESS` and `CHAIN_FROM_BLOCK`. |
| `Household wallet configuration is invalid` | Missing/duplicate/mismatched key | Check all four `HOUSEHOLD_n_PRIVATE_KEY` / `HOUSEHOLD_n_ADDRESS` pairs. No operator fallback exists. |
| `On-chain household wallet validation failed` | Contract registration differs from `.env` | Call `registerHouseholdWallet` from the admin, or correct the key/address. |
| `does not have enough SepoliaETH for gas` | Seller wallet unfunded | Fund that buyer's wallet; gas is paid by the seller. |
| `Sender mismatch` in history | Transaction `From` differs from the registered seller wallet | Investigate; do not treat the row as a buyer-authorized transfer. |
| Automatic mode does nothing | Chain is legacy/simulation/error | Connect the household-wallet contract first. |
| `EADDRINUSE` | Another server owns port 3000 | Stop it first. |
| 404s after switching dev/prod | Mixed Next.js caches | Use `npm run dev` or `npm run build && npm run start`; clear stale cache if needed. |

---

## Limitations

- Scenario proposals and execution status reset on restart; simulated rows and on-chain events persist.
- Costs are billing estimates, not payments.
- Automatic mode is one pass per simulation request, not a background scheduler.
- The app is desktop-first with a responsive mobile layout.
- New-contract deployment, wallet registration and Sepolia transfers require explicit manual authorization.
- No ERC-20, monetary token, governance, AI or IoT features are included.
