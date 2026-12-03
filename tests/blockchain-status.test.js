import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockchainService } from '../server/blockchain.js';

function serviceFor(chainOverrides = {}) {
  return new BlockchainService({
    windowHours: 0.25,
    tariffEurPerKwh: 0.18,
    eurPerEth: 3000,
    chain: {
      rpcUrl: '',
      contractAddress: '',
      adminAddress: '',
      explorerUrl: 'https://sepolia.etherscan.io',
      fromBlock: 0,
      expectedChainId: 11155111,
      eurPerEth: 3000,
      legacyContractAddress: '',
      legacyFromBlock: 0,
      households: [],
      ...chainOverrides,
    },
  });
}

test('no configured chain is honestly reported as simulation, not connected', async () => {
  const service = serviceFor();
  await service.init();

  const status = service.getStatus();
  assert.equal(status.mode, 'simulation');
  assert.equal(status.connected, false);
  assert.equal(status.status, 'simulation');
  assert.match(status.message, /local simulation ledger/i);
});

test('missing CONTRACT_ADDRESS is config-incomplete and blocks execution', async () => {
  const service = serviceFor({ rpcUrl: 'https://sepolia.invalid.example' });
  await service.init();

  const status = service.getStatus();
  assert.equal(status.mode, 'error');
  assert.equal(status.connected, false);
  assert.equal(status.status, 'config-incomplete');
  assert.match(status.reason, /CONTRACT_ADDRESS/);
});

test('an invalid contract address is rejected before any network call', async () => {
  const service = serviceFor({
    rpcUrl: 'https://sepolia.invalid.example',
    contractAddress: 'not-an-address',
  });
  await service.init();

  const status = service.getStatus();
  assert.equal(status.mode, 'error');
  assert.equal(status.status, 'config-invalid');
  assert.match(status.reason, /valid Ethereum address/);
});
