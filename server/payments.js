import { formatEther, formatUnits, parseUnits } from 'ethers';

const UNIT = 10n ** 18n;
const WEI_PER_ETH = 10n ** 18n;

export function eurPerEthToScaled(rate) {
  const value = Number(rate);
  if (!Number.isFinite(value) || value <= 0) return null;
  return parseUnits(String(value), 18);
}

export function scaledRateToEur(rate) {
  return Number(formatUnits(BigInt(rate), 18));
}

/**
 * Mirrors SolarChainEnergy.quoteEnergy exactly.
 *
 * costCents = round(energyKwh * tariffCentsPerKWh)
 * priceWei  = costCents * 1e36 / (100 * eurPerEthScaled)
 *
 * `eurPerEthScaled` uses 18 decimals (1 ETH = 3000 EUR => 3000e18).
 * The contract never assumes 1 EUR = 1 ETH; the rate is explicit and
 * configurable on-chain.
 */
export function quotePayment(
  energyKwh,
  { tariffCentsPerKWh, eurPerEthScaled } = {},
) {
  const energy = Number(energyKwh);
  const tariff = Number(tariffCentsPerKWh);

  if (!(energy > 0) || !(tariff > 0) || eurPerEthScaled == null) return null;

  let rate;
  try {
    rate = BigInt(eurPerEthScaled);
  } catch {
    return null;
  }
  if (rate <= 0n) return null;

  const amount = parseUnits(energy.toFixed(2), 18);
  const tariffScaled = BigInt(Math.round(tariff));

  let costCents = (amount * tariffScaled + UNIT / 2n) / UNIT;
  if (costCents === 0n) costCents = 1n;

  let priceWei = (costCents * 10n ** 36n) / (100n * rate);
  if (priceWei === 0n) priceWei = 1n;

  return {
    amountWei: amount.toString(),
    costCents: Number(costCents),
    priceWei: priceWei.toString(),
    priceEth: Number(formatEther(priceWei)),
    eurPerEth: scaledRateToEur(rate),
    tariffCentsPerKWh: Number(tariffScaled),
    gasPaidBy: 'buyer',
    paymentRecipient: 'seller',
  };
}

export function priceEthFromWei(valueWei) {
  if (valueWei == null || valueWei === '') return null;
  try {
    return Number(formatEther(BigInt(valueWei)));
  } catch {
    return null;
  }
}

export function formatPriceEth(value, digits = 6) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const number = Number(value);
  if (number === 0) return '0 ETH';
  if (number < 10 ** -digits) return `<0.${'0'.repeat(digits - 1)}1 ETH`;
  return `${number.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '')} ETH`;
}

export { WEI_PER_ETH };
