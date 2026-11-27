export const MIN_TRANSFER_KWH = 0.1;
const MAX_MATCHES = 3;

function roundDownToHundredth(value) {
  return Math.floor(value * 100 + 1e-9) / 100;
}

function roundToHundredth(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Billing is informational only. A positive transfer always shows at least
 * one cent so a valid small transfer never renders as €0.00 after rounding.
 */
function estimatedCost(energyKwh, tariffEurPerKwh) {
  if (!(energyKwh > 0) || !(tariffEurPerKwh > 0)) return null;
  return Math.max(0.01, roundToHundredth(energyKwh * tariffEurPerKwh));
}

/**
 * Greedy matching of available surplus to open deficit.
 *
 * Rules:
 *  - a seller can offer at most `surplusKw × windowHours` per window;
 *  - the offer is capped by the seller's on-ledger token balance;
 *  - a buyer needs at most `deficitKw × windowHours` per window;
 *  - the purchase is capped by the buyer's remaining quota headroom;
 *  - every allocation is consumed once, so the same energy can never be
 *    matched twice in a scenario;
 *  - the largest surplus is allocated to the largest deficit first.
 *
 * Returns a preview or the exact list of transfers to execute.
 */
export function buildMatches(households, options = {}) {
  const windowHours = options.windowHours ?? 0.25;
  const tariffEurPerKwh = options.tariffEurPerKwh ?? 0;
  const maxMatches = options.maxMatches ?? MAX_MATCHES;

  if (households.some((household) => household.tokenBalanceKwh == null)) {
    return [];
  }

  const sellers = households
    .filter((household) => household.surplusKw > 0.05)
    .map((household) => {
      const intervalSurplus = household.surplusKw * windowHours;
      const available = Math.min(intervalSurplus, household.tokenBalanceKwh);
      return { household, remainingKwh: roundDownToHundredth(available) };
    })
    .filter((seller) => seller.remainingKwh >= MIN_TRANSFER_KWH)
    .sort((a, b) => b.remainingKwh - a.remainingKwh);

  const buyers = households
    .filter((household) => household.deficitKw > 0.05)
    .map((household) => {
      const intervalNeed = household.deficitKw * windowHours;
      const quotaHeadroom = Math.max(
        0,
        household.quotaKwh - household.tokenBalanceKwh,
      );
      const needed = Math.min(intervalNeed, quotaHeadroom);
      return { household, remainingKwh: roundDownToHundredth(needed) };
    })
    .filter((buyer) => buyer.remainingKwh >= MIN_TRANSFER_KWH)
    .sort((a, b) => b.remainingKwh - a.remainingKwh);

  const matches = [];

  for (const seller of sellers) {
    if (seller.remainingKwh < MIN_TRANSFER_KWH) continue;

    for (const buyer of buyers) {
      if (matches.length >= maxMatches) return matches;
      if (buyer.remainingKwh < MIN_TRANSFER_KWH) continue;

      const energyKwh = roundDownToHundredth(
        Math.min(seller.remainingKwh, buyer.remainingKwh),
      );

      if (energyKwh < MIN_TRANSFER_KWH) continue;

      seller.remainingKwh = roundToHundredth(seller.remainingKwh - energyKwh);
      buyer.remainingKwh = roundToHundredth(buyer.remainingKwh - energyKwh);

      matches.push({
        id: `M-${matches.length + 1}`,
        sellerId: seller.household.id,
        sellerChainId: seller.household.chainId,
        sellerName: seller.household.name,
        buyerId: buyer.household.id,
        buyerChainId: buyer.household.chainId,
        buyerName: buyer.household.name,
        energyKwh,
        estimatedCostEur: estimatedCost(energyKwh, tariffEurPerKwh),
        status: 'queued',
      });

      if (seller.remainingKwh < MIN_TRANSFER_KWH) break;
    }
  }

  return matches;
}
