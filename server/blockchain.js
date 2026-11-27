import fs from 'node:fs';
import {
  Contract,
  JsonRpcProvider,
  Wallet,
  formatUnits,
  isAddress,
  parseUnits,
} from 'ethers';

const ABI = JSON.parse(
  fs.readFileSync(
    new URL('../contracts/SolarChainEnergy.abi.json', import.meta.url),
    'utf8',
  ),
);

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function errorMessage(error) {
  // ethers v6 wraps RPC failures in a generic "could not coalesce error";
  // the useful reason is nested one level deeper (or in `info`).
  const message =
    error?.error?.message ||
    error?.info?.error?.message ||
    error?.reason ||
    error?.shortMessage ||
    error?.message ||
    'Unknown blockchain error';

  return String(message).slice(0, 300);
}

function isNonceError(error) {
  const text = [
    error?.error?.message,
    error?.info?.error?.message,
    error?.reason,
    error?.message,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return (
    text.includes('nonce') ||
    text.includes('already known') ||
    text.includes('replacement transaction underpriced')
  );
}

/**
 * Thin adapter around the SolarChainEnergy contract.
 *
 * It owns no simulation logic: it validates the connection, executes the
 * transfers requested by the engine, and exposes contract events as the
 * authoritative transaction history.
 */
export class BlockchainService {
  constructor(config) {
    this.config = config;
    this.mode = 'simulation';
    this.configured = false;
    this.provider = null;
    this.wallet = null;
    this.contract = null;
    this.network = null;
    this.chainId = null;
    this.contractAddress = null;
    this.operatorAddress = null;
    this.tariffCents = null;
    this.transferCount = 0;
    this.nextNonce = null;
    this.lastError = null;
    this.history = [];
    this.households = [];
  }

  async init() {
    const { rpcUrl, contractAddress, operatorPrivateKey } = this.config.chain;
    const values = [rpcUrl, contractAddress, operatorPrivateKey];
    const configuredCount = values.filter(Boolean).length;

    if (configuredCount === 0) {
      this.mode = 'simulation';
      this.configured = false;
      this.lastError = null;
      return;
    }

    this.configured = true;

    const missing = [];
    if (!rpcUrl) missing.push('RPC_URL');
    if (!contractAddress) missing.push('CONTRACT_ADDRESS');
    if (!operatorPrivateKey) missing.push('OPERATOR_PRIVATE_KEY');

    if (missing.length > 0) {
      this.mode = 'error';
      this.lastError = `Incomplete blockchain configuration. Missing: ${missing.join(', ')}.`;
      return;
    }

    if (!isAddress(contractAddress)) {
      this.mode = 'error';
      this.lastError = 'CONTRACT_ADDRESS is not a valid Ethereum address.';
      return;
    }

    try {
      this.provider = new JsonRpcProvider(rpcUrl);
      this.wallet = new Wallet(operatorPrivateKey, this.provider);
      this.operatorAddress = this.wallet.address;
      this.nextNonce = await withTimeout(
        this.provider.getTransactionCount(this.operatorAddress, 'pending'),
        8000,
        'Could not read the operator nonce.',
      );

      const network = await withTimeout(
        this.provider.getNetwork(),
        8000,
        'RPC connection timed out.',
      );
      this.network = network.name === 'unknown' ? 'Ethereum' : network.name;
      this.chainId = Number(network.chainId);
      this.contractAddress = contractAddress;

      const code = await withTimeout(
        this.provider.getCode(contractAddress),
        8000,
        'Could not read the contract bytecode.',
      );

      if (!code || code === '0x') {
        throw new Error(
          'No contract bytecode found at CONTRACT_ADDRESS. Deploy the contract first.',
        );
      }

      this.contract = new Contract(contractAddress, ABI, this.wallet);

      const [owner, householdCount, tariffCents, transferCount] =
        await Promise.all([
          this.contract.owner(),
          this.contract.householdCount(),
          this.contract.tariffCentsPerKWh(),
          this.contract.transferCount(),
        ]);

      if (String(owner).toLowerCase() !== this.operatorAddress.toLowerCase()) {
        throw new Error(
          'OPERATOR_PRIVATE_KEY does not belong to the contract owner. Use the deployer account.',
        );
      }

      if (Number(householdCount) !== 4) {
        throw new Error(
          `The contract reports ${Number(householdCount)} households; exactly 4 are required.`,
        );
      }

      this.tariffCents = Number(tariffCents);
      this.transferCount = Number(transferCount);
      this.households = await this.readHouseholds();
      this.history = await this.loadHistory();

      this.mode = 'connected';
      this.lastError = null;
    } catch (error) {
      this.mode = 'error';
      this.lastError = errorMessage(error);
    }
  }

  async loadHistory() {
    const events = await this.contract.queryFilter(
      this.contract.filters.EnergyTransferred(),
      this.config.chain.fromBlock,
      'latest',
    );

    return events
      .map((event) => {
        const args = event.args;
        return {
          transferId: Number(args.transferId),
          sellerChainId: Number(args.sellerId),
          buyerChainId: Number(args.buyerId),
          energyKwh: Number(formatUnits(args.amount, 18)),
          costCents: Number(args.costCents),
          timestamp: new Date(Number(args.timestamp) * 1000).toISOString(),
          txHash: event.transactionHash,
          blockNumber: event.blockNumber,
        };
      })
      .sort((a, b) => a.transferId - b.transferId);
  }

  async readHouseholds() {
    if (!this.contract) return [];

    const households = await Promise.all(
      [1, 2, 3, 4].map(async (chainId) => {
        const [name, balance, quota] = await this.contract.getHousehold(chainId);
        return {
          chainId,
          contractName: name,
          balanceKwh: Number(formatUnits(balance, 18)),
          quotaKwh: Number(formatUnits(quota, 18)),
        };
      }),
    );

    return households;
  }

  async refreshHouseholds() {
    if (this.mode !== 'connected') return [];

    try {
      const households = await this.readHouseholds();
      const tariffCents = await this.contract.tariffCentsPerKWh();
      this.tariffCents = Number(tariffCents);
      this.households = households;
      this.lastError = null;
      return households;
    } catch (error) {
      this.lastError = errorMessage(error);
      const healthy = await this.checkHealth();
      if (!healthy) this.mode = 'error';
      return [];
    }
  }

  async executeTransfer(match, attempt = 1) {
    if (this.mode !== 'connected' || !this.contract) {
      throw new Error('Blockchain is not connected.');
    }

    const { sellerChainId, buyerChainId, energyKwh } = match;
    let submittedHash = null;

    try {
      if (this.nextNonce == null) {
        this.nextNonce = await withTimeout(
          this.provider.getTransactionCount(this.operatorAddress, 'pending'),
          8000,
          'Could not read the operator nonce.',
        );
      }

      const amount = parseUnits(energyKwh.toFixed(2), 18);

      // Estimate from the live contract instead of assuming a fixed cost.
      // This transfer needs ~167.5k gas on Sepolia, so a stale fixed limit
      // can exhaust all gas and revert. A 20% margin absorbs small changes.
      const gasEstimate = await withTimeout(
        this.contract.transferEnergy.estimateGas(
          sellerChainId,
          buyerChainId,
          amount,
        ),
        8000,
        'Could not estimate gas for the transfer.',
      );
      const gasLimit = (gasEstimate * 120n) / 100n;

      const tx = await this.contract.transferEnergy(
        sellerChainId,
        buyerChainId,
        amount,
        { gasLimit, nonce: this.nextNonce },
      );
      submittedHash = tx.hash;

      // The nonce is consumed as soon as the signed transaction is accepted,
      // even if waiting for its receipt later fails.
      this.nextNonce += 1;

      const receipt = await tx.wait(1);
      if (!receipt || receipt.status !== 1) {
        throw new Error('The transfer transaction was not confirmed.');
      }

      let event = null;
      for (const log of receipt.logs) {
        try {
          const parsed = this.contract.interface.parseLog(log);
          if (parsed?.name === 'EnergyTransferred') {
            event = parsed;
            break;
          }
        } catch {
          // Ignore logs emitted by other contracts.
        }
      }

      if (!event) {
        throw new Error('The confirmation receipt did not contain an EnergyTransferred event.');
      }

      const transferId = Number(event.args.transferId);
      this.transferCount = Math.max(this.transferCount, transferId);
      this.lastError = null;

      return {
        transferId,
        sellerChainId: Number(event.args.sellerId),
        buyerChainId: Number(event.args.buyerId),
        energyKwh: Number(formatUnits(event.args.amount, 18)),
        costCents: Number(event.args.costCents),
        timestamp: new Date(Number(event.args.timestamp) * 1000).toISOString(),
        txHash: tx.hash,
        blockNumber: receipt.blockNumber,
      };
    } catch (error) {
      if (submittedHash && error && typeof error === 'object') {
        error.submitted = true;
        error.txHash = submittedHash;
      }

      this.lastError = errorMessage(error);

      // A rejected nonce never consumes a transaction. Refresh from the chain
      // once and retry so a transient RPC nonce cache cannot block execution.
      // Once a hash exists, retrying could submit a second transfer.
      if (attempt === 1 && !submittedHash && isNonceError(error)) {
        try {
          this.nextNonce = await withTimeout(
            this.provider.getTransactionCount(this.operatorAddress, 'pending'),
            8000,
            'Could not refresh the operator nonce.',
          );
          return await this.executeTransfer(match, 2);
        } catch (refreshError) {
          this.lastError = errorMessage(refreshError);
        }
      }

      const healthy = await this.checkHealth();
      if (!healthy) this.mode = 'error';
      throw error;
    }
  }

  async checkHealth() {
    if (!this.provider) return false;

    try {
      await withTimeout(
        this.provider.getBlockNumber(),
        4000,
        'RPC health check timed out.',
      );
      return true;
    } catch {
      return false;
    }
  }

  getTariffEurPerKwh() {
    if (this.mode !== 'connected' || this.tariffCents == null) return null;
    return this.tariffCents / 100;
  }

  getHouseholds() {
    return this.households;
  }

  getStatus() {
    const messages = {
      simulation:
        'Blockchain integration is not configured. Exchanges are recorded in the local simulation ledger and are not on-chain.',
      connected: `Connected to ${this.network}. Transaction history is read from SolarChainEnergy contract events.`,
      error: this.lastError || 'The blockchain connection is unavailable.',
    };

    return {
      mode: this.mode,
      configured: this.configured,
      connected: this.mode === 'connected',
      network: this.network,
      chainId: this.chainId,
      contractAddress: this.contractAddress,
      operatorAddress: this.operatorAddress,
      explorerUrl: this.config.chain.explorerUrl || null,
      message: messages[this.mode],
      lastError: this.lastError,
    };
  }
}

export function createBlockchainService(config) {
  return new BlockchainService(config);
}
