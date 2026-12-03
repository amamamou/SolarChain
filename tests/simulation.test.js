import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulationEngine } from '../server/simulation.js';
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

function fakeBlockchain(mode = 'simulation') {
  return {
    mode,
    configured: mode !== 'simulation',
    contractAddress: mode === 'connected' ? CONTRACT : null,
    getStatus: () => ({
      mode,
      status:
        mode === 'connected'
          ? 'connected'
          : mode === 'legacy'
            ? 'legacy-readonly'
            : mode === 'error'
              ? 'contract-outdated'
              : 'simulation',
      title:
        mode === 'error'
          ? 'Contract upgrade required'
          : mode === 'legacy'
            ? 'Legacy contract read-only'
            : 'Ethereum Sepolia connected',
      reason:
        mode === 'error'
          ? 'The deployed contract predates buyer-paid settlement.'
          : null,
      configured: mode !== 'simulation',
      connected: mode === 'connected',
      legacyContract: mode === 'legacy',
      contractAddress: mode === 'connected' ? CONTRACT : null,
    }),
    getWalletStatuses: () => [],
    getHouseholds: () => (mode === 'connected' ? householdRows() : []),
    getHistory: () => [],
    getTariffEurPerKwh: () => (mode === 'simulation' ? null : 0.18),
    getEurPerEth: () => (mode === 'simulation' ? null : 3000),
    getPaymentInfo: () => ({
      asset: 'ETH',
      eurPerEth: 3000,
      source: mode === 'connected' ? 'contract' : 'unavailable',
      supported: mode === 'connected',
      payer: 'buyer',
      recipient: 'seller',
      gasPaidBy: 'buyer',
    }),
    refreshHouseholds: async function refresh() {
      if (mode !== 'connected') return [];
      return householdRows();
    },
  };
}

