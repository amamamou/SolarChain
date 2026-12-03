import fs from 'node:fs';
import {
  Contract,
  JsonRpcProvider,
  Transaction,
  formatEther,
  formatUnits,
  isAddress,
  keccak256,
  parseUnits,
} from 'ethers';
import {
  createHouseholdWalletManager,
  validateHouseholdRegistrations,
} from './household-wallets.js';
import { householdDefinitionByChainId } from './households.js';
import { scaledRateToEur, priceEthFromWei } from './payments.js';
import { verifyContractExchange } from './transaction-verification.js';

const ABI = JSON.parse(
  fs.readFileSync(
    new URL('../contracts/SolarChainEnergy.abi.json', import.meta.url),
    'utf8',
  ),
);

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const UNIT = 10n ** 18n;
const SUBMIT_TIMEOUT_MS = 20000;
const CONFIRM_TIMEOUT_MS = 120000;
const RECONCILE_TIMEOUT_MS = 8000;
const READ_ATTEMPTS = 3;
const READ_RETRY_BASE_MS = 250;
const STARTUP_READ_TIMEOUT_MS = 10000;
const STARTUP_HISTORY_TIMEOUT_MS = 20000;

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sameAddress(a, b) {
  return Boolean(a && b) && String(a).toLowerCase() === String(b).toLowerCase();
}

function isZeroAddress(value) {
  return !value || sameAddress(value, ZERO_ADDRESS);
}

function errorMessage(error) {
  const message =
    error?.error?.message ||
    error?.info?.error?.message ||
    error?.reason ||
    error?.shortMessage ||
    error?.message ||
    'Unknown blockchain error';

  return String(message).slice(0, 600);
}

