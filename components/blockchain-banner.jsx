import { CopyButton } from '@/components/copy-button';
import { StatusPill } from '@/components/status-pill';
import { IconAlert, IconChain } from '@/components/icons';
import { shortAddress } from '@/lib/format';

const STATUS_BADGE = {
  'rpc-unreachable': 'RPC offline',
  'wrong-network': 'Wrong network',
  'contract-unavailable': 'No contract',
  'abi-mismatch': 'ABI mismatch',
  'contract-outdated': 'Redeploy needed',
  'wallets-not-registered': 'Wallets unregistered',
  'wallet-config-invalid': 'Wallet config invalid',
  'admin-mismatch': 'Admin mismatch',
  'admin-overlap': 'Unsafe admin',
  'config-incomplete': 'Config incomplete',
  'config-invalid': 'Config invalid',
  'internal-error': 'Connection error',
};

function failureBadge(blockchain) {
  return STATUS_BADGE[blockchain.status] || 'Execution blocked';
}

export function BlockchainBanner({ blockchain }) {
  if (blockchain.mode === 'connected') {
    return (
      <div className="banner banner-connected connection-banner" role="status">
        <span className="banner-icon">
          <IconChain />
        </span>
        <div className="banner-copy">
          <div className="banner-title">Sepolia connected · buyer-paid settlement</div>
          <p className="banner-text">
            The buyer&apos;s household wallet signs and pays the exact ETH quote.
            The seller&apos;s registered wallet receives the full payment in the
            same transaction, and both energy balances update atomically. The
            administrator never receives household payments.
          </p>
          <div className="banner-detail">
            <span className="mono">
              {shortAddress(blockchain.contractAddress, 10, 8)}
            </span>
            <CopyButton
              value={blockchain.contractAddress}
              label="contract address"
            />
            <span>· {blockchain.network}</span>
            <span>
              · 1 ETH = {blockchain.eurPerEth ?? '—'} EUR
            </span>
          </div>
        </div>
        <div className="banner-side">
          <StatusPill status="confirmed">On-chain · buyer-paid</StatusPill>
        </div>
      </div>
    );
  }

  if (blockchain.mode === 'legacy') {
    return (
      <div className="banner banner-simulation connection-banner" role="status">
        <span className="banner-icon">
          <IconAlert />
        </span>
        <div className="banner-copy">
          <div className="banner-title">Legacy contract · read-only</div>
          <p className="banner-text">
            The configured contract is the old owner-only deployment. Its history
            is preserved and labelled Legacy, but it cannot move SepoliaETH from
            a buyer to a seller. Deploy the buyer-paid SolarChainEnergy contract,
            register the four wallets, then update CONTRACT_ADDRESS and
            CHAIN_FROM_BLOCK.
          </p>
          <div className="banner-detail">
            <span className="mono">
              {shortAddress(blockchain.contractAddress, 10, 8)}
            </span>
            <CopyButton
              value={blockchain.contractAddress}
              label="legacy contract address"
            />
            <span>· {blockchain.network}</span>
          </div>
        </div>
        <div className="banner-side">
          <StatusPill status="simulated">Legacy · read-only</StatusPill>
        </div>
      </div>
    );
  }

  if (blockchain.mode === 'error') {
    return (
      <div className="banner banner-error connection-banner" role="status">
        <span className="banner-icon">
          <IconAlert />
        </span>
        <div className="banner-copy">
          <div className="banner-title">
            {blockchain.title || 'Blockchain unavailable'}
          </div>
          <p className="banner-text">
            {blockchain.reason || blockchain.lastError}
          </p>
          <p className="banner-text">
            Execution is blocked. No local-ledger transaction is created and no
            SepoliaETH is moved while the configured chain is unhealthy.
          </p>
          {blockchain.contractAddress ? (
            <div className="banner-detail">
              <span className="mono">
                {shortAddress(blockchain.contractAddress, 10, 8)}
              </span>
              <CopyButton
                value={blockchain.contractAddress}
                label="contract address"
              />
              {blockchain.network ? <span>· {blockchain.network}</span> : null}
            </div>
          ) : null}
        </div>
        <div className="banner-side">
          <StatusPill status="error">{failureBadge(blockchain)}</StatusPill>
        </div>
      </div>
    );
  }

  return (
    <div className="banner banner-simulation connection-banner" role="status">
      <span className="banner-icon">
        <IconChain />
      </span>
      <div className="banner-copy">
        <div className="banner-title">Simulation mode · no contract configured</div>
        <p className="banner-text">
          Blockchain integration is not configured. Exchanges are local
          simulation records with no blockchain hash and no ETH payment. They are
          labelled Simulated and are never presented as on-chain.
        </p>
      </div>
      <div className="banner-side">
        <StatusPill status="simulated">Not on-chain</StatusPill>
      </div>
    </div>
  );
}
