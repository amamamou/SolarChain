import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulationEngine } from '../server/simulation.js';
import { isNonceError } from '../server/blockchain.js';
import { eurPerEthToScaled, quotePayment } from '../server/payments.js';

const config = {
  windowHours: 0.25,
  tariffEurPerKwh: 0.18,
  eurPerEth: 3000,
  initialBalanceKwh: 36,
  quotaKwh: 72,
  executionMode: 'manual',
};

const CONTRACT = '0x1111111111111111111111111111111111111111';
const SELLER_WALLET = '0x2222222222222222222222222222222222222222';
const BUYER_WALLET = '0x3333333333333333333333333333333333333333';
const TIMEOUT_MESSAGE =
  'RPC submission did not answer within 20s. The signed transaction and its hash were preserved; it was NOT resubmitted automatically. Check the buyer nonce on-chain before retrying.';

function householdRows() {
  return [1, 2, 3, 4].map((chainId) => ({
    chainId,
    contractName: `Household ${chainId}`,
    balanceKwh: 36,
    quotaKwh: 72,
    walletAddress:
      chainId === 1 ? SELLER_WALLET : chainId === 2 ? BUYER_WALLET : null,
    walletSignerAddress:
      chainId === 1 ? SELLER_WALLET : chainId === 2 ? BUYER_WALLET : null,
    walletRegistered: chainId <= 2,
    walletStatus: chainId <= 2 ? 'ready' : 'unregistered',
    walletNote: null,
    gasBalanceEth: 1,
    ethBalanceEth: 1,
    gasReady: true,
  }));
}

function connectedBlockchain(overrides = {}) {
  return {
    mode: 'connected',
    configured: true,
    contractAddress: CONTRACT,
    walletManager: {
      getEntry: () => ({ address: BUYER_WALLET }),
    },
    getStatus: () => ({
      mode: 'connected',
      status: 'connected',
      title: 'Ethereum Sepolia connected',
      reason: null,
      configured: true,
      connected: true,
      legacyContract: false,
      contractAddress: CONTRACT,
    }),
    getWalletStatuses: () => [],
    getHouseholds: () => householdRows(),
    getHistory: () => [],
    getTariffEurPerKwh: () => 0.18,
    getEurPerEth: () => 3000,
    getPaymentInfo: () => ({
      asset: 'ETH',
      eurPerEth: 3000,
      source: 'contract',
      supported: true,
      payer: 'buyer',
      recipient: 'seller',
      gasPaidBy: 'buyer',
    }),
    refreshHouseholds: async () => householdRows(),
    ...overrides,
  };
}

function engineFor(blockchain) {
  const engine = createSimulationEngine({ config, blockchain });
  engine.transactions = [];
  return engine;
}

function deterministicMatch(engine) {
  engine.runSimulation();
  const payment = quotePayment(2, {
    tariffCentsPerKWh: 18,
    eurPerEthScaled: eurPerEthToScaled(3000),
  });
  const match = {
    id: 'M-1',
    sellerId: 'H-01',
    sellerChainId: 1,
    sellerName: 'Aurora House',
    buyerId: 'H-02',
    buyerChainId: 2,
    buyerName: 'Helios House',
    energyKwh: 2,
    estimatedCostEur: payment.costCents / 100,
    payment,
    status: 'proposed',
    transaction: null,
    txHash: null,
    error: null,
    executedAt: null,
    failedAt: null,
    retryable: true,
  };
  engine.proposedMatches = [match];
  return match;
}

function eventFor(match) {
  return {
    transferId: 1,
    sellerChainId: match.sellerChainId,
    buyerChainId: match.buyerChainId,
    energyKwh: match.energyKwh,
    costCents: match.payment.costCents,
    priceWei: match.payment.priceWei,
    priceEth: match.payment.priceEth,
    eurPerEth: 3000,
    timestamp: '2026-12-03T10:00:00.000Z',
    txHash: '0x' + 'ab'.repeat(32),
    blockNumber: 123,
    receiptStatus: 1,
    confirmations: 1,
    fromAddress: BUYER_WALLET,
    toAddress: CONTRACT,
    contractAddress: CONTRACT,
    valueWei: match.payment.priceWei,
    paymentWei: match.payment.priceWei,
    deployment: 'current',
    authorization: 'buyer-wallet',
    sellerWallet: SELLER_WALLET,
    buyerWallet: BUYER_WALLET,
    payerWallet: BUYER_WALLET,
    recipientWallet: SELLER_WALLET,
    gasPaidBy: 'buyer',
    senderMatchesBuyer: true,
    senderMatchesSeller: false,
    verificationStatus: 'verified',
    verificationErrors: [],
    verifiedAt: '2026-12-03T10:00:01.000Z',
    status: 'confirmed',
  };
}

test('a timeout message is never classified as a nonce rejection', () => {
  assert.equal(isNonceError(new Error(TIMEOUT_MESSAGE)), false);
  assert.equal(isNonceError(new Error('nonce too low')), true);
  assert.equal(isNonceError(new Error('already known')), true);
  assert.equal(
    isNonceError(new Error('replacement transaction underpriced')),
    true,
  );
});

