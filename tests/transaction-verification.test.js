import assert from 'node:assert/strict';
import test from 'node:test';
import {
  quotedPriceWei,
  verifyContractExchange,
} from '../server/transaction-verification.js';

const CONTRACT = '0xc0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0';
const OTHER_CONTRACT = '0xdeaddeaddeaddeaddeaddeaddeaddeaddeaddead';
const RATE = 3000n * 10n ** 18n;
const UNIT = 10n ** 18n;

function walletFor(chainId) {
  return `0x${String(chainId).repeat(40).slice(0, 40)}`;
}

function makeHouseholds() {
  return [1, 2, 3, 4].map((chainId) => ({
    chainId,
    id: `H-${String(chainId).padStart(2, '0')}`,
    name: `Household ${chainId}`,
    walletAddress: walletFor(chainId),
    walletSignerAddress: walletFor(chainId),
  }));
}

function makeRegisteredWallets(households) {
  return Object.fromEntries(
    households.map((household) => [household.chainId, household.walletAddress]),
  );
}

function eventArgs(values) {
  return values;
}

/**
 * Build a complete, internally consistent exchange fixture. Every field is
 * derived from the supplied households/amount so the tests do not depend on
 * one particular buyer, seller, hash, block or price.
 */
function makeExchange({
  buyerChainId = 2,
  sellerChainId = 3,
  energyKwh = 0.3,
  costCents = 5,
  eurPerEth = RATE,
  blockNumber = 100,
  timestamp = 1_800_000_000,
  txHash = `0x${'ab'.repeat(32)}`,
  contractAddress = CONTRACT,
  households = makeHouseholds(),
  registeredWalletsById = null,
} = {}) {
  const buyer = households.find(
    (household) => household.chainId === buyerChainId,
  );
  const seller = households.find(
    (household) => household.chainId === sellerChainId,
  );
  const amount = BigInt(Math.round(Number(energyKwh) * 1e6)) * 10n ** 12n;
  const priceWei = quotedPriceWei(costCents, eurPerEth);

  return {
    buyer,
    seller,
    amount,
    priceWei,
    households,
    registeredWalletsById:
      registeredWalletsById ?? makeRegisteredWallets(households),
    transaction: {
      hash: txHash,
      from: buyer.walletAddress,
      to: contractAddress,
      value: priceWei,
      blockNumber,
    },
    receipt: {
      status: 1,
      transactionHash: txHash,
      from: buyer.walletAddress,
      to: contractAddress,
      blockNumber,
      logs: [],
    },
    block: { number: blockNumber, timestamp },
    transferEvent: {
      transactionHash: txHash,
      blockNumber,
      address: contractAddress,
      args: eventArgs({
        transferId: 1,
        sellerId: sellerChainId,
        buyerId: buyerChainId,
        amount,
        costCents,
        timestamp,
      }),
    },
    paymentEvent: {
      transactionHash: txHash,
      blockNumber,
      address: contractAddress,
      args: eventArgs({
        transferId: 1,
        sellerId: sellerChainId,
        buyerId: buyerChainId,
        amount,
        costCents,
        priceWei,
        eurPerEth,
        timestamp,
      }),
    },
    contractAddress,
  };
}

function verify(exchange, overrides = {}) {
  return verifyContractExchange({
    transaction: exchange.transaction,
    receipt: exchange.receipt,
    block: exchange.block,
    households: exchange.households,
    contractAddress: exchange.contractAddress,
    transferEvent: exchange.transferEvent,
    paymentEvent: exchange.paymentEvent,
    registeredWalletsById: exchange.registeredWalletsById,
    ...overrides,
  });
}

test('every household can buy from every other household with any amount', () => {
  const households = makeHouseholds();
  let index = 0;

  for (const buyerChainId of [1, 2, 3, 4]) {
    for (const sellerChainId of [1, 2, 3, 4]) {
      if (buyerChainId === sellerChainId) continue;

      index += 1;
      const energyKwh = 0.05 + index * 0.07;
      const costCents = 1 + index;
      const exchange = makeExchange({
        buyerChainId,
        sellerChainId,
        energyKwh,
        costCents,
        blockNumber: 200 + index,
        timestamp: 1_800_000_000 + index,
        txHash: `0x${index.toString(16).padStart(64, '0')}`,
        households,
      });
      const result = verify(exchange);

      assert.equal(result.status, 'verified', result.errors.join(' '));
      assert.equal(result.sellerChainId, sellerChainId);
      assert.equal(result.buyerChainId, buyerChainId);
      assert.equal(result.sellerWallet, walletFor(sellerChainId));
      assert.equal(result.buyerWallet, walletFor(buyerChainId));
      assert.equal(result.payerWallet, walletFor(buyerChainId));
      assert.equal(result.senderMatchesBuyer, true);
      assert.equal(result.senderMatchesSeller, false);
      assert.equal(result.toAddress, CONTRACT);
      assert.equal(result.blockNumber, 200 + index);
      assert.equal(result.txHash, exchange.transaction.hash);
      assert.ok(
        Math.abs(result.energyKwh - Number(energyKwh)) < 1e-9,
        `${result.energyKwh} should equal ${energyKwh}`,
      );
      assert.equal(result.priceWei, exchange.priceWei.toString());
      assert.equal(result.receiptStatus, 1);
    }
  }
});

