import fs from 'node:fs';
import path from 'node:path';
import { HOUSEHOLD_DEFINITIONS } from './households.js';

/**
 * Minimal .env loader (no extra dependency).
 * Existing process.env values always take precedence.
 */
export function loadEnvFile(filePath = path.join(process.cwd(), '.env')) {
  if (!fs.existsSync(filePath)) return;

  const content = fs.readFileSync(filePath, 'utf8');

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const equalsIndex = line.indexOf('=');
    if (equalsIndex === -1) continue;

    const key = line.slice(0, equalsIndex).trim();
    let value = line.slice(equalsIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function numberFromValue(raw, fallback) {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function numberFromEnv(name, fallback) {
  return numberFromValue(process.env[name], fallback);
}

function executionModeFromEnv() {
  const raw = (process.env.EXECUTION_MODE || 'manual').trim().toLowerCase();
  return raw === 'automatic' || raw === 'auto' ? 'automatic' : 'manual';
}

function householdChainConfig() {
  return HOUSEHOLD_DEFINITIONS.map((definition) => ({
    id: definition.id,
    chainId: definition.chainId,
    name: definition.name,
    walletEnv: definition.walletEnv,
    walletAddressEnv: definition.walletAddressEnv,
    defaultWalletAddress: definition.defaultWalletAddress,
    exposedWalletAddress: definition.exposedWalletAddress ?? null,
    walletNote: definition.walletNote ?? null,
    privateKey: (process.env[definition.walletEnv] || '').trim(),
    address:
      (process.env[definition.walletAddressEnv] || '').trim() ||
      definition.defaultWalletAddress ||
      '',
  }));
}

export function getConfig() {
  // A scenario covers a fixed energy window. There are no tick or settlement
  // intervals: readings and exchanges happen only through explicit actions.
  const windowHours = Math.max(
    0.01,
    numberFromValue(
      process.env.SCENARIO_WINDOW_HOURS ?? process.env.SETTLEMENT_WINDOW_HOURS,
      0.25,
    ),
  );

  const tariff = numberFromEnv('TARIFF_EUR_PER_KWH', 0.18);
  const eurPerEth = numberFromEnv('EUR_PER_ETH', 3000);

  return {
    port: numberFromEnv('PORT', 3000),
    windowHours,
    tariffEurPerKwh: tariff > 0 ? tariff : 0,
    eurPerEth: eurPerEth > 0 ? eurPerEth : 0,
    initialBalanceKwh: 36,
    quotaKwh: 72,
    executionMode: executionModeFromEnv(),
    chain: {
      rpcUrl: (process.env.RPC_URL || '').trim(),
      contractAddress: (process.env.CONTRACT_ADDRESS || '').trim(),
      adminAddress: (process.env.ADMIN_ADDRESS || '').trim(),
      explorerUrl: (process.env.EXPLORER_URL || '').trim().replace(/\/+$/, ''),
      fromBlock: Math.max(0, Math.floor(numberFromEnv('CHAIN_FROM_BLOCK', 0))),
      expectedChainId: Math.max(
        0,
        Math.floor(numberFromEnv('EXPECTED_CHAIN_ID', 11155111)),
      ),
      eurPerEth: eurPerEth > 0 ? eurPerEth : 0,
      legacyContractAddress: (process.env.LEGACY_CONTRACT_ADDRESS || '').trim(),
      legacyFromBlock: Math.max(
        0,
        Math.floor(numberFromEnv('LEGACY_CHAIN_FROM_BLOCK', 0)),
      ),
      households: householdChainConfig(),
    },
  };
}