function errorText(error) {
  return [
    error?.error?.message,
    error?.info?.error?.message,
    error?.reason,
    error?.shortMessage,
    error?.message,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/**
 * Only phrases that positively identify a nonce rejection count. In
 * particular, never match the bare word "nonce": our own timeout message
 * contains it ("check the buyer nonce on-chain"), and treating a timeout as a
 * nonce rejection is what caused the duplicate submission.
 */
export function isNonceError(error) {
  const text = errorText(error);

  return (
    text.includes('nonce too low') ||
    text.includes('nonce has already been used') ||
    text.includes('nonce too high') ||
    text.includes('invalid nonce') ||
    text.includes('already known') ||
    text.includes('replacement transaction underpriced') ||
    text.includes('replacement fee too low')
  );
}

function isRateLimitError(error) {
  return (
    error?.httpStatus === 429 ||
    error?.status === 429 ||
    /(^|\D)429(\D|$)/.test(errorText(error)) ||
    errorText(error).includes('rate limit')
  );
}

function isAmbiguousNetworkError(error) {
  if (!error) return false;
  if (error.name === 'AbortError') return true;

  const text = errorText(error);
  return (
    error?.ambiguous === true ||
    text.includes('timed out') ||
    text.includes('timeout') ||
    text.includes('econnreset') ||
    text.includes('etimedout') ||
    text.includes('socket hang up') ||
    text.includes('network error') ||
    text.includes('fetch failed') ||
    text.includes('connection reset')
  );
}

function isStartupTransportError(error) {
  if (isRateLimitError(error) || isAmbiguousNetworkError(error)) return true;

  const text = errorText(error);
  return (
    text.includes('did not respond') ||
    text.includes('did not finish') ||
    text.includes('did not load') ||
    text.includes('did not answer')
  );
}

function isUnsupportedContractCall(error) {
  const text = [
    error?.error?.message,
    error?.info?.error?.message,
    error?.reason,
    error?.shortMessage,
    error?.message,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return (
    text.includes('execution reverted') ||
    text.includes('could not decode result data') ||
    text.includes('bad data') ||
    text.includes('call revert exception') ||
    text.includes('function selector was not recognized') ||
    text.includes('no data present')
  );
}

function priceDriftExceeds(previousWei, currentWei, percent = 5n) {
  if (previousWei == null || currentWei == null) return false;

  const previous = BigInt(previousWei);
  const current = BigInt(currentWei);
  if (previous <= 0n || current <= 0n) return false;

  const difference = current > previous ? current - previous : previous - current;

  return difference * 100n > previous * percent;
}

function rpcHost(rpcUrl) {
  try {
    return new URL(rpcUrl).host;
  } catch {
    return '<invalid RPC_URL>';
  }
}

const STATUS_TITLES = {
  simulation: 'Simulation mode',
  connected: 'Ethereum Sepolia connected',
  'rpc-unreachable': 'RPC unavailable',
  'wrong-network': 'Wrong network',
  'config-incomplete': 'Blockchain configuration incomplete',
  'config-invalid': 'Blockchain configuration invalid',
  'contract-unavailable': 'Contract unavailable',
  'abi-mismatch': 'Contract ABI mismatch',
  'contract-outdated': 'Contract upgrade required',
  'wallets-not-registered': 'Household wallets not registered',
  'wallet-config-invalid': 'Wallet configuration invalid',
  'admin-mismatch': 'Administrator mismatch',
  'admin-overlap': 'Unsafe administrator configuration',
  'legacy-readonly': 'Legacy contract read-only',
  'internal-error': 'Blockchain connection error',
};

function titleFor(status) {
  return STATUS_TITLES[status] || STATUS_TITLES['internal-error'];
}

/**
 * Thin adapter around SolarChainEnergy.
 *
 * Connection failures are classified instead of collapsed into a generic
 * "unavailable" state. The service never turns a configured-but-broken chain
 * into a local simulation: callers must check `mode`/`connected` and stop.
 *
 * New-contract settlement is buyer-authorised: the buyer signs and pays the
 * exact ETH quote, the seller's registered wallet receives the full payment,
 * and energy balances move in the same transaction.
 */
export class BlockchainService {
  constructor(config) {
    this.config = config;
    this.mode = 'simulation';
    this.configured = false;
    this.provider = null;
    this.contract = null;
    this.walletManager = null;
    this.network = null;
    this.chainId = null;
    this.contractAddress = null;
    this.adminAddress = null;
    this.expectedAdminAddress = config.chain.adminAddress || null;
    this.legacyContract = false;
    this.legacyContractAddress = null;
    this.tariffCents = null;
    this.eurPerEthRate = null;
    this.paymentSupported = false;
    this.householdCount = null;
    this.transferCount = 0;
    this.lastError = null;
    this.history = [];
    this.legacyHistory = [];
    this.households = [];
    this.registeredWalletsById = null;
    this.checks = [];
    this.rpcInfo = null;
    this.contractInfo = null;
    // Signed submissions survive an ambiguous broadcast. They are keyed by
    // exchange and by hash so a hash can be reconciled, never resubmitted
    // blindly.
    this.submissionsByKey = new Map();
    this.submissionsByHash = new Map();
    this.unresolvedByBuyer = new Map();
    this.connection = {
      status: 'simulation',
      title: titleFor('simulation'),
      reason:
        'No RPC contract is configured. Exchanges are recorded in the local simulation ledger and are never presented as on-chain transactions.',
      checks: [],
    };
  }

  check(id, label, status, detail) {
    const existing = this.checks.find((item) => item.id === id);
    if (existing) {
      existing.status = status;
      existing.detail = detail;
      return;
    }
    this.checks.push({ id, label, status, detail });
  }

  setConnection(status, reason) {
    this.connection = {
      status,
      title: titleFor(status),
      reason,
      checks: [...this.checks],
    };
    this.lastError =
      status === 'connected' || status === 'simulation' ? null : reason;
    this.mode =
      status === 'connected'
        ? 'connected'
        : status === 'legacy-readonly'
          ? 'legacy'
          : status === 'simulation'
            ? 'simulation'
            : 'error';
  }

  fail(status, reason) {
    this.check(status, titleFor(status), 'fail', reason);
    this.setConnection(status, reason);
    return false;
  }

  async init() {
    const {
      rpcUrl,
      contractAddress,
      expectedChainId,
      legacyContractAddress,
      adminAddress,
    } = this.config.chain;

    if (!rpcUrl && !contractAddress) {
      this.configured = false;
      this.setConnection('simulation', this.connection.reason);
      this.checks = [];
      this.connection.checks = [];
      return;
    }

    this.configured = true;
    this.legacyContractAddress =
      legacyContractAddress && isAddress(legacyContractAddress)
        ? legacyContractAddress
        : null;
    this.rpcInfo = {
      host: rpcHost(rpcUrl),
      reachable: false,
      chainId: null,
      blockNumber: null,
    };

    const missing = [];
    if (!rpcUrl) missing.push('RPC_URL');
    if (!contractAddress) missing.push('CONTRACT_ADDRESS');
    if (missing.length > 0) {
      this.fail(
        'config-incomplete',
        `Incomplete blockchain configuration. Missing: ${missing.join(', ')}.`,
      );
      return;
    }

    if (!isAddress(contractAddress)) {
      this.fail(
        'config-invalid',
        'CONTRACT_ADDRESS is not a valid Ethereum address.',
      );
      return;
    }
    if (legacyContractAddress && !this.legacyContractAddress) {
      this.fail(
        'config-invalid',
        'LEGACY_CONTRACT_ADDRESS is not a valid Ethereum address.',
      );
      return;
    }
    if (adminAddress && !isAddress(adminAddress)) {
      this.fail(
        'config-invalid',
        'ADMIN_ADDRESS is not a valid Ethereum address.',
      );
      return;
    }

    this.contractAddress = contractAddress;

    try {
      this.provider = new JsonRpcProvider(rpcUrl, undefined, {
        staticNetwork: true,
      });
      this.provider.pollingInterval = 4000;

      let network;
      try {
        network = await withTimeout(
          this.provider.getNetwork(),
          10000,
          'RPC connection timed out after 10 seconds.',
        );
      } catch (error) {
        this.fail(
          'rpc-unreachable',
          `RPC ${this.rpcInfo.host} could not be reached: ${errorMessage(error)}`,
        );
        return;
      }

      this.network = network.name === 'unknown' ? 'Ethereum' : network.name;
      this.chainId = Number(network.chainId);
      this.rpcInfo.reachable = true;
      this.rpcInfo.chainId = this.chainId;

      try {
        this.rpcInfo.blockNumber = await withTimeout(
          this.provider.getBlockNumber(),
          10000,
          'Could not read the latest block.',
        );
      } catch {
        // Network identity is enough to continue; block number is diagnostic.
      }

      this.check(
        'rpc',
        'RPC endpoint',
        'ok',
        `${this.rpcInfo.host} · chain ${this.chainId} · block ${this.rpcInfo.blockNumber ?? '—'}`,
      );

      if (expectedChainId > 0 && this.chainId !== expectedChainId) {
        this.fail(
          'wrong-network',
          `The RPC reports chain ${this.chainId}, but EXPECTED_CHAIN_ID is ${expectedChainId}. SolarChain requires Sepolia (11155111).`,
        );
        return;
      }
      this.check(
        'network',
        'Network',
        'ok',
        `${this.network} · chain ${this.chainId}`,
      );

      let code;
      try {
        code = await withTimeout(
          this.provider.getCode(contractAddress),
          10000,
          'Could not read contract bytecode.',
        );
      } catch (error) {
        this.fail(
          'contract-unavailable',
          `Could not read contract bytecode at ${contractAddress}: ${errorMessage(error)}`,
        );
        return;
      }

      if (!code || code === '0x') {
        this.contractInfo = {
          address: contractAddress,
          hasCode: false,
          owner: null,
          householdCount: null,
          tariffCentsPerKWh: null,
          eurPerEth: null,
          transferCount: null,
        };
        this.fail(
          'contract-unavailable',
          `No contract bytecode exists at CONTRACT_ADDRESS ${contractAddress}. Deploy SolarChainEnergy and update CONTRACT_ADDRESS.`,
        );
        return;
      }

      this.contractInfo = {
        address: contractAddress,
        hasCode: true,
        bytecodeBytes: Math.max(0, (code.length - 2) / 2),
        owner: null,
        householdCount: null,
        tariffCentsPerKWh: null,
        eurPerEth: null,
        transferCount: null,
      };
      this.check(
        'bytecode',
        'Contract bytecode',
        'ok',
        `${this.contractInfo.bytecodeBytes} bytes at ${contractAddress}`,
      );

      const readContract = new Contract(contractAddress, ABI, this.provider);
      this.contract = readContract;

      if (
        this.legacyContractAddress &&
        sameAddress(contractAddress, this.legacyContractAddress)
      ) {
        await this.initLegacyContract({
          contract: readContract,
          contractAddress,
          reason:
            'CONTRACT_ADDRESS points to the legacy owner-only deployment. It is readable for history but cannot execute household wallet purchases.',
        });
        return;
      }

      let owner;
      let householdCount;
      let tariffCents;
      let transferCount;

      try {
        [owner, householdCount, tariffCents, transferCount] = await Promise.all([
          withTimeout(readContract.owner(), 10000, 'owner() did not respond.'),
          withTimeout(
            readContract.householdCount(),
            10000,
            'householdCount() did not respond.',
          ),
          withTimeout(
            readContract.tariffCentsPerKWh(),
            10000,
            'tariffCentsPerKWh() did not respond.',
          ),
          withTimeout(
            readContract.transferCount(),
            10000,
            'transferCount() did not respond.',
          ),
        ]);
      } catch (error) {
        // A timeout or HTTP 429 is not an ABI mismatch. Probing the legacy
        // contract on a throttled RPC is what used to leave startup hanging.
        if (isStartupTransportError(error)) {
          this.fail(
            'rpc-unreachable',
            `Contract reads from ${this.rpcInfo.host} did not finish: ${errorMessage(error)}`,
          );
          return;
        }

        const looksLegacy =
          !this.legacyContractAddress &&
          (await this.looksLikeLegacyContract(readContract));
        if (looksLegacy) {
          await this.initLegacyContract({
            contract: readContract,
            contractAddress,
            reason:
              'The configured address behaves like the legacy owner-only contract. It is readable for history but cannot execute buyer-authorised ETH purchases.',
          });
          return;
        }

        this.fail(
          'abi-mismatch',
          `Contract reads failed at ${contractAddress}. The ABI does not match this deployment: ${errorMessage(error)}`,
        );
        return;
      }

      this.adminAddress = owner;
      this.householdCount = Number(householdCount);
      this.tariffCents = Number(tariffCents);
      this.transferCount = Number(transferCount);
      this.contractInfo.owner = owner;
      this.contractInfo.householdCount = this.householdCount;
      this.contractInfo.tariffCentsPerKWh = this.tariffCents;
      this.contractInfo.transferCount = this.transferCount;

      this.check(
        'contract',
        'Contract reads',
        'ok',
        `owner ${owner} · ${this.householdCount} households · ${this.transferCount} transfers`,
      );

      if (this.householdCount !== 4) {
        this.fail(
          'abi-mismatch',
          `The contract reports ${this.householdCount} households; exactly 4 are required.`,
        );
        return;
      }

      const supportsWallets = await this.supportsCall(
        readContract,
        'householdWallets',
        [1],
      );
      if (!supportsWallets) {
        this.fail(
          'abi-mismatch',
          'The deployed contract does not expose householdWallets(). Redeploy SolarChainEnergy.',
        );
        return;
      }

      this.paymentSupported =
        (await this.supportsCall(readContract, 'eurPerEth')) &&
        (await this.supportsCall(readContract, 'quoteEnergy', [UNIT / 10n]));

      if (this.paymentSupported) {
        try {
          this.eurPerEthRate = scaledRateToEur(
            await withTimeout(
              readContract.eurPerEth(),
              STARTUP_READ_TIMEOUT_MS,
              `eurPerEth() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
            ),
          );
          this.contractInfo.eurPerEth = this.eurPerEthRate;
        } catch (error) {
          this.paymentSupported = false;
          this.check(
            'payment-abi',
            'ETH payment ABI',
            'fail',
            `eurPerEth() could not be read: ${errorMessage(error)}`,
          );
        }
      }

      this.check(
        'payment-abi',
        'ETH payment ABI',
        this.paymentSupported ? 'ok' : 'fail',
        this.paymentSupported
          ? `quoteEnergy + eurPerEth available · 1 ETH = ${this.eurPerEthRate} EUR`
          : 'quoteEnergy()/eurPerEth() are missing. This deployment predates buyer-paid ETH settlement and must be redeployed.',
      );

      this.check(
        'admin',
        'Administrator separation',
        'ok',
        `on-chain owner ${owner}`,
      );

      if (adminAddress && !sameAddress(adminAddress, owner)) {
        this.fail(
          'admin-mismatch',
          `ADMIN_ADDRESS is ${adminAddress}, but the contract owner is ${owner}. Update ADMIN_ADDRESS or deploy from the configured administrator.`,
        );
        return;
      }

      if (
        this.expectedAdminAddress &&
        !isAddress(this.expectedAdminAddress)
      ) {
        this.fail(
          'config-invalid',
          'ADMIN_ADDRESS is not a valid Ethereum address.',
        );
        return;
      }

      const adminIsHousehold = this.config.chain.households.some((household) =>
        sameAddress(household.address, owner),
      );
      if (adminIsHousehold) {
        this.fail(
          'admin-overlap',
          `The contract owner ${owner} is also a household signing wallet. The administrator must remain separate so it can never receive household payments.`,
        );
        return;
      }

      this.walletManager = createHouseholdWalletManager({
        households: this.config.chain.households,
        provider: this.provider,
      });
      this.walletManager.load();

      if (!this.walletManager.ready) {
        this.check(
          'wallets',
          'Household wallet configuration',
          'fail',
          this.walletManager.errors.join(' '),
        );
        await this.loadHouseholdsAndHistorySafely();
        this.fail(
          'wallet-config-invalid',
          `Household wallet configuration is invalid. ${this.walletManager.errors.join(' ')}`,
        );
        return;
      }

      this.check(
        'wallets',
        'Household wallet configuration',
        'ok',
        'Four independent keys match their configured public addresses.',
      );

      // The deployed address may be an older household-wallet experiment that
      // never supported ETH settlement. Say so precisely instead of blaming
      // the wallet registrations, which cannot work on that contract either.
      if (!this.paymentSupported) {
        await this.loadHouseholdsAndHistorySafely();
        this.fail(
          'contract-outdated',
          `The deployed contract at ${contractAddress} predates buyer-paid ETH settlement: quoteEnergy()/eurPerEth() are missing, so it cannot move SepoliaETH from a buyer to a seller. Deploy the updated SolarChainEnergy contract, register the four replacement wallets from ${owner}, then update CONTRACT_ADDRESS and CHAIN_FROM_BLOCK. No transaction was submitted.`,
        );
        return;
      }

      let registeredById = {};
      const registrationErrors = [];
      let registrationTransportError = null;
      try {
        registeredById = await this.readRegisteredWallets(readContract);
        this.registeredWalletsById = registeredById;
        registrationErrors.push(
          ...validateHouseholdRegistrations(
            this.walletManager.entries,
            registeredById,
          ),
        );

        for (const entry of this.walletManager.entries.values()) {
          const reverseId = await withTimeout(
            readContract.householdIdByWallet(entry.address),
            STARTUP_READ_TIMEOUT_MS,
            `householdIdByWallet(${entry.address}) did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
          );
          if (Number(reverseId) !== entry.chainId) {
            registrationErrors.push(
              `The contract does not map ${entry.address} back to household ${entry.id} (chain ${entry.chainId}).`,
            );
          }
        }
      } catch (error) {
        if (isStartupTransportError(error)) {
          registrationTransportError = error;
        }
        registrationErrors.push(
          `Could not read household registrations: ${errorMessage(error)}`,
        );
      }

      await this.refreshGasBalancesSafely();

      if (registrationTransportError) {
        this.check(
          'registrations',
          'On-chain wallet registration',
          'fail',
          registrationErrors.join(' '),
        );
        this.fail(
          'rpc-unreachable',
          `Could not verify household wallet registrations because the RPC did not answer: ${errorMessage(registrationTransportError)}`,
        );
        return;
      }

      if (registrationErrors.length > 0) {
        this.check(
          'registrations',
          'On-chain wallet registration',
          'fail',
          registrationErrors.join(' '),
        );
        await this.loadHouseholdsAndHistorySafely();
        this.fail(
          'wallets-not-registered',
          `On-chain household wallet validation failed. ${registrationErrors.join(' ')} Register all four replacement wallets from the administrator account.`,
        );
        return;
      }

      this.check(
        'registrations',
        'On-chain wallet registration',
        'ok',
        'All four configured wallets are registered and map back to the correct household IDs.',
      );

      if (!(this.tariffCents > 0) || !(this.eurPerEthRate > 0)) {
        await this.loadHouseholdsAndHistorySafely();
        this.fail(
          'contract-unavailable',
          `The contract reports an invalid tariff (${this.tariffCents} cents/kWh) or EUR/ETH rate (${this.eurPerEthRate}).`,
        );
        return;
      }

      await this.loadHouseholdsAndHistorySafely();

      const gasWarnings = this.households.filter(
        (household) =>
          household.walletRegistered && household.gasReady === false,
      );
      if (gasWarnings.length > 0) {
        this.check(
          'funds',
          'Wallet funding',
          'warning',
          `${gasWarnings.map((household) => household.id).join(', ')} have no SepoliaETH. They cannot buy energy or pay gas until funded.`,
        );
      } else {
        this.check(
          'funds',
          'Wallet funding',
          'ok',
          'All registered household wallets hold SepoliaETH.',
        );
      }

      this.setConnection(
        'connected',
        `Connected to ${this.network} (chain ${this.chainId}). Buyers sign and pay the exact ETH quote; sellers receive the full payment; the contract updates energy balances atomically.`,
      );
      this.check(
        'history',
        'Transaction history',
        'ok',
        `${this.history.length} current-contract transfer(s), ${this.legacyHistory.length} legacy transfer(s).`,
      );
      this.connection.checks = [...this.checks];
    } catch (error) {
      this.fail(
        'internal-error',
        `Blockchain initialisation failed: ${errorMessage(error)}`,
      );
    }
  }

  async looksLikeLegacyContract(contract) {
    try {
      await withTimeout(
        contract.owner(),
        STARTUP_READ_TIMEOUT_MS,
        `Legacy contract detection: owner() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
      await withTimeout(
        contract.getHousehold(1),
        STARTUP_READ_TIMEOUT_MS,
        `Legacy contract detection: getHousehold(1) did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
      try {
        await withTimeout(
          contract.householdCount(),
          STARTUP_READ_TIMEOUT_MS,
          `Legacy contract detection: householdCount() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
        );
        return false;
      } catch (error) {
        return isUnsupportedContractCall(error);
      }
    } catch {
      return false;
    }
  }

  async supportsCall(contract, functionName, args = []) {
    try {
      await withTimeout(
        contract[functionName](...args),
        STARTUP_READ_TIMEOUT_MS,
        `Contract capability check ${functionName}() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
      return true;
    } catch (error) {
      if (isUnsupportedContractCall(error)) return false;
      throw error;
    }
  }

  async initLegacyContract({ contract, contractAddress, reason }) {
    this.legacyContract = true;
    this.legacyContractAddress = contractAddress;
    this.paymentSupported = false;
    this.walletManager = null;

    try {
      this.adminAddress = await withTimeout(
        contract.owner(),
        STARTUP_READ_TIMEOUT_MS,
        `Legacy contract owner() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
      this.tariffCents = Number(
        await withTimeout(
          contract.tariffCentsPerKWh(),
          STARTUP_READ_TIMEOUT_MS,
          `Legacy contract tariffCentsPerKWh() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
        ),
      );
      this.transferCount = Number(
        await withTimeout(
          contract.transferCount(),
          STARTUP_READ_TIMEOUT_MS,
          `Legacy contract transferCount() did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
        ),
      );
    } catch {
      this.adminAddress = null;
    }

    this.households = await withTimeout(
      this.readHouseholds({ legacy: true }),
      STARTUP_HISTORY_TIMEOUT_MS,
      `Legacy household balances did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
    );
    this.history = await withTimeout(
      this.loadHistory({
        contract,
        fromBlock: this.config.chain.fromBlock,
        deployment: 'legacy',
      }),
      STARTUP_HISTORY_TIMEOUT_MS,
      `Legacy history did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
    );
    this.legacyHistory = [];
    this.setConnection('legacy-readonly', reason);
    this.check(
      'legacy',
      'Legacy deployment',
      'warning',
      'History is read-only. The old owner-only contract cannot execute buyer-paid ETH settlement.',
    );
    this.connection.checks = [...this.checks];
  }

  async loadHouseholdsAndHistorySafely() {
    try {
      this.households = await withTimeout(
        this.readHouseholds({ legacy: false }),
        STARTUP_HISTORY_TIMEOUT_MS,
        `Household balances did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
      );
      this.applyWalletStatuses();
    } catch (error) {
      this.check(
        'households',
        'Household balances',
        'warning',
        `Could not read household balances: ${errorMessage(error)}`,
      );
    }

    try {
      this.history = await withTimeout(
        this.loadHistory({
          contract: this.contract,
          fromBlock: this.config.chain.fromBlock,
          deployment: 'current',
        }),
        STARTUP_HISTORY_TIMEOUT_MS,
        `Current-contract history did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
      );
    } catch (error) {
      this.check(
        'history',
        'Current transaction history',
        'warning',
        `Could not read current-contract history: ${errorMessage(error)}`,
      );
    }

    try {
      this.legacyHistory = await withTimeout(
        this.loadLegacyHistory({
          activeContractAddress: this.contractAddress,
        }),
        STARTUP_HISTORY_TIMEOUT_MS,
        `Legacy history did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
      );
    } catch (error) {
      this.check(
        'legacy-history',
        'Legacy transaction history',
        'warning',
        `Could not read legacy history: ${errorMessage(error)}`,
      );
    }
  }

  async refreshGasBalancesSafely() {
    if (!this.walletManager) return;
    try {
      await withTimeout(
        this.walletManager.refreshGasBalances(),
        STARTUP_READ_TIMEOUT_MS,
        `Household ETH balance refresh did not finish within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
    } catch (error) {
      this.check(
        'funds',
        'Wallet funding',
        'warning',
        `Could not refresh household ETH balances: ${errorMessage(error)}`,
      );
    }
  }

  async readRegisteredWallets(contract) {
    const registered = {};
    for (const chainId of [1, 2, 3, 4]) {
      registered[chainId] = await withTimeout(
        contract.householdWallets(chainId),
        STARTUP_READ_TIMEOUT_MS,
        `householdWallets(${chainId}) did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
    }
    return registered;
  }

  async loadHistory({
    contract,
    fromBlock,
    deployment,
    registeredWalletsById = null,
  }) {
    if (!contract) return [];

    const transfers = await withTimeout(
      contract.queryFilter(
        contract.filters.EnergyTransferred(),
        fromBlock,
        'latest',
      ),
      STARTUP_HISTORY_TIMEOUT_MS,
      `EnergyTransferred history did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
    );

    const paymentsByKey = new Map();
    if (deployment !== 'legacy' && this.paymentSupported) {
      try {
        const payments = await withTimeout(
          contract.queryFilter(
            contract.filters.EnergyPayment(),
            fromBlock,
            'latest',
          ),
          STARTUP_HISTORY_TIMEOUT_MS,
          `EnergyPayment history did not load within ${STARTUP_HISTORY_TIMEOUT_MS / 1000}s.`,
        );
        for (const event of payments) {
          const key = `${event.transactionHash}:${event.args.transferId}`;
          paymentsByKey.set(key, event);
        }
      } catch (error) {
        this.check(
          'payment-history',
          'Payment events',
          'warning',
          `Could not read EnergyPayment events: ${errorMessage(error)}`,
        );
      }
    }

    let registeredById = registeredWalletsById ?? this.registeredWalletsById;
    if (!registeredById && deployment !== 'legacy') {
      try {
        registeredById = await this.readRegisteredWallets(contract);
        this.registeredWalletsById = registeredById;
      } catch (error) {
        this.check(
          'registrations',
          'On-chain wallet registration',
          'warning',
          `Could not read registrations for history verification: ${errorMessage(error)}`,
        );
      }
    }

    const transactionCache = new Map();
    const receiptCache = new Map();
    const blockCache = new Map();

    const readTransaction = (hash) => {
      if (!hash) return Promise.resolve(null);
      const key = String(hash).toLowerCase();
      if (!transactionCache.has(key)) {
        transactionCache.set(
          key,
          withTimeout(
            this.provider.getTransaction(hash),
            STARTUP_READ_TIMEOUT_MS,
            `Transaction ${hash} did not load within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
          ).catch(() => null),
        );
      }
      return transactionCache.get(key);
    };

    const readReceipt = (hash) => {
      if (!hash) return Promise.resolve(null);
      const key = String(hash).toLowerCase();
      if (!receiptCache.has(key)) {
        receiptCache.set(
          key,
          withTimeout(
            this.provider.getTransactionReceipt(hash),
            STARTUP_READ_TIMEOUT_MS,
            `Receipt ${hash} did not load within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
          ).catch(() => null),
        );
      }
      return receiptCache.get(key);
    };

    const readBlock = (blockNumber) => {
      if (blockNumber == null) return Promise.resolve(null);
      const key = String(blockNumber);
      if (!blockCache.has(key)) {
        blockCache.set(
          key,
          withTimeout(
            this.provider.getBlock(blockNumber),
            STARTUP_READ_TIMEOUT_MS,
            `Block ${blockNumber} did not load within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
          ).catch(() => null),
        );
      }
      return blockCache.get(key);
    };

    const rows = await Promise.all(
      transfers.map(async (event) => {
        const args = event.args;
        const sellerChainId = Number(args.sellerId);
        const buyerChainId = Number(args.buyerId);
        const transferId = Number(args.transferId);
        const payment = paymentsByKey.get(
          `${event.transactionHash}:${transferId}`,
        );
        const eventTimestamp = new Date(
          Number(args.timestamp) * 1000,
        ).toISOString();

        const [transaction, receipt] = await Promise.all([
          readTransaction(event.transactionHash),
          readReceipt(event.transactionHash),
        ]);
        const block = await readBlock(
          receipt?.blockNumber ?? event.blockNumber,
        );

        if (deployment === 'legacy') {
          const errors = [];
          const legacyContract =
            event.address ?? contract.target ?? this.contractAddress;
          if (!transaction) errors.push('Transaction data is unavailable.');
          if (!receipt) {
            errors.push('Transaction receipt is unavailable.');
          } else if (Number(receipt.status) !== 1) {
            errors.push('Receipt status is not successful.');
          }
          if (!transaction?.to || !sameAddress(transaction.to, legacyContract)) {
            errors.push('The outer transaction was not sent to the legacy contract.');
          }

          const seller = this.households.find(
            (household) => household.chainId === sellerChainId,
          );
          const buyer = this.households.find(
            (household) => household.chainId === buyerChainId,
          );
          const valueWei = transaction ? transaction.value.toString() : null;
          const verified = errors.length === 0;

          return {
            transferId,
            sellerChainId,
            buyerChainId,
            energyKwh: Number(formatUnits(args.amount, 18)),
            costCents: Number(args.costCents),
            timestamp:
              block?.timestamp != null
                ? new Date(Number(block.timestamp) * 1000).toISOString()
                : eventTimestamp,
            txHash: transaction?.hash ?? event.transactionHash,
            blockNumber:
              receipt?.blockNumber ?? transaction?.blockNumber ?? event.blockNumber,
            logIndex: event.index,
            fromAddress: transaction?.from ?? null,
            toAddress: transaction?.to ?? null,
            valueWei,
            paymentWei: '0',
            priceEth: null,
            eurPerEth: null,
            contractAddress: legacyContract,
            deployment,
            authorization: 'operator',
            sellerWallet: null,
            buyerWallet: null,
            payerWallet: null,
            recipientWallet: null,
            gasPaidBy: null,
            senderMatchesBuyer: false,
            senderMatchesSeller: false,
            paymentRecipientMatchesSeller: false,
            receiptStatus: receipt?.status ?? null,
            verificationStatus: verified ? 'legacy' : 'invalid',
            verificationErrors: errors,
            verifiedAt: new Date().toISOString(),
            status: verified ? 'confirmed' : receipt ? 'unverified' : 'pending',
            error: errors.length > 0 ? errors.join(' ') : null,
          };
        }

        const verification = verifyContractExchange({
          transaction,
          receipt,
          block,
          households: this.households,
          contractAddress:
            this.contractAddress ?? contract.target ?? event.address,
          transferEvent: event,
          paymentEvent: payment ?? null,
          registeredWalletsById: registeredById,
        });

        const status =
          verification.status === 'verified'
            ? 'confirmed'
            : verification.status === 'pending'
              ? 'pending'
              : 'unverified';

        return {
          transferId: verification.transferId ?? transferId,
          sellerChainId: verification.sellerChainId ?? sellerChainId,
          buyerChainId: verification.buyerChainId ?? buyerChainId,
          energyKwh:
            verification.energyKwh ??
            Number(formatUnits(args.amount, 18)),
          costCents: verification.costCents ?? Number(args.costCents),
          timestamp: verification.timestamp ?? eventTimestamp,
          txHash: verification.txHash ?? event.transactionHash,
          blockNumber:
            verification.blockNumber ?? event.blockNumber,
          logIndex: event.index,
          fromAddress: verification.fromAddress,
          toAddress: verification.toAddress,
          valueWei: verification.valueWei,
          paymentWei: verification.paymentWei,
          priceEth: verification.priceEth,
          eurPerEth: verification.eurPerEth ?? this.eurPerEthRate,
          contractAddress: event.address ?? contract.target,
          deployment,
          authorization: 'buyer-wallet',
          sellerWallet: verification.sellerWallet,
          buyerWallet: verification.buyerWallet,
          payerWallet: verification.payerWallet,
          recipientWallet: verification.recipientWallet,
          gasPaidBy: 'buyer',
          senderMatchesBuyer: verification.senderMatchesBuyer,
          senderMatchesSeller: verification.senderMatchesSeller,
          paymentRecipientMatchesSeller:
            verification.paymentRecipientMatchesSeller,
          receiptStatus: verification.receiptStatus,
          verificationStatus: verification.status,
          verificationErrors: verification.errors,
          verifiedAt: verification.verifiedAt,
          status,
          error:
            verification.errors.length > 0
              ? verification.errors.join(' ')
              : null,
        };
      }),
    );

    return rows.sort((a, b) => {
      if (a.blockNumber !== b.blockNumber) return a.blockNumber - b.blockNumber;
      if (a.logIndex !== b.logIndex) return a.logIndex - b.logIndex;
      return a.transferId - b.transferId;
    });
  }

  async loadLegacyHistory({ activeContractAddress }) {
    const address = this.legacyContractAddress;
    if (!address || sameAddress(address, activeContractAddress)) return [];

    try {
      const code = await withTimeout(
        this.provider.getCode(address),
        STARTUP_READ_TIMEOUT_MS,
        `Legacy contract bytecode did not load within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
      );
      if (!code || code === '0x') return [];

      const legacyContract = new Contract(address, ABI, this.provider);
      return await this.loadHistory({
        contract: legacyContract,
        fromBlock: this.config.chain.legacyFromBlock,
        deployment: 'legacy',
      });
    } catch (error) {
      this.check(
        'legacy-history',
        'Legacy transaction history',
        'warning',
        `Legacy history unavailable: ${errorMessage(error)}`,
      );
      return [];
    }
  }

  getHistory() {
    if (this.mode === 'legacy') return [...this.history];
    return [...this.legacyHistory, ...this.history];
  }

  async readHouseholds({ legacy = false } = {}) {
    if (!this.contract) return [];

    const households = await Promise.all(
      [1, 2, 3, 4].map(async (chainId) => {
        const [name, balance, quota] = await withTimeout(
          this.contract.getHousehold(chainId),
          STARTUP_READ_TIMEOUT_MS,
          `getHousehold(${chainId}) did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
        );
        const definition = householdDefinitionByChainId(chainId);
        const walletStatus = this.walletManager?.getStatus(chainId) ?? null;
        let walletAddress = null;
        let walletRegistered = false;

        if (!legacy) {
          walletAddress = await withTimeout(
            this.contract.householdWallets(chainId),
            STARTUP_READ_TIMEOUT_MS,
            `householdWallets(${chainId}) did not respond within ${STARTUP_READ_TIMEOUT_MS / 1000}s.`,
          );
          walletRegistered = !isZeroAddress(walletAddress);
        }

        return {
          chainId,
          contractName: name,
          balanceKwh: Number(formatUnits(balance, 18)),
          quotaKwh: Number(formatUnits(quota, 18)),
          walletAddress: walletAddress || null,
          walletSignerAddress: walletStatus?.address ?? null,
          walletRegistered,
          walletStatus: legacy
            ? 'legacy'
            : walletRegistered
              ? walletStatus
                ? 'ready'
                : 'signer-missing'
              : 'unregistered',
          walletNote: definition?.walletNote ?? null,
          gasBalanceEth: walletStatus?.gasBalanceEth ?? null,
          ethBalanceEth: walletStatus?.ethBalanceEth ?? null,
          gasReady: walletStatus?.gasReady ?? null,
        };
      }),
    );

    return households;
  }

  applyWalletStatuses() {
    if (!this.walletManager) return;

    for (const household of this.households) {
      const status = this.walletManager.getStatus(household.chainId);
      if (!status) continue;

      household.walletSignerAddress = status.address;
      household.gasBalanceEth = status.gasBalanceEth;
      household.ethBalanceEth = status.ethBalanceEth;
      household.gasReady = status.gasReady;
      household.walletStatus = household.walletRegistered
        ? status.gasReady === false
          ? 'low-gas'
          : 'ready'
        : 'unregistered';
    }
  }

  async refreshHouseholds() {
    if (this.mode !== 'connected') return [];

    try {
      const households = await this.readHouseholds({ legacy: false });
      const [tariffCents, rate] = await Promise.all([
        this.contract.tariffCentsPerKWh(),
        this.contract.eurPerEth(),
      ]);
      this.tariffCents = Number(tariffCents);
      this.eurPerEthRate = scaledRateToEur(rate);
      this.households = households;

      if (this.walletManager) {
        await this.walletManager.refreshGasBalances();
        this.applyWalletStatuses();
      }

      this.lastError = null;
      return this.households;
    } catch (error) {
      this.lastError = errorMessage(error);
      const healthy = await this.checkHealth();
      if (!healthy) {
        this.fail(
          'rpc-unreachable',
          `The RPC connection was lost during a balance refresh: ${this.lastError}`,
        );
      }
      return [];
    }
  }

  annotateSubmission(error, context = {}) {
    if (!error || typeof error !== 'object') return error;

    if (context.txHash) error.txHash = context.txHash;
    if (context.rawTransaction) error.rawTransaction = context.rawTransaction;
    if (context.tx) error.transaction = context.tx;
    if (context.ambiguous != null) error.ambiguous = Boolean(context.ambiguous);
    if (context.broadcastAttempted != null) {
      error.broadcastAttempted = Boolean(context.broadcastAttempted);
    }
    if (context.accepted != null) error.submitted = Boolean(context.accepted);

    const verification = error.verification ?? context.verification ?? null;
    error.receipt = error.receipt ?? context.receipt ?? null;
    error.fromAddress =
      error.fromAddress ??
      verification?.fromAddress ??
      context.entry?.address ??
      null;
    error.toAddress =
      error.toAddress ??
      verification?.toAddress ??
      context.tx?.to ??
      this.contractAddress;
    error.contractAddress = this.contractAddress;
    error.blockNumber =
      error.blockNumber ??
      verification?.blockNumber ??
      error.receipt?.blockNumber ??
      null;
    error.valueWei =
      error.valueWei ??
      verification?.valueWei ??
      context.expectedPriceWei?.toString() ??
      null;
    error.paymentWei =
      error.paymentWei ??
      verification?.paymentWei ??
      error.valueWei;
    error.priceEth =
      error.priceEth ??
      verification?.priceEth ??
      (context.expectedPriceWei == null
        ? null
        : Number(formatEther(context.expectedPriceWei)));
    error.eurPerEth = error.eurPerEth ?? verification?.eurPerEth ?? this.eurPerEthRate;
    error.gasPaidBy = 'buyer';
    error.authorization = 'buyer-wallet';
    error.sellerWallet =
      error.sellerWallet ??
      verification?.sellerWallet ??
      context.seller?.walletAddress ??
      null;
    error.buyerWallet =
      error.buyerWallet ??
      verification?.buyerWallet ??
      context.entry?.address ??
      null;
    error.payerWallet =
      error.payerWallet ??
      verification?.payerWallet ??
      context.entry?.address ??
      null;
    error.recipientWallet =
      error.recipientWallet ??
      verification?.recipientWallet ??
      context.seller?.walletAddress ??
      null;
    error.senderMatchesBuyer = Boolean(
      verification?.senderMatchesBuyer ?? false,
    );
    error.senderMatchesSeller = Boolean(
      verification?.senderMatchesSeller ?? false,
    );
    error.paymentRecipientMatchesSeller = Boolean(
      verification?.paymentRecipientMatchesSeller ?? false,
    );
    error.receiptStatus = error.receipt?.status ?? verification?.receiptStatus ?? null;
    error.verificationStatus =
      error.verificationStatus ?? verification?.status ?? null;
    error.verificationErrors =
      error.verificationErrors ?? verification?.errors ?? null;
    error.verifiedAt = error.verifiedAt ?? verification?.verifiedAt ?? null;
    if (error.submitted == null) error.submitted = false;
    error.pending = Boolean(error.pending || error.ambiguous === true);
    return error;
  }

  /**
   * Retry only idempotent reads. Tenderly's public gateway intermittently
   * answers HTTP 429; a short bounded backoff prevents a rate limit from
   * looking like a contract failure. This helper is never used for
   * eth_sendRawTransaction.
   */
  async readWithRetry(label, operation, timeoutMs = 8000) {
    let lastError = null;

    for (let attempt = 1; attempt <= READ_ATTEMPTS; attempt += 1) {
      try {
        return await withTimeout(
          operation(),
          timeoutMs,
          `${label} timed out after ${timeoutMs / 1000}s.`,
        );
      } catch (error) {
        lastError = error;
        if (attempt >= READ_ATTEMPTS || !isRateLimitError(error)) throw error;
        console.warn(
          `[rpc] ${label} rate-limited (attempt ${attempt}/${READ_ATTEMPTS}); backing off ${READ_RETRY_BASE_MS * attempt}ms.`,
        );
        await delay(READ_RETRY_BASE_MS * attempt);
      }
    }

    throw lastError;
  }

  rememberSubmission(record) {
    if (!record?.txHash || !record?.submissionKey) return record;

    this.submissionsByKey.set(record.submissionKey, record);
    this.submissionsByHash.set(record.txHash.toLowerCase(), record);
    if (record.buyerChainId != null) {
      this.unresolvedByBuyer.set(record.buyerChainId, record);
    }
    return record;
  }

  markSubmission(record, status) {
    if (!record) return;

    record.status = status;
    record.updatedAt = Date.now();

    if (status === 'confirmed' || status === 'rejected') {
      if (this.unresolvedByBuyer.get(record.buyerChainId) === record) {
        this.unresolvedByBuyer.delete(record.buyerChainId);
      }
    }
  }

  getSubmissionByKey(submissionKey) {
    if (!submissionKey) return null;
    return this.submissionsByKey.get(submissionKey) ?? null;
  }

  getSubmissionByHash(txHash) {
    if (!txHash) return null;
    return this.submissionsByHash.get(String(txHash).toLowerCase()) ?? null;
  }

  async findBroadcast(txHash) {
    if (!txHash) return null;

    try {
      return await withTimeout(
        this.provider.getTransaction(txHash),
        RECONCILE_TIMEOUT_MS,
        'Timed out while searching for the signed transaction.',
      );
    } catch (error) {
      console.warn(
        `[execute] could not search for ${txHash}: ${errorMessage(error)}`,
      );
      return null;
    }
  }

  async recoverSubmission(record) {
    if (!record?.txHash) return null;

    const tx = await this.findBroadcast(record.txHash);
    if (!tx) return null;

    this.markSubmission(record, 'broadcast');

    return {
      txHash: record.txHash,
      tx,
      rawTransaction: record.rawTransaction,
      expectedPriceWei: BigInt(record.expectedPriceWei),
      amount: BigInt(record.amountWei),
      sellerChainId: record.sellerChainId,
      buyerChainId: record.buyerChainId,
      energyKwh: record.energyKwh,
      seller: this.households.find(
        (household) => household.chainId === record.sellerChainId,
      ),
      buyer: this.households.find(
        (household) => household.chainId === record.buyerChainId,
      ),
      entry: this.walletManager?.getEntry(record.buyerChainId) ?? null,
      ambiguous: true,
      submissionKey: record.submissionKey,
      note: `Recovered the previously signed transaction ${record.txHash}; it was not signed a second time.`,
    };
  }

  /**
   * Broadcast exactly the raw transaction that was signed locally. The
   * AbortController gives the timeout real teeth, and the hash is already in
   * hand before the request leaves the process.
   */
  async broadcastRawTransaction(rawTransaction, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await fetch(this.config.chain.rpcUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_sendRawTransaction',
          params: [rawTransaction],
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - startedAt;
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        const rejection = new Error(
          payload?.error?.message ||
            `RPC HTTP ${response.status} rejected the transaction.`,
        );
        rejection.httpStatus = response.status;
        rejection.rpcCode = payload?.error?.code;
        rejection.rpcLatencyMs = latencyMs;
        throw rejection;
      }

      if (payload?.error) {
        const rejection = new Error(
          payload.error.message || 'RPC rejected the transaction.',
        );
        rejection.httpStatus = response.status;
        rejection.rpcCode = payload.error.code;
        rejection.rpcLatencyMs = latencyMs;
        throw rejection;
      }

      if (typeof payload?.result !== 'string') {
        throw new Error('RPC returned no transaction hash for the signed transaction.');
      }

      return { hash: payload.result, latencyMs };
    } catch (error) {
      if (error?.name === 'AbortError') {
        const timeoutError = new Error(
          `RPC submission did not answer within ${timeoutMs / 1000}s. The signed transaction and its hash were preserved; it was NOT resubmitted automatically.`,
        );
        timeoutError.ambiguous = true;
        timeoutError.rpcLatencyMs = Date.now() - startedAt;
        throw timeoutError;
      }

      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Sign and broadcast a buyer-paid purchase. Returns as soon as the RPC
   * accepts the transaction hash — confirmation is a separate step.
   *
   * The transaction is built and signed locally first, so the hash exists
   * before any network call. An ambiguous broadcast therefore returns a
   * recoverable pending submission instead of triggering a second signature.
   */
  async submitPurchase(match, attempt = 1, options = {}) {
    if (this.mode !== 'connected' || !this.contract || !this.walletManager) {
      throw new Error(
        'Blockchain is not connected with a buyer-paid household-wallet contract.',
      );
    }

    const submissionKey = options.submissionKey ?? match.executionKey ?? null;
    const sellerChainId = Number(match.sellerChainId);
    const buyerChainId = Number(match.buyerChainId);
    const seller = this.households.find(
      (household) => household.chainId === sellerChainId,
    );
    const buyer = this.households.find(
      (household) => household.chainId === buyerChainId,
    );

    if (!seller || !buyer) {
      throw new Error('The matched seller or buyer is not registered on-chain.');
    }

    const entry = this.walletManager.getEntry(buyerChainId);
    const signer = entry.signer;
    const buyerContract = this.contract.connect(signer);
    const amount = parseUnits(Number(match.energyKwh).toFixed(2), 18);
    let expectedPriceWei = null;
    let rawTransaction = null;
    let preparedHash = null;
    let broadcastAttempted = false;
    let acceptedHash = null;
    let nonceUsed = null;

    // Idempotency: a signed submission for this exact exchange is never
    // signed again. If it is already visible on-chain, recover it; otherwise
    // keep it blocked for reconciliation.
    const previous = this.getSubmissionByKey(submissionKey);
    if (previous) {
      const recovered = await this.recoverSubmission(previous);
      if (recovered) {
        console.warn(
          `[execute] reusing signed submission ${previous.txHash} for ${submissionKey}; no second signature.`,
        );
        return recovered;
      }

      if (previous.status !== 'rejected') {
        const blocked = new Error(
          `Exchange ${match.id} already has a signed submission ${previous.txHash} whose outcome is unresolved. It will not be resubmitted. Verify that hash on Etherscan before retrying.`,
        );
        blocked.ambiguous = true;
        // This exchange owns the signed transaction, so a background
        // confirmation may adopt it. The price is carried over so the receipt
        // can be verified without asking the RPC for a second quote.
        blocked.ownSubmission = true;
        blocked.submissionKey = previous.submissionKey ?? submissionKey;
        blocked.txHash = previous.txHash;
        blocked.rawTransaction = previous.rawTransaction;
        blocked.paymentWei = previous.expectedPriceWei ?? null;
        blocked.expectedPriceWei = previous.expectedPriceWei ?? null;
        throw blocked;
      }
    }

    try {
      const nonceState = await this.inspectBuyerNonce(entry);
      if (nonceState.pending > nonceState.latest) {
        const blocked = new Error(
          `${buyer.contractName} already has an outstanding transaction (latest nonce ${nonceState.latest}, pending ${nonceState.pending}). No new purchase was signed. Wait for it to confirm or reconcile the pending transaction first.`,
        );
        blocked.ambiguous = true;
        // Nothing was signed for this exchange. The outstanding transaction
        // belongs to the buyer, so it must never be adopted by this match.
        blocked.ownSubmission = false;
        throw blocked;
      }

      const buyerUnresolved = this.unresolvedByBuyer.get(buyerChainId);
      if (buyerUnresolved && buyerUnresolved.submissionKey !== submissionKey) {
        const recovered = await this.recoverSubmission(buyerUnresolved);
        if (recovered) {
          const blocked = new Error(
            `${buyer.contractName} still has an unresolved signed transaction ${buyerUnresolved.txHash}. Confirm or reconcile it before signing a new purchase.`,
          );
          blocked.ambiguous = true;
          // This hash belongs to a different exchange for the same buyer.
          // Never attach it to the current match or queue its confirmation.
          blocked.ownSubmission = false;
          blocked.outstandingTxHash = buyerUnresolved.txHash;
          throw blocked;
        }
      }

      const nonce = nonceState.pending;
      nonceUsed = nonce;

      const quote = await this.readWithRetry(
        'Could not read the current ETH price quote',
        () => this.contract.quoteEnergy(amount),
      );
      expectedPriceWei = quote[1];

      if (
        match.payment?.priceWei &&
        priceDriftExceeds(match.payment.priceWei, expectedPriceWei)
      ) {
        throw new Error(
          'The EUR/ETH rate moved by more than 5% since the simulation. Run a new simulation before paying.',
        );
      }

      const gasEstimate = await this.readWithRetry(
        `Could not estimate gas for ${buyer.contractName}'s purchase`,
        () =>
          buyerContract.buyEnergy.estimateGas(sellerChainId, amount, {
            value: expectedPriceWei,
            nonce,
          }),
      );
      const gasLimit = (gasEstimate * 120n) / 100n;

      const feeData = await this.readWithRetry(
        'Could not read the current network gas price',
        () => this.provider.getFeeData(),
      );

      await this.readWithRetry(
        `Could not verify ${buyer.contractName}'s SepoliaETH balance`,
        () =>
          this.walletManager.assertFundsReady(
            buyerChainId,
            expectedPriceWei,
            gasLimit,
            feeData,
          ),
      );

      const feeOverrides =
        feeData.maxFeePerGas != null
          ? {
              maxFeePerGas: feeData.maxFeePerGas,
              maxPriorityFeePerGas:
                feeData.maxPriorityFeePerGas ?? feeData.maxFeePerGas,
            }
          : { gasPrice: feeData.gasPrice };

      if (
        feeOverrides.maxFeePerGas == null &&
        feeOverrides.gasPrice == null
      ) {
        throw new Error(
          'Could not read the current network gas price. No transaction was signed.',
        );
      }

      const populated = await this.readWithRetry(
        `Could not prepare ${buyer.contractName}'s purchase`,
        () =>
          buyerContract.buyEnergy.populateTransaction(sellerChainId, amount, {
            value: expectedPriceWei,
            gasLimit,
            nonce,
            chainId: this.chainId,
            ...feeOverrides,
          }),
      );

      const txRequest = { ...populated };
      delete txRequest.from;

      rawTransaction = await withTimeout(
        signer.signTransaction(txRequest),
        RECONCILE_TIMEOUT_MS,
        `Signing ${buyer.contractName}'s purchase timed out locally.`,
      );
      preparedHash = keccak256(rawTransaction);

      this.rememberSubmission({
        submissionKey,
        txHash: preparedHash,
        rawTransaction,
        buyerChainId,
        buyerAddress: entry.address,
        sellerChainId,
        nonce,
        amountWei: amount.toString(),
        expectedPriceWei: expectedPriceWei.toString(),
        energyKwh: Number(match.energyKwh),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        status: 'signed',
      });

      console.log(
        `[execute] signed buyEnergy · buyer ${buyer.contractName} · seller ${seller.contractName} · nonce ${nonce} · hash ${preparedHash}`,
      );

      broadcastAttempted = true;
      this.markSubmission(this.getSubmissionByHash(preparedHash), 'broadcasting');

      const broadcast = await this.broadcastRawTransaction(
        rawTransaction,
        SUBMIT_TIMEOUT_MS,
      );
      acceptedHash = broadcast.hash;

      if (acceptedHash.toLowerCase() !== preparedHash.toLowerCase()) {
        throw new Error(
          `The RPC returned hash ${acceptedHash}, which does not match the locally signed hash ${preparedHash}. The signed hash is preserved; no second transaction was submitted.`,
        );
      }

      this.markSubmission(this.getSubmissionByHash(preparedHash), 'broadcast');
      this.walletManager.consumeNonce(buyerChainId);
      console.log(
        `[execute] submitted ${acceptedHash} in ${broadcast.latencyMs}ms`,
      );

      return {
        txHash: acceptedHash,
        tx: null,
        rawTransaction,
        expectedPriceWei,
        amount,
        sellerChainId,
        buyerChainId,
        energyKwh: Number(match.energyKwh),
        seller,
        buyer,
        entry,
        ambiguous: false,
        submissionKey,
      };
    } catch (error) {
      const alreadyKnown = /already known/i.test(errorText(error));
      const ambiguous =
        error?.ambiguous === true ||
        alreadyKnown ||
        (broadcastAttempted && isAmbiguousNetworkError(error));

      if (ambiguous && preparedHash && rawTransaction) {
        const record = this.getSubmissionByHash(preparedHash) ?? {
          submissionKey,
          txHash: preparedHash,
          rawTransaction,
          buyerChainId,
          buyerAddress: entry.address,
          sellerChainId,
          nonce: nonceUsed,
          amountWei: amount.toString(),
          expectedPriceWei: expectedPriceWei?.toString() ?? null,
          energyKwh: Number(match.energyKwh),
          createdAt: Date.now(),
        };
        record.status = 'ambiguous';
        record.updatedAt = Date.now();
        this.rememberSubmission(record);

        this.annotateSubmission(error, {
          txHash: preparedHash,
          rawTransaction,
          expectedPriceWei,
          seller,
          entry,
          ambiguous: true,
          broadcastAttempted,
          accepted: false,
        });
        this.lastError = errorMessage(error);
        console.error(
          `[execute] ambiguous submission ${preparedHash}: ${this.lastError}`,
        );

        return {
          txHash: preparedHash,
          tx: null,
          rawTransaction,
          expectedPriceWei,
          amount,
          sellerChainId,
          buyerChainId,
          energyKwh: Number(match.energyKwh),
          seller,
          buyer,
          entry,
          ambiguous: true,
          submissionKey,
          note: `Transaction ${preparedHash} was signed and broadcast was attempted, but the RPC did not confirm acceptance within ${SUBMIT_TIMEOUT_MS / 1000}s. It may still be mined. It will NOT be resubmitted automatically; confirmation is tracked in the background.`,
        };
      }

      if (preparedHash) {
        this.markSubmission(this.getSubmissionByHash(preparedHash), 'rejected');
      }

      this.annotateSubmission(error, {
        txHash: preparedHash,
        rawTransaction,
        expectedPriceWei,
        seller,
        entry,
        ambiguous,
        broadcastAttempted,
        accepted: Boolean(acceptedHash),
      });
      this.lastError = errorMessage(error);
      console.error(
        `[execute] submit failed${preparedHash ? ` ${preparedHash}` : ''}: ${this.lastError}`,
      );

      // Resubmission is only safe before anything was signed. Once a hash
      // exists, signing again could produce a duplicate on-chain transfer.
      if (attempt === 1 && !preparedHash && isNonceError(error)) {
        try {
          await this.walletManager.refreshNonce(buyerChainId);
          return await this.submitPurchase(match, 2, options);
        } catch (refreshError) {
          this.lastError = errorMessage(refreshError);
        }
      }

      const healthy = await this.checkHealth();
      if (!healthy) {
        this.fail(
          'rpc-unreachable',
          `The RPC connection was lost while executing the purchase: ${this.lastError}`,
        );
      }
      throw error;
    }
  }

  async inspectBuyerNonce(entry) {
    return this.readWithRetry(
      `Could not read ${entry.name}'s nonce state`,
      () => this.walletManager.getNonceState(entry.chainId),
    );
  }

  /**
   * Wait for one confirmation and only then treat the purchase as settled.
   * A hash without a successful receipt is never reported as executed.
   */
  async confirmPurchase(submitted) {
    const {
      txHash,
      tx,
      rawTransaction,
      ambiguous,
      expectedPriceWei,
      sellerChainId,
      buyerChainId,
      energyKwh,
      seller,
      buyer,
      entry,
    } = submitted;

    // The signed transaction is the authoritative local copy. It lets us
    // verify value/recipient even when the network response was ambiguous.
    const signedTransaction = rawTransaction
      ? Transaction.from(rawTransaction)
      : tx;
    const signedValue = signedTransaction?.value ?? expectedPriceWei;

    try {
      console.log(`[execute] waiting for receipt ${txHash}`);
      const receipt = await this.provider.waitForTransaction(
        txHash,
        1,
        CONFIRM_TIMEOUT_MS,
      );

      if (!receipt) {
        const failure = new Error(
          `No confirmation receipt arrived within ${CONFIRM_TIMEOUT_MS / 1000}s for ${txHash}. The signed transaction may still be mined; it was not resubmitted.`,
        );
        failure.pending = true;
        failure.ambiguous = Boolean(ambiguous);
        failure.txHash = txHash;
        failure.rawTransaction = rawTransaction ?? null;
        throw failure;
      }

      if (receipt.status !== 1) {
        const failure = new Error('The purchase transaction was not confirmed.');
        failure.receipt = receipt;
        throw failure;
      }

      if (!sameAddress(receipt.from, entry.address)) {
        throw new Error(
          `The confirmed transaction was sent by ${receipt.from}, not by buyer ${buyer.contractName}'s wallet ${entry.address}.`,
        );
      }

      if (!sameAddress(receipt.to, this.contractAddress)) {
        throw new Error(
          `The confirmed transaction was sent to ${receipt.to}, not to the SolarChain contract.`,
        );
      }

      if (signedValue !== expectedPriceWei) {
        throw new Error(
          'The signed transaction value does not match the contract quote.',
        );
      }

      const [confirmedTransaction, block, transferEvent, paymentEvent] =
        await Promise.all([
          this.provider.getTransaction(txHash),
          this.provider.getBlock(receipt.blockNumber),
          this.findEvent(receipt, 'EnergyTransferred'),
          this.findEvent(receipt, 'EnergyPayment'),
        ]);

      let registeredWalletsById = this.registeredWalletsById;
      try {
        registeredWalletsById = await this.readRegisteredWallets(this.contract);
        this.registeredWalletsById = registeredWalletsById;
      } catch {
        // Fall back to the registration snapshot read at startup. The
        // verifier also cross-checks it against the household wallet.
      }

      const verification = verifyContractExchange({
        transaction: confirmedTransaction,
        receipt,
        block,
        households: this.households,
        contractAddress: this.contractAddress,
        transferEvent,
        paymentEvent,
        registeredWalletsById,
        expected: {
          txHash,
          sellerChainId,
          buyerChainId,
          energyKwh,
          priceWei: expectedPriceWei,
        },
      });

      if (verification.status !== 'verified') {
        const detail =
          verification.errors.length > 0
            ? verification.errors.join(' ')
            : 'The on-chain data did not satisfy the verification rules.';
        const failure = new Error(
          verification.status === 'pending'
            ? `The mined transaction could not be fully loaded for verification: ${detail} It was not resubmitted.`
            : `The transaction was mined but failed on-chain verification: ${detail}`,
        );
        failure.receipt = receipt;
        failure.verification = verification;
        failure.verificationStatus = verification.status;
        failure.pending = verification.status === 'pending';
        failure.unverified = verification.status === 'invalid';
        failure.txHash = txHash;
        throw failure;
      }

      const transferId = verification.transferId;
      this.transferCount = Math.max(this.transferCount, transferId);
      this.lastError = null;
      const submission = this.getSubmissionByHash(txHash);
      if (submission) this.markSubmission(submission, 'confirmed');
      console.log(
        `[execute] verified ${txHash} · block ${verification.blockNumber} · transfer ${transferId}`,
      );

      try {
        await this.walletManager.refreshGasBalances();
        this.applyWalletStatuses();
      } catch {
        // A gas readback failure must not invalidate a confirmed receipt.
      }

      return {
        transferId,
        sellerChainId: verification.sellerChainId,
        buyerChainId: verification.buyerChainId,
        energyKwh: verification.energyKwh,
        costCents: verification.costCents,
        priceWei: verification.priceWei,
        priceEth: verification.priceEth,
        eurPerEth: verification.eurPerEth,
        timestamp: verification.timestamp,
        txHash,
        submissionKey: submitted.submissionKey ?? null,
        blockNumber: verification.blockNumber,
        receiptStatus: verification.receiptStatus,
        confirmations: 1,
        fromAddress: verification.fromAddress,
        toAddress: verification.toAddress,
        contractAddress: this.contractAddress,
        valueWei: verification.valueWei,
        paymentWei: verification.paymentWei,
        deployment: 'current',
        authorization: 'buyer-wallet',
        sellerWallet: verification.sellerWallet,
        buyerWallet: verification.buyerWallet,
        payerWallet: verification.payerWallet,
        recipientWallet: verification.recipientWallet,
        gasPaidBy: 'buyer',
        senderMatchesBuyer: verification.senderMatchesBuyer,
        senderMatchesSeller: verification.senderMatchesSeller,
        paymentRecipientMatchesSeller:
          verification.paymentRecipientMatchesSeller,
        verificationStatus: verification.status,
        verificationErrors: verification.errors,
        verifiedAt: verification.verifiedAt,
        status: 'confirmed',
        error: null,
      };
    } catch (error) {
      this.annotateSubmission(error, {
        txHash,
        rawTransaction,
        expectedPriceWei,
        seller,
        entry,
        receipt: error?.receipt,
        ambiguous: Boolean(error?.ambiguous || ambiguous),
        broadcastAttempted: true,
        accepted: true,
      });
      this.lastError = errorMessage(error);
      console.error(`[execute] confirmation failed ${txHash}: ${this.lastError}`);
      throw error;
    }
  }

  async executePurchase(match, attempt = 1) {
    const submitted = await this.submitPurchase(match, attempt);
    return this.confirmPurchase(submitted);
  }

  findEvent(receipt, eventName) {
    for (const log of receipt.logs) {
      if (!sameAddress(log.address, this.contractAddress)) continue;

      try {
        const parsed = this.contract.interface.parseLog(log);
        if (parsed?.name === eventName) return parsed;
      } catch {
        // Ignore logs emitted by other contracts.
      }
    }

    return null;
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
    if (
      (this.mode !== 'connected' && this.mode !== 'legacy') ||
      this.tariffCents == null
    ) {
      return null;
    }
    return this.tariffCents / 100;
  }

  getEurPerEth() {
    if (this.eurPerEthRate != null && this.eurPerEthRate > 0) {
      return this.eurPerEthRate;
    }
    return this.config.chain.eurPerEth > 0 ? this.config.chain.eurPerEth : null;
  }

  getPaymentInfo() {
    return {
      asset: 'ETH',
      eurPerEth: this.getEurPerEth(),
      source:
        this.mode === 'connected'
          ? 'contract'
          : this.mode === 'legacy'
            ? 'legacy-contract'
            : this.blockchainConfigured()
              ? 'unavailable'
              : 'simulation',
      supported: this.mode === 'connected' && this.paymentSupported,
      payer: 'buyer',
      recipient: 'seller',
      gasPaidBy: 'buyer',
    };
  }

  blockchainConfigured() {
    return this.configured;
  }

  getHouseholds() {
    return this.households;
  }

  getWalletStatuses() {
    if (this.walletManager) {
      return this.walletManager.getStatuses().map((status) => {
        const household = this.households.find(
          (item) => item.chainId === status.chainId,
        );

        return {
          ...status,
          walletRegistered: household?.walletRegistered ?? false,
          status: household?.walletStatus ?? 'unregistered',
          walletNote: household?.walletNote ?? null,
          exposedWalletAddress:
            householdDefinitionByChainId(status.chainId)?.exposedWalletAddress ??
            null,
        };
      });
    }

    return this.config.chain.households.map((household) => {
      const definition = householdDefinitionByChainId(household.chainId);
      const address = household.address || null;

      return {
        householdId: household.id,
        chainId: household.chainId,
        name: household.name,
        address,
        expectedAddress: address,
        signerConfigured: Boolean(household.privateKey),
        walletRegistered: false,
        gasBalanceEth: null,
        ethBalanceEth: null,
        gasCheckedAt: null,
        gasReady: null,
        nonce: null,
        status: this.mode === 'legacy' ? 'legacy' : 'not-configured',
        walletNote:
          definition?.walletNote ??
          'Register this replacement wallet on the contract.',
        exposedWalletAddress: definition?.exposedWalletAddress ?? null,
      };
    });
  }

  getStatus() {
    const messageByStatus = {
      simulation:
        'Blockchain integration is not configured. Exchanges are recorded in the local simulation ledger and are not on-chain.',
      connected:
        'Connected to Sepolia. The buyer signs and pays the exact ETH quote; the seller receives the full payment; energy balances update in the same transaction.',
      'legacy-readonly':
        'The configured contract is the legacy owner-only deployment. It is readable for history but cannot execute buyer-paid household settlement.',
      'wallets-not-registered':
        'The RPC and contract are reachable, but the four household wallets are not all registered on-chain. No local-ledger fallback is used while a chain is configured.',
      'contract-outdated':
        'The deployed contract predates buyer-paid ETH settlement. Deploy the updated SolarChainEnergy contract and register the four replacement wallets; execution stays blocked until then.',
      'wallet-config-invalid':
        'The server cannot sign for all four households. No local-ledger fallback is used while a chain is configured; check the four HOUSEHOLD_n_PRIVATE_KEY / HOUSEHOLD_n_ADDRESS pairs.',
      'rpc-unreachable':
        'The RPC endpoint cannot be reached. No local-ledger fallback is used while a chain is configured.',
      'wrong-network':
        'The RPC is on the wrong network. SolarChain requires Sepolia chain 11155111.',
      'contract-unavailable':
        'No usable contract is available at CONTRACT_ADDRESS.',
      'abi-mismatch':
        'The deployed contract ABI does not match SolarChainEnergy v2.',
      'admin-mismatch':
        'The configured administrator does not own the contract.',
      'admin-overlap':
        'The administrator is also a household wallet. This is unsafe and blocks all execution.',
      'config-incomplete':
        'Blockchain configuration is incomplete.',
      'config-invalid':
        'Blockchain configuration is invalid.',
      'internal-error':
        'The blockchain connection failed during initialisation.',
    };

    return {
      mode: this.mode,
      status: this.connection.status,
      title: this.connection.title,
      reason: this.connection.reason,
      checks: this.connection.checks,
      configured: this.configured,
      connected: this.mode === 'connected',
      readOnly: this.mode === 'legacy',
      legacyContract: this.legacyContract,
      network: this.network,
      chainId: this.chainId,
      expectedChainId: this.config.chain.expectedChainId,
      contractAddress: this.contractAddress,
      adminAddress: this.adminAddress,
      ownerAddress: this.adminAddress,
      expectedAdminAddress: this.expectedAdminAddress,
      legacyContractAddress: this.legacyContractAddress,
      explorerUrl: this.config.chain.explorerUrl || null,
      deployment:
        this.mode === 'connected'
          ? 'household-wallets-v2'
          : this.mode === 'legacy'
            ? 'legacy-owner'
            : null,
      householdCount: this.householdCount,
      tariffCentsPerKwh: this.tariffCents,
      eurPerEth: this.getEurPerEth(),
      paymentSupported: this.paymentSupported,
      rpc: this.rpcInfo,
      contract: this.contractInfo,
      householdWallets: this.getWalletStatuses(),
      message: messageByStatus[this.connection.status] || this.connection.reason,
      lastError:
        this.connection.status === 'connected' ||
        this.connection.status === 'simulation'
          ? null
          : this.connection.reason,
    };
  }
}

export function createBlockchainService(config) {
  return new BlockchainService(config);
}
