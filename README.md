# SolarChain

SolarChain is a university-project dashboard for a four-household peer-to-peer solar microgrid. It creates **on-demand** smart-meter scenarios, matches solar surplus with household demand, and records the resulting energy-token transfers — either on an Ethereum-compatible chain or in a clearly labelled local simulation ledger.

The application implements exactly three features:

1. **Smart-meter simulation** for four virtual households.
2. **Manual, validated P2P exchange** of energy tokens.
3. **Transaction history** with seller, buyer, kWh, billing amount, timestamp, blockchain hash and status.

There are four views — **Overview**, **Households**, **Energy Exchanges** and **Transaction History**. There is no browser wallet, no payment gateway, no cryptocurrency trading, no governance, no AI and no IoT integration.

Energy tokens are bookkeeping units: **1 token = 1 kWh** with 18 decimals. They are not tradable assets, and the euro amounts shown are informational billing values only.

---

## Contents

- [Technology](#technology)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Operating modes](#operating-modes)
- [Manual workflow](#manual-workflow)
- [Simulation and matching model](#simulation-and-matching-model)
- [Smart contract](#smart-contract)
- [Gas handling and failure messages](#gas-handling-and-failure-messages)
- [History and persistence](#history-and-persistence)
- [HTTP API](#http-api)
- [Project structure](#project-structure)
- [Deploying and connecting a contract](#deploying-and-connecting-a-contract)
- [Verification](#verification)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)
- [Limitations](#limitations)

---

## Technology

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 15 (JavaScript, App Router), React 19 |
| Backend | One custom Node.js HTTP server (`server.mjs`) that also serves Next.js |
| Smart contract | Solidity `^0.8.20` (`contracts/SolarChainEnergy.sol`) |
| Chain library | ethers v6 (`6.17.0`) |
| Styling | Plain CSS with CSS variables; no UI component library |
| Configuration | Minimal `.env` loader; no dotenv dependency |

The dashboard polls the backend for display only. **Every state-changing action is an explicit user click.**

---

## Quick start

### Requirements

- Node.js 20+ recommended (Next.js 15 requires 18.18+)
- npm

No `.env` file is required for simulation mode.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. If your browser has a cached redirect, use <http://127.0.0.1:3000>. For LAN access, use the host IP, for example `http://192.168.56.1:3000`.

`npm run dev` starts `node server.mjs`, **not** `next dev` directly. Development uses an isolated `.next-dev` cache; production uses `.next`. Mixing the two previously caused stale route manifests and 404s, so they are deliberately separated in `next.config.mjs`.

Startup output shows the active mode:

```text
  SolarChain · P2P solar energy microgrid
  Local:    http://localhost:3000
  Mode:     blockchain connected · sepolia · 0x339F...6460
  Workflow: manual · Run simulation → Execute exchanges
```

If port 3000 is already in use, the server logs a clear `EADDRINUSE` message and exits instead of leaving an orphan process behind. Stop the existing server before starting another one.

### Production build

```bash
npm run build
npm run start
```

`npm run start` runs the same custom server with `--prod` and serves the optimized `.next` build.

---

## Configuration

Copy the example file and edit only what you need:

```bash
cp .env.example .env
```

`server/config.js` reads `.env` from the current working directory. Existing `process.env` values take precedence over file values.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port for the dashboard and API. |
| `SCENARIO_WINDOW_HOURS` | `0.25` (falls back to `SETTLEMENT_WINDOW_HOURS`) | Energy window represented by one simulation run. `0.25` = 15 minutes. |
| `TARIFF_EUR_PER_KWH` | `0.18` | Simulation-mode billing tariff. Set to `0` to hide costs. Ignored when connected; the contract tariff is authoritative. |
| `RPC_URL` | empty | JSON-RPC endpoint of an Ethereum-compatible chain. |
| `CONTRACT_ADDRESS` | empty | Address of the deployed `SolarChainEnergy` contract. |
| `OPERATOR_PRIVATE_KEY` | empty | Private key of the **deployer / contract owner**. Required for connected mode. Never commit or share it. |
| `EXPLORER_URL` | empty | Optional block explorer base URL, e.g. `https://sepolia.etherscan.io`. Adds explorer links to hashes. |
| `CHAIN_FROM_BLOCK` | `0` | First block scanned for `EnergyTransferred` events. Use the deployment block to shorten startup. |

`SIMULATION_TICK_MS` and `SETTLEMENT_INTERVAL_MS` appear in `.env.example` as historical settings but are **ignored**: there are no timer-driven samples or settlements in this version.

`.env`, `simulated-ledger.json` and `*.log` are ignored by Git.

---

## Operating modes

The sidebar and history banner always state which ledger is active.

| Mode | When | Behaviour |
| --- | --- | --- |
| **Simulation** | No chain variables configured | Executed exchanges become `Simulated` records in the local ledger. Label: *Simulation ledger · Not on-chain*. |
| **Connected** | `RPC_URL`, `CONTRACT_ADDRESS`, `OPERATOR_PRIVATE_KEY` all set and validated | Executed exchanges call `transferEnergy` on-chain. History rows are reconstructed from contract events. Label: *Ethereum connected*. |
| **Error / unavailable** | Configuration is incomplete/invalid, or the RPC/contract check fails | The app stays labelled as unavailable and falls back to the local simulation ledger. No automatic transfer is attempted. |

At startup the backend checks chain ID, contract bytecode, owner address, four registered households, tariff and existing events. Connected mode is reported **only after** these checks succeed. The derived operator address must equal the contract `owner`; otherwise startup enters the error state.

---

## Manual workflow

The intended sequence is shown in the UI and enforced by the server:

```text
Run simulation → Review proposals → Execute exchanges → View results
```

1. **Run simulation** creates one scenario (`SCN-000001`, `SCN-000002`, …) with new meter readings and up to three proposed matches. Nothing is transferred.
2. **Review proposals** in Energy Exchanges. Each card shows seller, buyer, kWh, estimated cost and status.
3. **Execute exchanges**:
   - use **Execute exchange** on one card, or
   - use **Execute all remaining exchanges** for the rest.
4. **View results** in the cards, in Recently executed, and in Transaction History.

Important guarantees:

- No transaction is sent by a timer, page load, polling request or server restart.
- While an execution is in progress, all execution controls are disabled.
- A successful card becomes `Executed` with a transaction hash (connected) or a simulated record (fallback).
- A failed card explains what happened in plain language and gives one next step. Raw RPC/revert text is written to the server log, not shown in the card.
- The **Retry** button remains available only when retrying is safe. Once a transaction hash exists, retrying is disabled to prevent duplicate submissions. The engine also rejects duplicates by scenario/match key, transaction hash and transfer ID.
- Meter readings stay unchanged until the next **Run simulation**. Energy-token balances and history change only after a successful execution.

---

## Simulation and matching model

### Households

All four households have both a PV array and an electrical load; no household is permanently a seller or buyer.

| ID | Household | PV capacity | Load range |
| --- | --- | ---: | ---: |
| H-01 | Aurora House | 7.4 kW | 3.0–6.0 kW |
| H-02 | Helios House | 6.6 kW | 3.4–7.0 kW |
| H-03 | Cedar House | 5.8 kW | 2.1–5.4 kW |
| H-04 | Meridian House | 5.4 kW | 3.6–7.0 kW |

Each run randomises which two households are sellers and which two are buyers, applies a shared daylight factor, per-household orientation/phase offsets, and household-specific load patterns. Roles are derived from the generated readings: a household is a producer when `surplusKw > 0.05`, a consumer when `deficitKw > 0.05`, otherwise balanced.

### Matching rules

`server/matching.js` greedily allocates surplus to deficit:

- seller offer = `surplusKw × windowHours`, capped by the seller's energy-token balance;
- buyer need = `deficitKw × windowHours`, capped by remaining quota headroom;
- only amounts ≥ **0.10 kWh** are proposed (this equals the contract `MIN_TRANSFER`);
- amounts are rounded down to 0.01 kWh;
- the largest surplus is offered to the largest deficit first;
- the same energy is consumed once per scenario;
- at most **three** proposals per scenario.

Initial balance is 36 kWh and quota is 72 kWh per household. In connected mode these values and the tariff come from the contract.

### Units

| Unit | Meaning |
| --- | --- |
| kW | Instantaneous production / consumption in the latest scenario. |
| kWh | Energy in one window, transferred amount, token balance, quota and history amount. |
| EUR | Informational billing amount at the active tariff. A positive transfer always displays at least €0.01. No payment occurs. |

---

## Smart contract

`contracts/SolarChainEnergy.sol` is intentionally small:

- registers four households in the constructor;
- initial balance `36 * 1e18`, quota `72 * 1e18`, tariff `18` cents/kWh;
- `transferEnergy(uint256 sellerId, uint256 buyerId, uint256 amount)` is `onlyOwner`;
- validates `sellerId != buyerId`, `amount >= MIN_TRANSFER`, existing households, seller balance and buyer quota;
- increments `transferCount` and emits `EnergyTransferred(transferId, sellerId, buyerId, amount, costCents, timestamp)`;
- exposes `getHousehold`, `owner`, `householdCount`, `transferCount`, `tariffCentsPerKWh` and `UNIT`.

It does **not** implement ERC-20, minting, burning, payments, governance or external calls.

The checked-in `contracts/SolarChainEnergy.abi.json` matches the compiled ABI. To recompile with solc `0.8.26`:

```bash
solc --abi --bin --optimize --evm-version paris -o build contracts/SolarChainEnergy.sol
```

`--evm-version paris` is useful for older local chains such as Ganache 7; modern public chains accept the default target.

### Current Sepolia deployment

This is information about the deployment used during development, not a hardcoded value in the source:

| Item | Value |
| --- | --- |
| Network | Sepolia, chain ID `11155111` |
| Contract | `0x339F603E611f7085f12De695f80a568fdC716460` |
| Deployment block | `12220347` |
| Owner / operator | `0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF` |
| Explorer | <https://sepolia.etherscan.io> |
| Recommended `CHAIN_FROM_BLOCK` | `12220347` |

No private key is stored in this repository.

---

## Gas handling and failure messages

`server/blockchain.js` estimates gas with `contract.transferEnergy.estimateGas(...)` and applies a **20% safety margin** before submitting the transaction. This replaced a hardcoded `150000` limit that was below the ~`167513` gas required by this contract and caused every transfer to exhaust its gas and revert.

When a transfer fails, the exchange card shows a short explanation instead of raw blockchain text:

- before submission: *"The network transaction could not complete, so no energy was moved. The platform is correcting the network transaction parameters. You can retry this exchange from the card."*
- after submission: the same explanation plus *"No second transfer will be submitted; run a new simulation to try again."*

Raw errors remain in the server console for debugging. Nonce handling, retry-once-for-nonce-errors logic and the manual flow are unchanged.

Balances are refreshed from the chain before validation and **only written back to the UI after** a receipt with status `1` and an `EnergyTransferred` event. Failed transfers do not deduct balances or add history records.

---

## History and persistence

| Record type | ID format | Source | Hash | Persistence |
| --- | --- | --- | --- | --- |
| Confirmed on-chain | `TX-000001` | `EnergyTransferred` contract events | Real tx hash | On-chain; reloaded on every startup |
| Simulated / fallback | `SIM-000001` | Local execution in simulation or fallback mode | None (`Off-chain`) | `simulated-ledger.json`, ignored by Git |

On startup in connected mode, persisted simulated records are **merged with** on-chain events instead of being replaced, and every row keeps its explicit `Confirmed` or `Simulated` label. The history page supports newest-first ordering, explorer links, copy buttons and pagination (10 per page).

Scenario proposals and execution status are in memory and reset on restart. Simulated records and on-chain history survive restarts.

---

## HTTP API

All responses are JSON with `Cache-Control: no-store`.

| Method | Endpoint | Action | Success | Failure |
| --- | --- | --- | --- | --- |
| `GET` | `/api/state` | Read dashboard state | `200` | `500` |
| `GET` | `/api/transactions` | Read full history | `200` | `500` |
| `POST` | `/api/simulate` | Generate one scenario and proposals | `200` | `409` conflict / `400` |
| `POST` | `/api/execute-match` | Execute one proposal; body `{"matchId":"M-1"}` | `200` | `409` conflict / `400` |
| `POST` | `/api/execute` | Execute all remaining proposals | `200` | `409` conflict / `400` |

`GET` endpoints are read-only. `POST /api/simulate` changes only in-memory scenario data. Only the two execute endpoints can submit a blockchain transaction, and only when the backend is connected and the user explicitly called them.

`GET /api/state` includes:

- `simulation`: manual status, scenario ID, proposal/execution counts, `executing`, tariff, totals;
- `summary`: aggregate kW and kWh totals;
- `households`: meters, roles, token balances, quotas, capacity;
- `chart`: one point per completed simulation run;
- `proposedMatches`: proposal cards with status, error and hash;
- `recentTransactions`: latest four records;
- `blockchain`: mode, network, chain ID, addresses, explorer URL and status message.

`GET /api/transactions` includes `transactions`, `total`, `blockchain` and `tariff`.

POST responses include `ok`, `status`, per-match results and a fresh `state`, so the UI can refresh immediately.

---

## Project structure

```text
server.mjs                    Custom Node HTTP server + Next.js handler
server/config.js              .env loading and typed configuration
server/api.js                 GET / POST API routes
server/simulation.js          Manual engine, execution, history assembly, friendly errors
server/matching.js            Greedy surplus/deficit allocator
server/households.js          Four household definitions
server/blockchain.js          ethers v6 contract adapter, gas estimation, nonce handling
contracts/SolarChainEnergy.sol
contracts/SolarChainEnergy.abi.json
app/(dashboard)/              Overview, Households, Exchanges, History
app/components.css             Shared component styles
app/pages.css                 Page-specific styles
components/                   Cards, banners, exchange workspace, status pills, chart
lib/                          Formatting and polling helpers
.env.example                  Configuration template
simulated-ledger.json         Local simulated records (generated, Git-ignored)
```

---

## Deploying and connecting a contract

1. In Remix, create `SolarChainEnergy.sol` from `contracts/` and compile with Solidity `0.8.26` (optimization enabled).
2. Deploy from the account that will operate the dashboard. That account becomes the contract `owner`.
3. Copy the deployed address and the deployment block number.
4. Create `.env`:

   ```dotenv
   RPC_URL=https://your-sepolia-rpc.example
   CONTRACT_ADDRESS=0xYourDeployedContract
   OPERATOR_PRIVATE_KEY=0xYourDeployerPrivateKey
   EXPLORER_URL=https://sepolia.etherscan.io
   CHAIN_FROM_BLOCK=<deployment block>
   ```

5. Restart `npm run dev` or `npm run start`.
6. Confirm the sidebar shows **Ethereum connected**, the correct network and the shortened contract address.

The dashboard does **not** require MetaMask or any browser wallet. The operator key is used only by the backend process to sign approved executions.

---

## Verification

Useful checks that do **not** send transactions:

```bash
node --check server.mjs
node --check server/blockchain.js
node --check server/simulation.js
npm run build

curl -s http://127.0.0.1:3000/api/state
curl -s http://127.0.0.1:3000/api/transactions
```

A healthy connected startup reports:

```text
mode=connected
connected=true
network=sepolia
chainId=11155111
lastError=null
```

`npm run build` was verified successfully for this version, and the running server was restarted after the gas-estimation fix. The last read-only chain check confirmed the operator matches the owner, four households with balances `36` / quotas `72`, tariff `18`, and `transferCount = 0` — no successful transfer had occurred during the fix verification.

To test a real transfer, use the dashboard's manual **Execute** controls intentionally. This README and the automated checks never submit one.

---

## Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Dashboard shows *Simulation mode* although initialization succeeded | A stale server started before `.env` was corrected is still holding port 3000 | Stop the old process tree, then start the project again from this directory and check startup output. |
| `transaction execution reverted` | Historically caused by the hardcoded 150,000 gas limit | This version estimates gas and adds 20%. Confirm you are running the restarted server. Raw error details are in the server log; the card shows a plain-language message. |
| Retry button disabled | The transaction already reached the network or was already recorded | Do not force another execution. Run a new simulation if the card says so. |
| SIM records disappeared | Old server without the persisted ledger, or `simulated-ledger.json` deleted | Keep `simulated-ledger.json` in the project root; it is generated and Git-ignored. Connected mode now merges it with on-chain records. |
| `EADDRINUSE` on start | Another server owns the port | Stop it first; only one server should bind port 3000. |
| 404s after switching dev/prod builds | Mixed `.next` and `.next-dev` caches | Use `npm run dev` for development and `npm run build` + `npm run start` for production; delete the stale cache directory if necessary. |
| *Blockchain unavailable* banner | RPC/contract check failed or configuration incomplete | Verify `.env`, RPC reachability and that the operator key belongs to the contract owner. Executions fall back to labelled Simulated records. |

---

## Security notes

- `.env` is Git-ignored. Never commit it and never paste `OPERATOR_PRIVATE_KEY` into issues, chats, logs or screenshots.
- Use a disposable testnet account. Do not put a mainnet private key in `.env`.
- The dashboard UI never displays the private key; it only shows the derived operator address.
- The operator must be the contract owner. Startup refuses to report connected mode otherwise.
- No automatic execution path exists. A transaction is submitted only by an explicit Execute click.

---

## Limitations

- Scenario proposals and execution status reset on restart; only simulated records and on-chain events persist.
- Costs are billing estimates, not payments.
- The app is desktop-first with a responsive mobile layout.
- The chart keeps one point per simulation run, capped at 48 points.
- No wallet, payments, tokens with monetary value, governance, AI or IoT features are included by design.
