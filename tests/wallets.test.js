import assert from 'node:assert/strict';
import test from 'node:test';
import { Wallet } from 'ethers';
import {
  HouseholdWalletManager,
  validateHouseholdRegistrations,
} from '../server/household-wallets.js';

const provider = {
  getTransactionCount: async () => 0,
  getBalance: async () => 10n ** 18n,
  getFeeData: async () => ({ maxFeePerGas: 30n * 10n ** 9n }),
};

function household(chainId, wallet, overrides = {}) {
  return {
    id: `H-0${chainId}`,
    chainId,
    name: `Household ${chainId}`,
    walletEnv: `HOUSEHOLD_${chainId}_PRIVATE_KEY`,
    walletAddressEnv: `HOUSEHOLD_${chainId}_ADDRESS`,
    privateKey: wallet?.privateKey ?? '',
    address: wallet?.address ?? '',
    ...overrides,
  };
}

function fourWallets() {
  return [1, 2, 3, 4].map(() => Wallet.createRandom());
}

test('loads four independent signers and selects the buyer dynamically', () => {
  const wallets = fourWallets();
  const manager = new HouseholdWalletManager({
    households: wallets.map((wallet, index) => household(index + 1, wallet)),
    provider,
  });

  assert.equal(manager.load(), true);
  assert.equal(manager.entries.size, 4);

  for (let chainId = 1; chainId <= 4; chainId += 1) {
    const signer = manager.getSignerForHousehold(chainId);
    assert.equal(signer.address, wallets[chainId - 1].address);
    assert.equal(signer.provider, provider);
  }

  assert.notEqual(
    manager.getSignerForHousehold(1).address,
    manager.getSignerForHousehold(2).address,
  );
});

test('rejects duplicate signing wallets', () => {
  const wallets = fourWallets();
  wallets[2] = wallets[1];
  const manager = new HouseholdWalletManager({
    households: wallets.map((wallet, index) => household(index + 1, wallet)),
    provider,
  });

  assert.equal(manager.load(), false);
  assert.match(manager.errors.join(' '), /same signing wallet/i);
});

test('rejects a key that does not derive the configured address', () => {
  const wallets = fourWallets();
  const manager = new HouseholdWalletManager({
    households: [
      household(1, wallets[0], { address: wallets[1].address }),
      household(2, wallets[1]),
      household(3, wallets[2]),
      household(4, wallets[3]),
    ],
    provider,
  });

  assert.equal(manager.load(), false);
  assert.match(manager.errors.join(' '), /derives .* but .* is/i);
});

test('missing keys are reported and never replaced by a global operator', () => {
  const wallets = fourWallets();
  const manager = new HouseholdWalletManager({
    households: [
      household(1, wallets[0]),
      household(2, null),
      household(3, wallets[2]),
      household(4, wallets[3]),
    ],
    provider,
  });

  assert.equal(manager.load(), false);
  assert.match(manager.errors.join(' '), /Missing HOUSEHOLD_2_PRIVATE_KEY/);
  assert.throws(() => manager.getSignerForHousehold(2), /No signing wallet/);
});

test('on-chain registrations must match every configured signer', () => {
  const wallets = fourWallets();
  const manager = new HouseholdWalletManager({
    households: wallets.map((wallet, index) => household(index + 1, wallet)),
    provider,
  });
  assert.equal(manager.load(), true);

  const registered = Object.fromEntries(
    wallets.map((wallet, index) => [index + 1, wallet.address]),
  );
  assert.deepEqual(
    validateHouseholdRegistrations(manager.entries, registered),
    [],
  );

  registered[3] = wallets[0].address;
  const errors = validateHouseholdRegistrations(manager.entries, registered);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /registered as/i);
});

test('unregistered or zero-address households are rejected', () => {
  const wallets = fourWallets();
  const manager = new HouseholdWalletManager({
    households: wallets.map((wallet, index) => household(index + 1, wallet)),
    provider,
  });
  manager.load();

  const registered = Object.fromEntries(
    wallets.map((wallet, index) => [index + 1, wallet.address]),
  );
  registered[4] = '0x0000000000000000000000000000000000000000';
  delete registered[2];

  const errors = validateHouseholdRegistrations(manager.entries, registered);
  assert.equal(errors.length, 2);
  assert.match(errors.join(' '), /has no wallet registered/i);
});

test('nonces are tracked per household wallet', async () => {
  const wallets = fourWallets();
  const counts = {
    [wallets[0].address.toLowerCase()]: 5,
    [wallets[1].address.toLowerCase()]: 9,
  };
  const nonceProvider = {
    ...provider,
    getTransactionCount: async (address) =>
      counts[String(address).toLowerCase()] ?? 0,
  };
  const manager = new HouseholdWalletManager({
    households: wallets.map((wallet, index) => household(index + 1, wallet)),
    provider: nonceProvider,
  });
  manager.load();

  assert.equal(await manager.getNonce(1), 5);
  assert.equal(await manager.getNonce(2), 9);

  manager.consumeNonce(1);
  assert.equal(manager.getStatus(1).nonce, 6);
  assert.equal(manager.getStatus(2).nonce, 9);
});

test('an adequately funded buyer can pass assertFundsReady', async () => {
  const wallet = Wallet.createRandom();
  const manager = new HouseholdWalletManager({
    households: [household(1, wallet)],
    provider: { ...provider, getBalance: async () => 130n * 10n ** 18n },
  });
  manager.load();

  const feeData = { maxFeePerGas: 30n * 10n ** 9n };

  const ready = await manager.assertFundsReady(
    1,
    120_000_000_000_000n,
    5_000n,
    feeData,
  );
  assert.equal(ready.paymentWei, 120_000_000_000_000n);
  assert.equal(ready.gasWei, 150_000_000_000_000n);
  assert.equal(ready.balanceWei, 130n * 10n ** 18n);
  assert.equal(ready.gasPriceWei, 30n * 10n ** 9n);
});

test('an underfunded purchase fails before a nonce is consumed', async () => {
  const wallet = Wallet.createRandom();
  const manager = new HouseholdWalletManager({
    households: [household(1, wallet)],
    provider: { ...provider, getBalance: async () => 10n ** 12n },
  });
  manager.load();

  await assert.rejects(
    () =>
      manager.assertFundsReady(
        1,
        120_000_000_000_000n,
        100_000n,
        { maxFeePerGas: 30n * 10n ** 9n },
      ),
    /purchase needs about .* ETH plus about .* ETH gas/,
  );

  assert.equal(manager.getStatus(1).nonce, null);
});
