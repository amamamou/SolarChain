import assert from 'node:assert/strict';
import test from 'node:test';
import {
  eurPerEthToScaled,
  quotePayment,
  scaledRateToEur,
} from '../server/payments.js';

const RATE_3000 = eurPerEthToScaled(3000);

test('2 kWh at €0.18/kWh costs €0.36 and is converted with the configured rate', () => {
  const quote = quotePayment(2, {
    tariffCentsPerKWh: 18,
    eurPerEthScaled: RATE_3000,
  });

  assert.ok(quote);
  assert.equal(quote.costCents, 36);
  assert.equal(quote.priceWei, '120000000000000');
  assert.equal(quote.priceEth, 0.00012);
  assert.equal(quote.eurPerEth, 3000);
  assert.equal(quote.gasPaidBy, 'buyer');
  assert.equal(quote.paymentRecipient, 'seller');
});

test('the EUR/ETH rate is explicit and never assumed to be 1:1', () => {
  const at1500 = quotePayment(2, {
    tariffCentsPerKWh: 18,
    eurPerEthScaled: eurPerEthToScaled(1500),
  });
  const at3000 = quotePayment(2, {
    tariffCentsPerKWh: 18,
    eurPerEthScaled: RATE_3000,
  });

  assert.equal(at1500.costCents, 36);
  assert.equal(at1500.priceWei, '240000000000000');
  assert.equal(at3000.priceWei, '120000000000000');
  assert.equal(
    BigInt(at1500.priceWei),
    BigInt(at3000.priceWei) * 2n,
  );
});

test('the minimum transfer is priced with at least one cent', () => {
  const quote = quotePayment(0.1, {
    tariffCentsPerKWh: 18,
    eurPerEthScaled: RATE_3000,
  });

  assert.equal(quote.costCents, 2);
  assert.ok(BigInt(quote.priceWei) > 0n);
});

test('invalid or missing rates produce no quote', () => {
  assert.equal(eurPerEthToScaled(0), null);
  assert.equal(eurPerEthToScaled(-1), null);
  assert.equal(eurPerEthToScaled('not-a-number'), null);

  assert.equal(
    quotePayment(2, { tariffCentsPerKWh: 18, eurPerEthScaled: null }),
    null,
  );
  assert.equal(
    quotePayment(0, { tariffCentsPerKWh: 18, eurPerEthScaled: RATE_3000 }),
    null,
  );
});

test('the scaled rate round-trips', () => {
  assert.equal(scaledRateToEur(RATE_3000), 3000);
  assert.equal(scaledRateToEur(0n), 0);
});