function engineFor(mode = 'simulation', overrides = {}) {
  const engine = createSimulationEngine({
    config: { ...config, ...overrides },
    blockchain: fakeBlockchain(mode),
  });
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

test('automatic mode stays disabled until the buyer-paid chain is connected', () => {
  const engine = engineFor('simulation');
  assert.equal(engine.canAutoExecute(), false);

  const changed = engine.setExecutionMode('automatic');
  assert.equal(changed.ok, true);
  assert.equal(engine.executionMode, 'automatic');
  assert.equal(engine.canAutoExecute(), false);

  const result = engine.runSimulation();
  assert.equal(result.ok, true);
  assert.equal(result.autoExecutionEligible, false);
  assert.ok(result.proposedMatchCount > 0);

  const legacy = engineFor('legacy');
  legacy.setExecutionMode('automatic');
  assert.equal(legacy.canAutoExecute(), false);

  const error = engineFor('error');
  error.setExecutionMode('automatic');
  assert.equal(error.canAutoExecute(), false);
});

test('automatic mode on a connected contract is eligible, manual is not', () => {
  const connected = engineFor('connected', { executionMode: 'automatic' });
  assert.equal(connected.canAutoExecute(), true);
  const result = connected.runSimulation();
  assert.equal(result.autoExecutionEligible, true);

  const manual = engineFor('connected', { executionMode: 'manual' });
  const manualResult = manual.runSimulation();
  assert.equal(manualResult.autoExecutionEligible, false);
});

test('connected proposals carry an explicit ETH payment quote', () => {
  const engine = engineFor('connected');
  engine.runSimulation();

  assert.ok(engine.proposedMatches.length > 0);
  for (const match of engine.proposedMatches) {
    assert.ok(match.payment);
    assert.equal(match.payment.gasPaidBy, 'buyer');
    assert.equal(match.payment.paymentRecipient, 'seller');
    assert.equal(match.payment.eurPerEth, 3000);
    assert.equal(match.estimatedCostEur, match.payment.costCents / 100);
  }
});

test('invalid execution mode is rejected', () => {
  const engine = engineFor();
  const result = engine.setExecutionMode('scheduled');
  assert.equal(result.ok, false);
  assert.match(result.error, /manual.*automatic/i);
  assert.equal(engine.executionMode, 'manual');
});

test('legacy contract mode rejects every execution path', async () => {
  const engine = engineFor('legacy');
  engine.runSimulation();
  assert.ok(engine.proposedMatches.length > 0);

  const all = await engine.executeExchanges();
  assert.equal(all.ok, false);
  assert.match(all.error, /legacy.*read-only/i);
  assert.equal(engine.transactions.length, 0);

  const one = await engine.executeMatch('M-1');
  assert.equal(one.ok, false);
  assert.match(one.error, /legacy.*read-only/i);
  assert.equal(engine.transactions.length, 0);
});

test('a configured but broken chain never falls back to the local ledger', async () => {
  const engine = engineFor('error');
  engine.runSimulation();
  assert.ok(engine.proposedMatches.length > 0);

  const all = await engine.executeExchanges();
  assert.equal(all.ok, false);
  assert.match(all.error, /On-chain execution is unavailable/i);
  assert.match(all.error, /No local-ledger transaction was created/i);
  assert.equal(engine.transactions.length, 0);

  const one = await engine.executeMatch('M-1');
  assert.equal(one.ok, false);
  assert.match(one.error, /On-chain execution is unavailable/i);
  assert.equal(engine.transactions.length, 0);
});

test('a buyer-paid confirmed purchase is recorded with seller receipt fields', async () => {
  const engine = engineFor('connected');
  const match = deterministicMatch(engine);
  const buyer = engine.households.find((item) => item.id === 'H-02');

  const priceWei = BigInt(match.payment.priceWei);
  engine.blockchain.executePurchase = async (purchase) => ({
    transferId: 9,
    sellerChainId: purchase.sellerChainId,
    buyerChainId: purchase.buyerChainId,
    energyKwh: purchase.energyKwh,
    costCents: purchase.payment.costCents,
    priceWei: purchase.payment.priceWei,
    priceEth: purchase.payment.priceEth,
    eurPerEth: purchase.payment.eurPerEth,
    timestamp: '2026-12-03T10:00:00.000Z',
    txHash: '0xabc',
    blockNumber: 123,
    receiptStatus: 1,
    confirmations: 1,
    fromAddress: buyer.walletAddress,
    toAddress: CONTRACT,
    contractAddress: CONTRACT,
    valueWei: priceWei.toString(),
    paymentWei: priceWei.toString(),
    deployment: 'current',
    authorization: 'buyer-wallet',
    sellerWallet: SELLER_WALLET,
    buyerWallet: buyer.walletAddress,
    payerWallet: buyer.walletAddress,
    recipientWallet: SELLER_WALLET,
    gasPaidBy: 'buyer',
    senderMatchesBuyer: true,
    senderMatchesSeller: false,
    verificationStatus: 'verified',
    verificationErrors: [],
    verifiedAt: '2026-12-03T10:00:01.000Z',
    status: 'confirmed',
  });

  const result = await engine.executeMatch(match.id);
  assert.equal(result.ok, true);
  assert.equal(result.transaction.status, 'confirmed');
  assert.equal(result.transaction.authorization, 'buyer-wallet');
  assert.equal(result.transaction.payerWallet, buyer.walletAddress);
  assert.equal(result.transaction.recipientWallet, SELLER_WALLET);
  assert.equal(result.transaction.gasPaidBy, 'buyer');
  assert.equal(result.transaction.senderMatchesBuyer, true);
  assert.equal(result.transaction.paymentWei, priceWei.toString());
});

test('current confirmed history keeps the real buyer sender and seller wallet', () => {
  const engine = engineFor('connected');
  const transaction = engine.chainTransaction({
    transferId: 7,
    sellerChainId: 1,
    buyerChainId: 2,
    energyKwh: 1.5,
    costCents: 27,
    priceWei: '90000000000000',
    priceEth: 0.00009,
    eurPerEth: 3000,
    timestamp: '2026-12-03T10:00:00.000Z',
    txHash: '0xabc',
    blockNumber: 123,
    fromAddress: BUYER_WALLET,
    toAddress: CONTRACT,
    contractAddress: CONTRACT,
    valueWei: '90000000000000',
    paymentWei: '90000000000000',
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
  });

  assert.equal(transaction.id, 'TX-000007');
  assert.equal(transaction.status, 'confirmed');
  assert.equal(transaction.authorization, 'buyer-wallet');
  assert.equal(transaction.deployment, 'current');
  assert.equal(transaction.sellerWallet, SELLER_WALLET);
  assert.equal(transaction.buyerWallet, BUYER_WALLET);
  assert.equal(transaction.recipientWallet, SELLER_WALLET);
  assert.equal(transaction.fromAddress, BUYER_WALLET);
  assert.equal(transaction.toAddress, CONTRACT);
  assert.equal(transaction.priceEth, 0.00009);
  assert.equal(transaction.gasPaidBy, 'buyer');
  assert.equal(transaction.senderMatchesBuyer, true);
  assert.equal(transaction.costEur, 0.27);
});

test('legacy history is separated and marked operator-signed', () => {
  const engine = engineFor('legacy');
  const transaction = engine.chainTransaction({
    transferId: 4,
    sellerChainId: 1,
    buyerChainId: 3,
    energyKwh: 2,
    costCents: 36,
    timestamp: '2026-12-01T10:00:00.000Z',
    txHash: '0xdef',
    blockNumber: 99,
    fromAddress: '0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF',
    contractAddress: '0x339F603E611f7085f12De695f80a568fdC716460',
    valueWei: '0',
    deployment: 'legacy',
    authorization: 'operator',
    sellerWallet: null,
    buyerWallet: null,
    senderMatchesSeller: false,
    verificationStatus: 'legacy',
    verificationErrors: [],
    verifiedAt: '2026-12-01T10:00:01.000Z',
    status: 'confirmed',
  });

  assert.equal(transaction.id, 'LEGACY-000004');
  assert.equal(transaction.deployment, 'legacy');
  assert.equal(transaction.authorization, 'operator');
  assert.equal(transaction.sellerWallet, null);
  assert.equal(transaction.buyerWallet, null);
  assert.equal(transaction.fromAddress, '0x6B3a67e9bc9C775f9d31eAc7bAF9fb001642f0aF');
  assert.equal(transaction.senderMatchesSeller, false);
});

test('pending and failed submissions never count as settled exchanges', () => {
  const engine = engineFor();
  const base = {
    transferId: null,
    energyKwh: 1,
    costEur: 0.18,
    timestamp: '2026-12-03T10:00:00.000Z',
    txHash: '0xaaa',
    blockNumber: null,
    deployment: 'current',
    authorization: 'buyer-wallet',
  };

  engine.addTransaction({ ...base, id: 'FAILED-000001', status: 'failed' });
  engine.addTransaction({
    ...base,
    id: 'PENDING-000001',
    status: 'pending',
    txHash: '0xbbb',
  });
  engine.recomputeTotals();
  assert.equal(engine.totalExchangedKwh, 0);
  assert.equal(engine.totalCostEur, 0);
  assert.equal(engine.lastExchangeAt, null);

  engine.addTransaction({
    ...base,
    id: 'TX-000001',
    status: 'confirmed',
    energyKwh: 2,
    costEur: 0.36,
    txHash: '0xccc',
  });
  engine.recomputeTotals();
  assert.equal(engine.totalExchangedKwh, 2);
  assert.equal(engine.totalCostEur, 0.36);
  assert.equal(engine.lastExchangeAt, '2026-12-03T10:00:00.000Z');
});

test('a submitted failure keeps its payment details and is not confirmed', () => {
  const engine = engineFor('connected');
  const match = deterministicMatch(engine);
  const buyer = engine.households.find((item) => item.id === 'H-02');

  const transaction = engine.recordSubmittedFailure(match, {
    submitted: true,
    txHash: '0xdead',
    pending: true,
    fromAddress: buyer.walletAddress,
    toAddress: CONTRACT,
    paymentWei: '120000000000000',
    priceEth: 0.00012,
    eurPerEth: 3000,
    error: 'Receipt timeout',
  });

  assert.equal(transaction.status, 'pending');
  assert.equal(transaction.authorization, 'buyer-wallet');
  assert.equal(transaction.paymentWei, '120000000000000');
  assert.equal(transaction.priceEth, 0.00012);
  assert.equal(transaction.gasPaidBy, 'buyer');
  assert.equal(engine.totalExchangedKwh, 0);
});

test('chainTransaction never promotes an unverified event to confirmed', () => {
  const engine = engineFor('connected');
  const base = {
    transferId: 12,
    sellerChainId: 1,
    buyerChainId: 2,
    energyKwh: 1,
    costCents: 18,
    timestamp: '2026-12-03T10:00:00.000Z',
    txHash: '0xabc',
    blockNumber: 123,
    deployment: 'current',
    authorization: 'buyer-wallet',
    senderMatchesBuyer: true,
    senderMatchesSeller: false,
  };

  const unverified = engine.chainTransaction({
    ...base,
    status: 'confirmed',
    verificationStatus: 'invalid',
    verificationErrors: ['The outer transaction value does not match.'],
  });
  assert.equal(unverified.status, 'unverified');
  assert.equal(unverified.verificationStatus, 'invalid');
  assert.deepEqual(unverified.verificationErrors, [
    'The outer transaction value does not match.',
  ]);

  const missingVerification = engine.chainTransaction({ ...base });
  assert.equal(missingVerification.status, 'pending');

  const verified = engine.chainTransaction({
    ...base,
    verificationStatus: 'verified',
    verificationErrors: [],
  });
  assert.equal(verified.status, 'confirmed');
});

test('a mined but unverified transaction is never counted as settled', () => {
  const engine = engineFor('connected');
  const match = deterministicMatch(engine);
  const buyer = engine.households.find((item) => item.id === 'H-02');

  const transaction = engine.recordSubmittedFailure(match, {
    submitted: true,
    txHash: '0xbad',
    unverified: true,
    verificationStatus: 'invalid',
    verificationErrors: ['The seller payment recipient is not registered.'],
    senderMatchesBuyer: true,
    fromAddress: buyer.walletAddress,
    toAddress: CONTRACT,
    paymentWei: '120000000000000',
    priceEth: 0.00012,
    eurPerEth: 3000,
    receiptStatus: 1,
    error: 'On-chain verification failed.',
  });

  assert.equal(transaction.status, 'unverified');
  assert.equal(transaction.verificationStatus, 'invalid');
  assert.deepEqual(transaction.verificationErrors, [
    'The seller payment recipient is not registered.',
  ]);
  assert.equal(engine.totalExchangedKwh, 0);
  assert.equal(engine.totalCostEur, 0);
});

test('duplicate hashes or execution keys are rejected by the ledger', () => {
  const engine = engineFor();
  const record = {
    id: 'TX-000001',
    transferId: 1,
    executionKey: 'SCN-000001:M-1',
    energyKwh: 1,
    costEur: 0.18,
    timestamp: '2026-12-03T10:00:00.000Z',
    txHash: '0xabc',
    blockNumber: 10,
    status: 'confirmed',
  };

  assert.equal(engine.addTransaction(record), true);
  assert.equal(
    engine.addTransaction({ ...record, id: 'TX-000002' }),
    false,
    'same hash must not be recorded twice',
  );
  assert.equal(
    engine.addTransaction({
      ...record,
      id: 'TX-000003',
      txHash: '0xdef',
    }),
    false,
    'same execution key must not be recorded twice',
  );
});
