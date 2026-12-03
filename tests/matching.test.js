import assert from 'node:assert/strict';
import test from 'node:test';
import { MIN_TRANSFER_KWH, buildMatches } from '../server/matching.js';

function row(id, surplusKw, deficitKw, balanceKwh = 36, quotaKwh = 72) {
  return {
    id,
    chainId: Number(id.replace('H-0', '')),
    name: `Household ${id}`,
    surplusKw,
    deficitKw,
    tokenBalanceKwh: balanceKwh,
    quotaKwh,
  };
}

test('matches the largest surplus to the largest deficit once', () => {
  const matches = buildMatches(
    [
      row('H-01', 2, 0, 36),
      row('H-02', 1.6, 0, 36),
      row('H-03', 0, 1.2, 36),
      row('H-04', 0, 0.8, 36),
    ],
    { windowHours: 0.25, tariffEurPerKwh: 0.18, maxMatches: 3 },
  );

  assert.ok(matches.length > 0);
  assert.ok(matches.length <= 3);

  const sold = new Map();
  const bought = new Map();
  for (const match of matches) {
    assert.notEqual(match.sellerId, match.buyerId);
    assert.ok(match.energyKwh >= MIN_TRANSFER_KWH);
    sold.set(match.sellerId, (sold.get(match.sellerId) ?? 0) + match.energyKwh);
    bought.set(match.buyerId, (bought.get(match.buyerId) ?? 0) + match.energyKwh);
  }

  assert.ok((sold.get('H-01') ?? 0) <= 2 * 0.25 + 1e-9);
  assert.ok((sold.get('H-02') ?? 0) <= 1.6 * 0.25 + 1e-9);
  assert.ok((bought.get('H-03') ?? 0) <= 1.2 * 0.25 + 1e-9);
  assert.ok((bought.get('H-04') ?? 0) <= 0.8 * 0.25 + 1e-9);

  const ids = matches.map((match) => match.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('caps an offer by the seller token balance', () => {
  const matches = buildMatches(
    [row('H-01', 4, 0, 0.2), row('H-02', 0, 2)],
    { windowHours: 0.25, maxMatches: 3 },
  );

  assert.equal(matches.length, 1);
  assert.equal(matches[0].energyKwh, 0.2);
});

test('caps a purchase by buyer quota headroom', () => {
  const matches = buildMatches(
    [row('H-01', 4, 0, 36), row('H-02', 0, 2, 71.9, 72)],
    { windowHours: 0.25, maxMatches: 3 },
  );

  assert.equal(matches.length, 1);
  assert.equal(matches[0].energyKwh, 0.1);
});

test('ignores transfers below the minimum and missing balances', () => {
  const matches = buildMatches(
    [row('H-01', 0.2, 0, 36), row('H-02', 0, 0.2, 36)],
    { windowHours: 0.25, maxMatches: 3 },
  );
  assert.equal(matches.length, 0);

  const unavailable = buildMatches(
    [row('H-01', 4, 0, null), row('H-02', 0, 2, null)],
    { windowHours: 0.25, maxMatches: 3 },
  );
  assert.equal(unavailable.length, 0);
});

test('estimated billing uses the configured tariff with a one-cent floor', () => {
  const matches = buildMatches(
    [row('H-01', 4, 0), row('H-02', 0, 2)],
    { windowHours: 0.25, tariffEurPerKwh: 0.18, maxMatches: 3 },
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].energyKwh, 0.5);
  assert.equal(matches[0].estimatedCostEur, 0.09);

  const tiny = buildMatches(
    [row('H-01', 0.8, 0), row('H-02', 0, 0.4)],
    { windowHours: 0.25, tariffEurPerKwh: 0.01, maxMatches: 3 },
  );
  assert.equal(tiny[0].estimatedCostEur, 0.01);
});
