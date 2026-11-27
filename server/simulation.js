import fs from 'node:fs';
import { HOUSEHOLD_DEFINITIONS } from './households.js';
import { buildMatches } from './matching.js';
import { formatKwh } from '../lib/format.js';

const CHART_MAX_POINTS = 48;
const SIMULATED_LEDGER_FILE = new URL('../simulated-ledger.json', import.meta.url);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function round1(value) {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function padId(value, length = 6) {
  return String(value).padStart(length, '0');
}

function errorMessage(error) {
  if (error && typeof error === 'object') {
    return (
      error.shortMessage ||
      error.reason ||
      error.error?.message ||
      error.message ||
      String(error)
    );
  }

  return String(error);
}

// Raw RPC/revert text belongs in logs, not in an exchange card. Keep the card
// message short, explain what happened and give one clear next step.
function friendlyTransferError(error) {
  const raw = errorMessage(error);
  const text = raw.toLowerCase();

  if (
    text.includes('execution reverted') ||
    text.includes('out of gas') ||
    text.includes('intrinsic gas') ||
    text.includes('gas required exceeds allowance')
  ) {
    if (error?.submitted) {
      return 'The network transaction could not complete, so no energy was moved. The platform is correcting the network transaction parameters. No second transfer will be submitted; run a new simulation to try again.';
    }

    return 'The network transaction could not complete, so no energy was moved. The platform is correcting the network transaction parameters. You can retry this exchange from the card.';
  }

  return 'This exchange could not be completed, so no energy was moved. Check the blockchain connection and try again from the card.';
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function transactionSequence(transaction) {
  if (transaction.transferId != null) return transaction.transferId;
  const numeric = Number(String(transaction.id).replace(/\D/g, ''));
  return Number.isFinite(numeric) ? numeric : 0;
}

/**
 * Billing is informational only. A positive transfer always shows at least
 * one cent so valid small transfers never render as €0.00 after rounding.
 */
function billingCostEur(energyKwh, tariffEurPerKwh) {
  if (!(energyKwh > 0) || !(tariffEurPerKwh > 0)) return null;
  return Math.max(0.01, round2(energyKwh * tariffEurPerKwh));
}

/**
 * Manual SolarChain state machine.
 *
 * Nothing is generated on a timer. A scenario exists only after
 * `runSimulation()` is called, and transactions exist only after
 * `executeExchanges()` is called for that exact scenario.
 */
export class SimulationEngine {
  constructor({ config, blockchain }) {
    this.config = config;
    this.blockchain = blockchain;

    this.scenarioSeq = 0;
    this.chart = [];
    this.transactions = this.loadPersistedSimulatedTransactions();
    this.simulationSeq = this.transactions
      .filter((transaction) => String(transaction.id).startsWith('SIM-'))
      .reduce((max, transaction) => Math.max(max, transactionSequence(transaction)), 0);
    this.totalExchangedKwh = 0;
    this.totalCostEur = 0;
    this.lastExchangeAt = null;
    this.tariffEurPerKwh = config.tariffEurPerKwh;

    this.households = HOUSEHOLD_DEFINITIONS.map((definition) => ({
      ...definition,
      productionKw: 0,
      consumptionKw: 0,
      surplusKw: 0,
      deficitKw: 0,
      energyBalanceKwh: 0,
      tokenBalanceKwh: config.initialBalanceKwh,
      quotaKwh: config.quotaKwh,
    }));

    this.scenario = null;
    this.proposedMatches = [];
    this.executedScenarioId = null;
    this.executing = false;
    this.executionStatus = 'idle';
    this.executionSummary = null;
    this.workflowStatus = 'ready';
    this.lastError = null;
    this.lastRunAt = null;
    this.lastExecutionAt = null;
    this.startedAt = new Date().toISOString();
    this.updatedAt = this.startedAt;
  }

  loadPersistedSimulatedTransactions() {
    try {
      const parsed = JSON.parse(fs.readFileSync(SIMULATED_LEDGER_FILE, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (transaction) =>
          transaction &&
          typeof transaction.id === 'string' &&
          transaction.status === 'simulated',
      );
    } catch {
      return [];
    }
  }

  persistSimulatedTransactions() {
    try {
      const simulated = this.transactions.filter(
        (transaction) => transaction.status === 'simulated',
      );
      fs.writeFileSync(
        SIMULATED_LEDGER_FILE,
        `${JSON.stringify(simulated, null, 2)}\n`,
      );
    } catch {
      // A read-only workspace must not break the manual workflow.
    }
  }

  async init() {
    await this.blockchain.init();
    const status = this.blockchain.getStatus();

    if (status.mode === 'connected') {
      this.applyChainHouseholds(this.blockchain.getHouseholds());
      const chainTariff = this.blockchain.getTariffEurPerKwh();
      if (chainTariff != null) this.tariffEurPerKwh = chainTariff;

      const simulated = this.transactions.filter(
        (transaction) => transaction.status === 'simulated',
      );
      const onChain = this.blockchain.history.map((event) =>
        this.chainTransaction(event),
      );
      this.transactions = [...simulated, ...onChain];
      this.recomputeTotals();
      this.persistSimulatedTransactions();
    }

    // A configured-but-unavailable chain also falls back to the local ledger;
    // those records are explicitly labelled `Simulated`.
    this.updatedAt = new Date().toISOString();
  }

  buildScenario(now) {
    const sequence = shuffled(HOUSEHOLD_DEFINITIONS);
    const sellerIds = new Set(sequence.slice(0, 2).map((item) => item.id));
    const buyerIds = new Set(sequence.slice(2, 4).map((item) => item.id));
    const daylight = randomBetween(0.62, 0.78);

    return HOUSEHOLD_DEFINITIONS.map((definition) => {
      let productionKw;
      let consumptionKw;

      if (sellerIds.has(definition.id)) {
        const surplusKw = randomBetween(0.75, 1.8);
        productionKw = round2(
          clamp(
            definition.capacityKw * daylight + definition.orientationOffset,
            2.5,
            definition.capacityKw,
          ),
        );
        consumptionKw = round2(Math.max(1.2, productionKw - surplusKw));
      } else if (buyerIds.has(definition.id)) {
        const deficitKw = randomBetween(0.7, 1.6);
        consumptionKw = round2(
          clamp(
            definition.baseLoadKw * randomBetween(1.08, 1.34) +
              randomBetween(0.15, 0.7),
            2.4,
            definition.maxLoadKw,
          ),
        );
        productionKw = round2(Math.max(0.6, consumptionKw - deficitKw));
      } else {
        productionKw = round2(definition.capacityKw * daylight);
        consumptionKw = round2(definition.baseLoadKw);
      }

      const delta = round2(productionKw - consumptionKw);

      return {
        ...definition,
        productionKw,
        consumptionKw,
        surplusKw: round2(Math.max(0, delta)),
        deficitKw: round2(Math.max(0, -delta)),
        energyBalanceKwh: round2(delta * this.config.windowHours),
      };
    });
  }

  runSimulation() {
    if (this.executing) {
      return {
        ok: false,
        status: 'conflict',
        error: 'Wait for the current execution to finish before running another simulation.',
      };
    }

    const now = new Date().toISOString();
    const scenarioHouseholds = this.buildScenario();
    const scenarioId = `SCN-${padId((this.scenarioSeq += 1))}`;

    this.scenario = {
      id: scenarioId,
      generatedAt: now,
      households: scenarioHouseholds.map((household) => ({ ...household })),
    };

    // Preserve current ledger balances while replacing only the meter values.
    for (const household of this.households) {
      const generated = scenarioHouseholds.find((item) => item.id === household.id);
      household.productionKw = generated.productionKw;
      household.consumptionKw = generated.consumptionKw;
      household.surplusKw = generated.surplusKw;
      household.deficitKw = generated.deficitKw;
      household.energyBalanceKwh = generated.energyBalanceKwh;
    }

    this.proposedMatches = buildMatches(this.households, {
      windowHours: this.config.windowHours,
      tariffEurPerKwh: this.tariffEurPerKwh,
      maxMatches: 3,
    }).map((match) => ({
      ...match,
      status: 'proposed',
      transaction: null,
      txHash: null,
      error: null,
      executedAt: null,
      failedAt: null,
      retryable: true,
    }));

    this.executedScenarioId = null;
    this.executionStatus = 'idle';
    this.executionSummary = null;
    this.workflowStatus = 'simulation-completed';
    this.lastError = null;
    this.lastRunAt = now;
    this.updatedAt = now;

    this.pushChartPoint(now);

    return {
      ok: true,
      status: this.workflowStatus,
      scenarioId,
      householdCount: scenarioHouseholds.length,
      proposedMatchCount: this.proposedMatches.length,
    };
  }

  async executeExchanges() {
    if (this.executing) {
      return {
        ok: false,
        status: 'conflict',
        error: 'An execution is already in progress.',
      };
    }

    if (!this.scenario) {
      return {
        ok: false,
        status: 'error',
        error: 'Run a simulation before executing exchanges.',
      };
    }

    const pending = this.retryableMatches();
    if (pending.length === 0) {
      return {
        ok: false,
        status: 'conflict',
        error:
          'All exchanges in this scenario are already executed or unavailable for retry. Run a new simulation first.',
      };
    }

    this.executing = true;
    this.workflowStatus = 'executing';
    this.executionStatus = 'processing';
    this.lastError = null;

    const results = [];
    const executed = [];
    const failed = [];
    let currentMatch = null;

    try {
      for (const match of pending) {
        currentMatch = match;
        match.status = 'processing';
        match.error = null;
        this.updatedAt = new Date().toISOString();

        const result = await this.executeMatchCore(match);
        this.applyMatchResult(match, result);
        this.recomputeTotals();

        results.push({
          id: match.id,
          status: match.status,
          error: match.error,
          txHash: match.txHash,
          transaction: result.transaction ?? null,
        });

        if (result.ok) executed.push(result.transaction);
        else failed.push({ id: match.id, error: result.error });
      }

      this.lastExecutionAt = new Date().toISOString();
      this.updatedAt = this.lastExecutionAt;
      const summary = this.finalizeExecution();

      return {
        ok: true,
        status: this.workflowStatus,
        executed: executed.length,
        failed: failed.length,
        transactions: executed,
        results,
        summary,
        error: failed.length > 0 ? `${failed.length} exchange(s) could not be completed.` : null,
      };
    } catch (error) {
      const rawMessage = errorMessage(error);
      const message = friendlyTransferError(error);

      if (currentMatch && !results.some((item) => item.id === currentMatch.id)) {
        this.applyMatchResult(currentMatch, {
          ok: false,
          error: message,
          retryable: false,
        });
        results.push({
          id: currentMatch.id,
          status: currentMatch.status,
          error: currentMatch.error,
          txHash: currentMatch.txHash,
          transaction: null,
        });
        failed.push({ id: currentMatch.id, error: message });
      }

      this.lastExecutionAt = new Date().toISOString();
      this.updatedAt = this.lastExecutionAt;
      const summary = this.finalizeExecution();
      console.error(`[execute] error: ${rawMessage}`);

      return {
        ok: true,
        status: this.workflowStatus,
        executed: executed.length,
        failed: failed.length,
        transactions: executed,
        results,
        summary,
        error: message,
      };
    } finally {
      this.executing = false;
    }
  }

  async executeMatch(matchId) {
    if (this.executing) {
      return {
        ok: false,
        status: 'conflict',
        error: 'An execution is already in progress.',
      };
    }

    if (!this.scenario) {
      return {
        ok: false,
        status: 'error',
        error: 'Run a simulation before executing an exchange.',
      };
    }

    const match = this.findMatch(matchId);
    if (!match) {
      return {
        ok: false,
        status: 'error',
        error: 'That proposed exchange is not in the current scenario.',
      };
    }

    if (match.status === 'executed') {
      return {
        ok: false,
        status: 'conflict',
        error: 'This exchange has already been executed.',
      };
    }

    if (match.status === 'processing') {
      return {
        ok: false,
        status: 'conflict',
        error: 'This exchange is already being processed.',
      };
    }

    if (match.status === 'failed' && match.retryable === false) {
      return {
        ok: false,
        status: 'conflict',
        error:
          'This exchange failed after submission and cannot be retried safely. Run a new simulation.',
      };
    }

    this.executing = true;
    this.workflowStatus = 'executing';
    this.executionStatus = 'processing';
    this.lastError = null;
    match.status = 'processing';
    match.error = null;
    this.updatedAt = new Date().toISOString();

    try {
      const result = await this.executeMatchCore(match);
      this.applyMatchResult(match, result);
      this.recomputeTotals();

      this.lastExecutionAt = new Date().toISOString();
      this.updatedAt = this.lastExecutionAt;
      const summary = this.finalizeExecution();

      return {
        ok: result.ok,
        status: result.ok ? this.workflowStatus : 'error',
        matchId: match.id,
        transaction: result.transaction ?? null,
        executed: result.ok ? 1 : 0,
        failed: result.ok ? 0 : 1,
        summary,
        error: result.error ?? null,
      };
    } catch (error) {
      const rawMessage = errorMessage(error);
      const message = friendlyTransferError(error);
      this.applyMatchResult(match, {
        ok: false,
        error: message,
        retryable: false,
      });
      this.lastExecutionAt = new Date().toISOString();
      this.updatedAt = this.lastExecutionAt;
      const summary = this.finalizeExecution();
      console.error(`[execute] ${match.id} error: ${rawMessage}`);

      return {
        ok: false,
        status: 'error',
        matchId: match.id,
        transaction: null,
        executed: 0,
        failed: 1,
        summary,
        error: message,
      };
    } finally {
      this.executing = false;
    }
  }

  findMatch(matchId) {
    const normalized = String(matchId ?? '').toUpperCase();
    return this.proposedMatches.find((match) => match.id === normalized);
  }

  matchKey(match) {
    return `${this.scenario.id}:${match.id}`;
  }

  retryableMatches() {
    return this.proposedMatches.filter(
      (match) =>
        match.status === 'proposed' ||
        (match.status === 'failed' && match.retryable !== false),
    );
  }

  executionCounts() {
    return {
      total: this.proposedMatches.length,
      executed: this.proposedMatches.filter((match) => match.status === 'executed').length,
      failed: this.proposedMatches.filter((match) => match.status === 'failed').length,
      pending: this.retryableMatches().length,
      processing: this.proposedMatches.filter((match) => match.status === 'processing')
        .length,
    };
  }

  finalizeExecution() {
    const counts = this.executionCounts();
    const summary = {
      ...counts,
      remaining: counts.pending,
      allExecuted: counts.total > 0 && counts.executed === counts.total,
    };

    if (counts.processing > 0) {
      this.executionStatus = 'processing';
      this.workflowStatus = 'executing';
    } else if (summary.allExecuted) {
      this.executionStatus = 'completed';
      this.workflowStatus = 'execution-completed';
      this.executedScenarioId = this.scenario.id;
    } else if (counts.executed > 0) {
      this.executionStatus = 'partial';
      this.workflowStatus = 'execution-partial';
    } else if (counts.failed > 0) {
      this.executionStatus = 'failed';
      this.workflowStatus = 'error';
    } else {
      this.executionStatus = 'idle';
      this.workflowStatus = 'simulation-completed';
    }

    if (counts.failed > 0) {
      this.lastError = `${counts.failed} exchange(s) failed. Failed exchanges remain available for retry when safe.`;
    } else {
      this.lastError = null;
    }

    this.executionSummary = summary;
    return summary;
  }

  applyMatchResult(match, result) {
    if (result.ok) {
      match.status = 'executed';
      match.transaction = result.transaction ?? null;
      match.txHash = result.transaction?.txHash ?? null;
      match.executedAt = new Date().toISOString();
      match.failedAt = null;
      match.error = null;
      match.retryable = false;
      return;
    }

    match.status = 'failed';
    match.transaction = null;
    match.txHash = result.txHash ?? null;
    match.failedAt = new Date().toISOString();
    match.executedAt = null;
    match.error = result.error || 'The exchange could not be completed.';
    match.retryable = result.retryable !== false;
  }

  async refreshChainForValidation() {
    if (this.blockchain.mode !== 'connected') return true;

    await this.blockchain.refreshHouseholds();
    if (this.blockchain.mode !== 'connected') return false;

    this.applyChainHouseholds(this.blockchain.getHouseholds());
    return true;
  }

  validateMatch(match) {
    if (!this.scenario) {
      return { ok: false, error: 'Run a simulation before executing an exchange.' };
    }

    if (
      this.transactions.some(
        (transaction) => transaction.executionKey === this.matchKey(match),
      )
    ) {
      return {
        ok: false,
        error: 'This exchange has already been recorded. No duplicate transfer was submitted.',
      };
    }

    const seller = this.households.find((household) => household.id === match.sellerId);
    const buyer = this.households.find((household) => household.id === match.buyerId);

    if (!seller || !buyer) {
      return { ok: false, error: 'One of the matched households is unavailable.' };
    }

    if (seller.tokenBalanceKwh == null || buyer.tokenBalanceKwh == null) {
      return {
        ok: false,
        error: 'Current energy-token balances are unavailable. Refresh the connection and retry.',
      };
    }

    if (seller.tokenBalanceKwh + 1e-9 < match.energyKwh) {
      return {
        ok: false,
        error: `${seller.name} has only ${formatKwh(seller.tokenBalanceKwh)} kWh available.`,
      };
    }

    if (round2(buyer.tokenBalanceKwh + match.energyKwh) > buyer.quotaKwh + 1e-9) {
      return {
        ok: false,
        error: `${buyer.name} does not have enough remaining quota for this transfer.`,
      };
    }

    return { ok: true };
  }

  async executeMatchCore(match) {
    const connected = this.blockchain.mode === 'connected';
    const timestamp = new Date().toISOString();

    if (connected) {
      const chainReady = await this.refreshChainForValidation();
      if (!chainReady) {
        return {
          ok: false,
          error: 'The blockchain connection became unavailable before the transfer.',
          retryable: false,
        };
      }
    }

    const validation = this.validateMatch(match);
    if (!validation.ok) {
      return { ok: false, error: validation.error, retryable: true };
    }

    try {
      if (connected) {
        const event = await this.blockchain.executeTransfer(match);
        const transaction = this.chainTransaction(event);

        if (!this.addTransaction(transaction)) {
          return {
            ok: false,
            error: 'This exchange was already recorded. No duplicate balance change was applied.',
            retryable: false,
          };
        }

        await this.syncChainBalances();
        return { ok: true, transaction };
      }

      const transaction = this.applySimulatedMatch(match, timestamp);
      if (!transaction) {
        return {
          ok: false,
          error: 'The local ledger rejected the transfer after validation.',
          retryable: true,
        };
      }

      return { ok: true, transaction };
    } catch (error) {
      return {
        ok: false,
        error: friendlyTransferError(error),
        retryable: !error?.submitted,
        txHash: error?.txHash ?? null,
      };
    }
  }

  pushChartPoint(timestamp) {
    const productionKw = this.households.reduce(
      (sum, household) => sum + household.productionKw,
      0,
    );
    const consumptionKw = this.households.reduce(
      (sum, household) => sum + household.consumptionKw,
      0,
    );

    this.chart.push({
      t: timestamp,
      productionKw: round2(productionKw),
      consumptionKw: round2(consumptionKw),
      surplusKw: round2(Math.max(0, productionKw - consumptionKw)),
    });

    if (this.chart.length > CHART_MAX_POINTS) {
      this.chart.splice(0, this.chart.length - CHART_MAX_POINTS);
    }
  }

  applySimulatedMatch(match, timestamp) {
    const seller = this.households.find((household) => household.id === match.sellerId);
    const buyer = this.households.find((household) => household.id === match.buyerId);

    if (!seller || !buyer) return null;
    if (seller.tokenBalanceKwh == null || buyer.tokenBalanceKwh == null) return null;
    if (seller.tokenBalanceKwh + 1e-9 < match.energyKwh) return null;

    const resultingBuyerBalance = round2(buyer.tokenBalanceKwh + match.energyKwh);
    if (resultingBuyerBalance > buyer.quotaKwh + 1e-9) return null;

    this.simulationSeq += 1;

    const transaction = {
      id: `SIM-${padId(this.simulationSeq)}`,
      transferId: null,
      executionKey: this.matchKey(match),
      sellerId: seller.id,
      sellerName: seller.name,
      buyerId: buyer.id,
      buyerName: buyer.name,
      energyKwh: match.energyKwh,
      costEur: billingCostEur(match.energyKwh, this.tariffEurPerKwh),
      timestamp,
      txHash: null,
      blockNumber: null,
      status: 'simulated',
    };

    if (!this.addTransaction(transaction)) return null;

    // Balances move only after the ledger record has been accepted.
    seller.tokenBalanceKwh = round2(seller.tokenBalanceKwh - match.energyKwh);
    buyer.tokenBalanceKwh = round2(resultingBuyerBalance);

    console.log(
      `[execute] simulated ${transaction.id} · ${seller.id} → ${buyer.id} · ${match.energyKwh.toFixed(2)} kWh`,
    );

    return transaction;
  }

  async syncChainBalances() {
    const rows = await this.blockchain.refreshHouseholds();
    if (rows.length > 0) this.applyChainHouseholds(rows);

    const tariff = this.blockchain.getTariffEurPerKwh();
    if (tariff != null) this.tariffEurPerKwh = tariff;
  }

  applyChainHouseholds(rows) {
    for (const household of this.households) {
      const row = rows.find((item) => item.chainId === household.chainId);
      household.tokenBalanceKwh = row ? round2(row.balanceKwh) : null;
      household.quotaKwh = row ? round2(row.quotaKwh) : null;
    }
  }

  chainTransaction(event) {
    const seller = this.households.find(
      (household) => household.chainId === event.sellerChainId,
    );
    const buyer = this.households.find(
      (household) => household.chainId === event.buyerChainId,
    );

    return {
      id: `TX-${padId(event.transferId)}`,
      transferId: event.transferId,
      sellerId: seller?.id ?? `H-${padId(event.sellerChainId, 2)}`,
      sellerName: seller?.name ?? `Household ${event.sellerChainId}`,
      buyerId: buyer?.id ?? `H-${padId(event.buyerChainId, 2)}`,
      buyerName: buyer?.name ?? `Household ${event.buyerChainId}`,
      energyKwh: round2(event.energyKwh),
      costEur: (() => {
        if (!(this.tariffEurPerKwh > 0)) return null;
        const reportedCost = round2((event.costCents ?? 0) / 100);
        const minimumCost = billingCostEur(event.energyKwh, this.tariffEurPerKwh);
        return Math.max(reportedCost, minimumCost ?? 0);
      })(),
      timestamp: event.timestamp,
      txHash: event.txHash,
      blockNumber: event.blockNumber,
      status: 'confirmed',
    };
  }

  addTransaction(transaction) {
    const duplicate = this.transactions.some(
      (existing) =>
        existing.id === transaction.id ||
        (transaction.txHash && existing.txHash === transaction.txHash) ||
        (transaction.executionKey && existing.executionKey === transaction.executionKey),
    );

    if (duplicate) return false;

    this.transactions.push(transaction);
    if (transaction.status === 'simulated') this.persistSimulatedTransactions();
    return true;
  }

  recomputeTotals() {
    this.transactions.sort((a, b) => {
      const timeDelta = new Date(b.timestamp) - new Date(a.timestamp);
      if (timeDelta !== 0) return timeDelta;
      return transactionSequence(b) - transactionSequence(a);
    });

    this.totalExchangedKwh = round2(
      this.transactions.reduce((sum, transaction) => sum + transaction.energyKwh, 0),
    );

    this.totalCostEur = round2(
      this.transactions.reduce(
        (sum, transaction) => sum + (transaction.costEur ?? 0),
        0,
      ),
    );

    this.lastExchangeAt = this.transactions[0]?.timestamp ?? null;
  }

  getTariffInfo() {
    const connected = this.blockchain.mode === 'connected';
    const eurPerKwh = connected
      ? this.blockchain.getTariffEurPerKwh()
      : this.tariffEurPerKwh;

    const source = connected
      ? 'contract'
      : this.blockchain.configured
        ? 'unavailable'
        : 'simulation';

    return {
      eurPerKwh: eurPerKwh ?? 0,
      configured:
        eurPerKwh != null &&
        eurPerKwh > 0 &&
        (source !== 'unavailable' || this.transactions.length > 0),
      source,
    };
  }

  serializeHousehold(household) {
    const quotaUsedPct =
      household.tokenBalanceKwh != null && household.quotaKwh
        ? clamp(round1((household.tokenBalanceKwh / household.quotaKwh) * 100), 0, 100)
        : null;

    let role = 'balanced';
    if (household.surplusKw > 0.05) role = 'producer';
    else if (household.deficitKw > 0.05) role = 'consumer';

    return {
      id: household.id,
      chainId: household.chainId,
      name: household.name,
      productionKw: round2(household.productionKw),
      consumptionKw: round2(household.consumptionKw),
      surplusKw: round2(household.surplusKw),
      deficitKw: round2(household.deficitKw),
      energyBalanceKwh: round2(household.energyBalanceKwh),
      tokenBalanceKwh:
        household.tokenBalanceKwh == null ? null : round2(household.tokenBalanceKwh),
      quotaKwh: household.quotaKwh == null ? null : round2(household.quotaKwh),
      quotaUsedPct,
      role,
      capacityKw: household.capacityKw,
      maxLoadKw: household.maxLoadKw,
    };
  }

  getState() {
    const productionKw = round2(
      this.households.reduce((sum, household) => sum + household.productionKw, 0),
    );
    const consumptionKw = round2(
      this.households.reduce((sum, household) => sum + household.consumptionKw, 0),
    );
    const availableSurplusKw = round2(
      this.households.reduce((sum, household) => sum + household.surplusKw, 0),
    );
    const totalDeficitKw = round2(
      this.households.reduce((sum, household) => sum + household.deficitKw, 0),
    );
    const counts = this.executionCounts();

    return {
      serverTime: new Date().toISOString(),
      simulation: {
        mode: 'manual',
        status: this.workflowStatus,
        workflowStatus: this.workflowStatus,
        startedAt: this.startedAt,
        updatedAt: this.updatedAt,
        scenarioId: this.scenario?.id ?? null,
        scenarioGeneratedAt: this.scenario?.generatedAt ?? null,
        scenarioHouseholdCount: this.scenario?.households.length ?? 0,
        proposedMatchCount: this.proposedMatches.length,
        lastRunAt: this.lastRunAt,
        lastExecutionAt: this.lastExecutionAt,
        executing: this.executing,
        executionStatus: this.executionStatus,
        executionCompleted: counts.total > 0 && counts.executed === counts.total,
        executionSummary: this.executionSummary,
        pendingMatchCount: counts.pending,
        executedMatchCount: counts.executed,
        failedMatchCount: counts.failed,
        lastError: this.lastError,
        windowHours: this.config.windowHours,
        lastExchangeAt: this.lastExchangeAt,
        exchangeCount: this.transactions.length,
        totalExchangedKwh: this.totalExchangedKwh,
        totalCostEur: this.totalCostEur,
        tariff: this.getTariffInfo(),
      },
      summary: {
        productionKw,
        consumptionKw,
        availableSurplusKw,
        totalDeficitKw,
        exchangedKwh: this.totalExchangedKwh,
        exchangeCount: this.transactions.length,
        householdCount: this.households.length,
      },
      households: this.households.map((household) =>
        this.serializeHousehold(household),
      ),
      chart: this.chart.map((point) => ({ ...point })),
      proposedMatches: this.proposedMatches.map((match) => ({ ...match })),
      recentTransactions: this.transactions.slice(0, 4),
      blockchain: this.blockchain.getStatus(),
    };
  }

  getTransactionsPayload() {
    return {
      serverTime: new Date().toISOString(),
      transactions: this.transactions,
      blockchain: this.blockchain.getStatus(),
      tariff: this.getTariffInfo(),
      total: this.transactions.length,
    };
  }
}

export function createSimulationEngine({ config, blockchain }) {
  return new SimulationEngine({ config, blockchain });
}