test('the seller is derived from the contract event, not the outer recipient', () => {
  const exchange = makeExchange({ buyerChainId: 4, sellerChainId: 1 });
  const result = verify(exchange);

  assert.equal(result.status, 'verified', result.errors.join(' '));
  assert.equal(result.toAddress, CONTRACT);
  assert.notEqual(result.toAddress, result.sellerWallet);
  assert.equal(result.sellerWallet, walletFor(1));
  assert.equal(result.payerWallet, walletFor(4));
});

test('a sender that is not a registered household wallet is rejected', () => {
  const exchange = makeExchange();
  exchange.transaction = {
    ...exchange.transaction,
    from: '0x00000000000000000000000000000000000000ff',
  };
  exchange.receipt = {
    ...exchange.receipt,
    from: exchange.transaction.from,
  };

  const result = verify(exchange);
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /not a registered household wallet/i);
});

test('a transaction sent to a different contract is rejected', () => {
  const exchange = makeExchange();
  exchange.transaction = { ...exchange.transaction, to: OTHER_CONTRACT };
  exchange.receipt = { ...exchange.receipt, to: OTHER_CONTRACT };

  const result = verify(exchange);
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /not the configured SolarChain contract/i);
});

test('a failed receipt is rejected even when the events look correct', () => {
  const exchange = makeExchange();
  exchange.receipt = { ...exchange.receipt, status: 0 };

  const result = verify(exchange);
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /receipt status is not successful/i);
});

test('an incorrect payment amount is rejected', () => {
  const exchange = makeExchange();
  const wrongPrice = exchange.priceWei - 1n;
  exchange.paymentEvent = {
    ...exchange.paymentEvent,
    args: { ...exchange.paymentEvent.args, priceWei: wrongPrice },
  };

  const result = verify(exchange);
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /does not match the contract quote/i);
});

test('a transaction value that differs from the event payment is rejected', () => {
  const exchange = makeExchange();
  exchange.transaction = {
    ...exchange.transaction,
    value: exchange.priceWei + 1n,
  };

  const result = verify(exchange);
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /outer transaction value/i);
});

test('missing contract events are rejected', () => {
  const exchange = makeExchange();

  const noTransfer = verify(exchange, { transferEvent: null });
  assert.equal(noTransfer.status, 'invalid');
  assert.match(noTransfer.errors.join(' '), /EnergyTransferred.*missing/i);

  const noPayment = verify(exchange, { paymentEvent: null });
  assert.equal(noPayment.status, 'invalid');
  assert.match(noPayment.errors.join(' '), /EnergyPayment.*missing/i);
});

test('events from two different exchanges cannot be stitched together', () => {
  const first = makeExchange({ buyerChainId: 1, sellerChainId: 2 });
  const second = makeExchange({ buyerChainId: 3, sellerChainId: 4 });

  const result = verify(first, { paymentEvent: second.paymentEvent });
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /different household IDs/i);
});

test('missing transaction or receipt data stays pending, never confirmed', () => {
  const exchange = makeExchange();

  const noTransaction = verify(exchange, { transaction: null });
  assert.equal(noTransaction.status, 'pending');
  assert.equal(noTransaction.ok, false);

  const noReceipt = verify(exchange, { receipt: null });
  assert.equal(noReceipt.status, 'pending');
  assert.equal(noReceipt.ok, false);

  const neither = verify(exchange, { transaction: null, receipt: null });
  assert.equal(neither.status, 'pending');
  assert.equal(neither.ok, false);
});

test('an event timestamp that disagrees with the block is rejected', () => {
  const exchange = makeExchange({ timestamp: 1_800_000_000 });
  exchange.block = { ...exchange.block, timestamp: 1_800_000_100 };

  const result = verify(exchange);
  assert.equal(result.status, 'invalid');
  assert.match(result.errors.join(' '), /does not match block timestamp/i);
});

