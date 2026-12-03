import { Wallet, formatEther, isAddress } from 'ethers';

function sameAddress(a, b) {
  return Boolean(a && b) && String(a).toLowerCase() === String(b).toLowerCase();
}

/**
 * Cross-checks the configured signing addresses against the wallets registered
 * on-chain. The contract mapping is authoritative; a mismatch is a hard error,
 * never a reason to fall back to another signer.
 */
export function validateHouseholdRegistrations(entries, registeredById) {
  const errors = [];

  for (const [chainId, entry] of entries) {
    const registered = registeredById?.[chainId] ?? null;

    if (!registered || !isAddress(registered) || /^0x0{40}$/i.test(registered)) {
      errors.push(
        `Household ${entry.id} (chain ${chainId}) has no wallet registered on the contract.`,
      );
      continue;
    }

    if (!sameAddress(registered, entry.address)) {
      errors.push(
        `Household ${entry.id} (chain ${chainId}) is registered as ${registered} on-chain, but ${entry.walletEnv} derives ${entry.address}.`,
      );
    }
  }

  return errors;
}

/**
 * Owns the four independent household signers.
 *
 * - one ethers Wallet per household, all connected to the same Sepolia provider;
 * - independent pending nonces, so one household can never consume another's;
 * - per-wallet gas balance checks before submission;
 * - no administrator/operator signer is ever used for an energy transfer.
 *
 * Private keys only live in this server-side object. `getStatuses()` returns
 * public addresses and gas balances, never credentials.
 */
export class HouseholdWalletManager {
  constructor({ households, provider }) {
    this.households = households;
    this.provider = provider;
    this.entries = new Map();
    this.errors = [];
    this.ready = false;
  }

  load() {
    this.entries.clear();
    this.errors = [];

    const seenAddresses = new Map();

    for (const household of this.households) {
      const chainId = household.chainId;
      const expectedAddress = household.address || '';
      const privateKey = household.privateKey || '';

      if (!privateKey) {
        this.errors.push(
          `Missing ${household.walletEnv} for household ${household.id} (${household.name}).`,
        );
        continue;
      }

      let wallet;
      try {
        wallet = new Wallet(privateKey);
      } catch {
        this.errors.push(
          `${household.walletEnv} is not a valid private key for household ${household.id}.`,
        );
        continue;
      }

      if (expectedAddress) {
        if (!isAddress(expectedAddress)) {
          this.errors.push(
            `${household.walletAddressEnv} is not a valid Ethereum address for household ${household.id}.`,
          );
          continue;
        }

        if (!sameAddress(wallet.address, expectedAddress)) {
          this.errors.push(
            `${household.walletEnv} derives ${wallet.address}, but ${household.walletAddressEnv} is ${expectedAddress} for household ${household.id}.`,
          );
          continue;
        }
      }

      const duplicate = seenAddresses.get(wallet.address.toLowerCase());
      if (duplicate) {
        this.errors.push(
          `Households ${duplicate} and ${household.id} use the same signing wallet ${wallet.address}. Each household needs an independent wallet.`,
        );
        continue;
      }
      seenAddresses.set(wallet.address.toLowerCase(), household.id);

      this.entries.set(chainId, {
        chainId,
        id: household.id,
        name: household.name,
        walletEnv: household.walletEnv,
        walletAddressEnv: household.walletAddressEnv,
        address: wallet.address,
        expectedAddress: expectedAddress || wallet.address,
        signer: wallet.connect(this.provider),
        nextNonce: null,
        gasBalanceWei: null,
        gasCheckedAt: null,
        gasError: null,
      });
    }

    this.ready = this.errors.length === 0 && this.entries.size === this.households.length;
    return this.ready;
  }

  getEntry(householdId) {
    const chainId = Number(householdId);
    const entry = this.entries.get(chainId);

    if (!entry) {
      throw new Error(
        `No signing wallet is configured for household chain ID ${chainId}. Check the HOUSEHOLD_${chainId}_PRIVATE_KEY environment variable.`,
      );
    }

    return entry;
  }

  getSignerForHousehold(householdId) {
    return this.getEntry(householdId).signer;
  }

  async getNonce(householdId) {
    const entry = this.getEntry(householdId);

    if (entry.nextNonce == null) {
      entry.nextNonce = await this.provider.getTransactionCount(
        entry.address,
        'pending',
      );
    }

    return entry.nextNonce;
  }