test('an ambiguous submission is signed once and never resubmitted', async () => {
  let submissions = 0;
  let confirmationResolve = null;

  const blockchain = connectedBlockchain({
    submitPurchase: async (match) => {
      submissions += 1;
      const error = new Error(TIMEOUT_MESSAGE);
      error.ambiguous = true;
      error.ownSubmission = true;
      error.txHash = '0x' + 'ab'.repeat(32);
      error.rawTransaction = '0x02f8';
      error.paymentWei = match.payment.priceWei;
      throw error;
    },
    confirmPurchase: () =>
      new Promise((resolve) => {
        confirmationResolve = resolve;
      }),
  });

  const engine = engineFor(blockchain);
  const match = deterministicMatch(engine);

  // executeMatch() marks the match as processing before delegating to
  // executeMatchCore(); mirror that here because this test targets the core.
  match.status = 'processing';

  const first = await engine.executeMatchCore(match);
  engine.applyMatchResult(match, first);
  assert.equal(first.ok, true);
  assert.equal(first.pending, true);
  assert.equal(first.ambiguous, true);
  assert.equal(first.txHash, errorHash());
  assert.equal(submissions, 1);
  assert.equal(match.status, 'processing');
  assert.equal(match.txHash, errorHash());
  assert.match(match.error, /not resubmitted|NOT resubmitted/i);

  // A repeated call must hit the per-exchange lock, not sign again.
  const second = await engine.executeMatchCore(match);
  assert.equal(second.ok, false);
  assert.equal(second.status, 'conflict');
  assert.equal(submissions, 1);

  confirmationResolve(eventFor(match));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(match.status, 'executed');
  assert.equal(engine.transactions.length, 1);
});

test('an outstanding buyer transaction blocks a new signature', async () => {
  let submissions = 0;

  const blockchain = connectedBlockchain({
    submitPurchase: async () => {
      submissions += 1;
      const error = new Error(
        'Helios House already has an outstanding transaction (latest nonce 0, pending 1). No new purchase was signed.',
      );
      error.ambiguous = true;
      throw error;
    },
  });

  const engine = engineFor(blockchain);
  const match = deterministicMatch(engine);

  const result = await engine.executeMatchCore(match);
  assert.equal(result.ok, false);
  assert.equal(result.retryable, false);
  assert.match(result.error, /outstanding transaction/);
  assert.equal(submissions, 1);
  assert.equal(engine.transactions.length, 0);

  // Nothing was signed, so the lock is released and the buyer can retry once
  // the outstanding nonce clears.
  assert.equal(engine.submissionLocks.has(engine.matchKey(match)), false);
});

test("another exchange's outstanding transaction is never adopted", async () => {
  let confirmations = 0;
  const outstandingHash = errorHash('ef');

  const blockchain = connectedBlockchain({
    submitPurchase: async () => {
      const error = new Error(
        `Helios House still has an unresolved signed transaction ${outstandingHash}. Confirm or reconcile it before signing a new purchase.`,
      );
      error.ambiguous = true;
      error.ownSubmission = false;
      error.outstandingTxHash = outstandingHash;
      throw error;
    },
    confirmPurchase: async () => {
      confirmations += 1;
      return null;
    },
  });

  const engine = engineFor(blockchain);
  const match = deterministicMatch(engine);
  match.status = 'processing';

  const result = await engine.executeMatchCore(match);
  engine.applyMatchResult(match, result);

  assert.equal(result.ok, false);
  assert.equal(result.pending, undefined);
  assert.equal(result.outstandingTxHash, outstandingHash);
  assert.equal(engine.confirmations.size, 0);
  assert.equal(confirmations, 0);
  assert.equal(match.txHash, null);
});

test('a pending confirmation keeps the hash and never marks the exchange failed', async () => {
  const engine = engineFor(
    connectedBlockchain({
      confirmPurchase: async () => {
        const error = new Error(
          'No confirmation receipt arrived within 120s. The signed transaction may still be mined; it was not resubmitted.',
        );
        error.pending = true;
        error.ambiguous = true;
        error.txHash = '0x' + 'cd'.repeat(32);
        throw error;
      },
    }),
  );
  const match = deterministicMatch(engine);
  match.status = 'processing';

  await engine.confirmSubmittedMatch(match, {
    txHash: errorHash('cd'),
    tx: null,
    rawTransaction: '0x02f8',
    ambiguous: true,
    expectedPriceWei: BigInt(match.payment.priceWei),
    sellerChainId: 1,
    buyerChainId: 2,
    energyKwh: match.energyKwh,
    seller: engine.households.find((item) => item.chainId === 1),
    buyer: engine.households.find((item) => item.chainId === 2),
    entry: { address: BUYER_WALLET },
    submissionKey: engine.matchKey(match),
  });

  assert.equal(match.status, 'processing');
  assert.equal(match.retryable, false);
  assert.equal(match.txHash, errorHash('cd'));
  assert.match(match.error, /not resubmitted|NOT resubmitted/i);
  assert.equal(engine.transactions.length, 0);
});

function errorHash(byte = 'ab') {
  return '0x' + byte.repeat(32);
}