test('expected buyer, seller, amount and price must match the submission', () => {
  const exchange = makeExchange({
    buyerChainId: 2,
    sellerChainId: 3,
    energyKwh: 0.3,
    costCents: 5,
  });

  const wrongSeller = verify(exchange, {
    expected: { sellerChainId: 4 },
  });
  assert.equal(wrongSeller.status, 'invalid');
  assert.match(wrongSeller.errors.join(' '), /seller does not match/i);

  const wrongBuyer = verify(exchange, {
    expected: { buyerChainId: 1 },
  });
  assert.equal(wrongBuyer.status, 'invalid');
  assert.match(wrongBuyer.errors.join(' '), /buyer does not match/i);

  const wrongAmount = verify(exchange, {
    expected: { energyKwh: 0.31 },
  });
  assert.equal(wrongAmount.status, 'invalid');
  assert.match(wrongAmount.errors.join(' '), /energy amount does not match/i);

  const wrongPrice = verify(exchange, {
    expected: { priceWei: exchange.priceWei + 1n },
  });
  assert.equal(wrongPrice.status, 'invalid');
  assert.match(wrongPrice.errors.join(' '), /payment does not match/i);

  const wrongHash = verify(exchange, {
    expected: { txHash: `0x${'cd'.repeat(32)}` },
  });
  assert.equal(wrongHash.status, 'invalid');
  assert.match(wrongHash.errors.join(' '), /hash does not match/i);
});

test('the quote is recomputed from emitted billing data, not the current tariff', () => {
  assert.equal(quotedPriceWei(5, RATE), 16_666_666_666_666n);
  assert.equal(quotedPriceWei(1, RATE), 3_333_333_333_333n);
  assert.equal(quotedPriceWei(1, 10n ** 40n), 1n, 'minimum is one wei');
  assert.equal(quotedPriceWei(0, RATE), null);
  assert.equal(quotedPriceWei(5, 0n), null);

  const exchange = makeExchange({ costCents: 11, eurPerEth: 2_500n * UNIT });
  const result = verify(exchange);
  assert.equal(result.status, 'verified', result.errors.join(' '));
  assert.equal(result.priceWei, quotedPriceWei(11, 2_500n * UNIT).toString());
});

test('the real confirmed transaction verifies through the generic rules', () => {
  const buyerWallet = '0x3ea5B728C9A719b55839C119320A46b587cc7251';
  const sellerWallet = '0x6249502e1c540F6c9842BEC5E08cC8c45c3bfaBe';
  const contractAddress = '0xF581117B94704848944310b40791D20775E3f041';
  const txHash =
    '0x046b43135aff34258af0c1f99136c58ef7730e0a0ccb64b0b3b40f43a588a7ea';
  const timestamp = 1_796_266_428;
  const blockNumber = 12_260_546;
  const priceWei = 16_666_666_666_666n;
  const households = [
    {
      chainId: 1,
      name: 'Aurora House',
      walletAddress: walletFor(1),
    },
    {
      chainId: 2,
      name: 'Helios House',
      walletAddress: buyerWallet,
    },
    {
      chainId: 3,
      name: 'Cedar House',
      walletAddress: sellerWallet,
    },
    {
      chainId: 4,
      name: 'Meridian House',
      walletAddress: walletFor(4),
    },
  ];

  const result = verifyContractExchange({
    transaction: {
      hash: txHash,
      from: buyerWallet,
      to: contractAddress,
      value: priceWei,
      blockNumber,
    },
    receipt: {
      status: 1,
      transactionHash: txHash,
      from: buyerWallet,
      to: contractAddress,
      blockNumber,
    },
    block: { number: blockNumber, timestamp },
    households,
    contractAddress,
    transferEvent: {
      transactionHash: txHash,
      blockNumber,
      args: {
        transferId: 1,
        sellerId: 3,
        buyerId: 2,
        amount: 300_000_000_000_000_000n,
        costCents: 5,
        timestamp,
      },
    },
    paymentEvent: {
      transactionHash: txHash,
      blockNumber,
      args: {
        transferId: 1,
        sellerId: 3,
        buyerId: 2,
        amount: 300_000_000_000_000_000n,
        costCents: 5,
        priceWei,
        eurPerEth: RATE,
        timestamp,
      },
    },
    registeredWalletsById: {
      2: buyerWallet,
      3: sellerWallet,
    },
  });

  assert.equal(result.status, 'verified', result.errors.join(' '));
  assert.equal(result.buyerChainId, 2);
  assert.equal(result.sellerChainId, 3);
  assert.equal(result.buyerWallet, buyerWallet);
  assert.equal(result.sellerWallet, sellerWallet);
  assert.equal(result.payerWallet, buyerWallet);
  assert.equal(result.toAddress, contractAddress);
  assert.equal(result.senderMatchesBuyer, true);
  assert.equal(result.senderMatchesSeller, false);
  assert.equal(result.energyKwh, 0.3);
  assert.equal(result.costCents, 5);
  assert.equal(result.priceWei, priceWei.toString());
  assert.equal(result.blockNumber, blockNumber);
  assert.equal(
    result.timestamp,
    new Date(timestamp * 1000).toISOString(),
  );
});