  /**
   * Latest is the next nonce that has not been mined; pending includes the
   * mempool. A gap between them means this wallet already has an outstanding
   * transaction, so signing another purchase would collide with it.
   */
  async getNonceState(householdId) {
    const entry = this.getEntry(householdId);
    const [latest, pending] = await Promise.all([
      this.provider.getTransactionCount(entry.address, 'latest'),
      this.provider.getTransactionCount(entry.address, 'pending'),
    ]);

    entry.nextNonce = pending;
    return { latest, pending };
  }

  consumeNonce(householdId) {
    const entry = this.getEntry(householdId);
    entry.nextNonce = (entry.nextNonce ?? 0) + 1;
    return entry.nextNonce;
  }

  async refreshNonce(householdId) {
    const entry = this.getEntry(householdId);
    entry.nextNonce = await this.provider.getTransactionCount(
      entry.address,
      'pending',
    );
    return entry.nextNonce;
  }

  async refreshGasBalances() {
    await Promise.all(
      [...this.entries.values()].map(async (entry) => {
        try {
          const balance = await this.provider.getBalance(entry.address);
          entry.gasBalanceWei = balance;
          entry.gasCheckedAt = new Date().toISOString();
          entry.gasError = null;
        } catch (error) {
          entry.gasBalanceWei = null;
          entry.gasCheckedAt = new Date().toISOString();
          entry.gasError = error?.shortMessage || error?.message || 'Gas balance unavailable.';
        }
      }),
    );
  }

  async assertGasReady(householdId, gasLimit, feeData, valueWei = 0n) {
    return this.assertFundsReady(householdId, valueWei, gasLimit, feeData);
  }

  /**
   * A buyer pays both the energy price and the gas. The check happens before
   * a transaction is signed, so an underfunded wallet never consumes a nonce.
   */
  async assertFundsReady(householdId, valueWei, gasLimit, feeData) {
    const entry = this.getEntry(householdId);
    const gasPrice = feeData?.maxFeePerGas ?? feeData?.gasPrice ?? 0n;

    if (gasPrice <= 0n) {
      throw new Error(
        `Could not read the current Sepolia gas price for ${entry.name}. No transaction was submitted.`,
      );
    }

    const paymentWei = BigInt(valueWei ?? 0);
    const gasWei = gasLimit * gasPrice;
    const requiredWei = paymentWei + gasWei;
    const balanceWei = await this.provider.getBalance(entry.address);

    entry.gasBalanceWei = balanceWei;
    entry.gasCheckedAt = new Date().toISOString();

    if (balanceWei < requiredWei) {
      const reason =
        paymentWei > 0n
          ? `this purchase needs about ${formatEther(paymentWei)} ETH plus about ${formatEther(gasWei)} ETH gas`
          : `this transaction needs about ${formatEther(gasWei)} ETH gas`;

      throw new Error(
        `${entry.name} (${entry.address}) does not have enough SepoliaETH. Balance: ${formatEther(balanceWei)} ETH; ${reason}. Fund ${entry.name}'s wallet and retry.`,
      );
    }

    return {
      balanceWei,
      requiredWei,
      paymentWei,
      gasWei,
      gasPriceWei: gasPrice,
    };
  }

  getStatus(householdId) {
    const entry = this.entries.get(Number(householdId));
    if (!entry) return null;

    return {
      householdId: entry.id,
      chainId: entry.chainId,
      name: entry.name,
      address: entry.address,
      expectedAddress: entry.expectedAddress,
      signerConfigured: true,
      gasBalanceEth:
        entry.gasBalanceWei == null ? null : Number(formatEther(entry.gasBalanceWei)),
      ethBalanceEth:
        entry.gasBalanceWei == null ? null : Number(formatEther(entry.gasBalanceWei)),
      gasCheckedAt: entry.gasCheckedAt,
      gasReady: entry.gasBalanceWei == null ? null : entry.gasBalanceWei > 0n,
      nonce: entry.nextNonce,
    };
  }

  getStatuses() {
    return [...this.entries.values()]
      .sort((a, b) => a.chainId - b.chainId)
      .map((entry) => this.getStatus(entry.chainId));
  }
}

export function createHouseholdWalletManager({ households, provider }) {
  return new HouseholdWalletManager({ households, provider });
}
