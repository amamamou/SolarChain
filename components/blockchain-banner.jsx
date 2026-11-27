import { CopyButton } from '@/components/copy-button';
import { StatusPill } from '@/components/status-pill';
import { IconAlert, IconChain } from '@/components/icons';
import { shortAddress } from '@/lib/format';

export function BlockchainBanner({ blockchain }) {
  if (blockchain.mode === 'connected') {
    return (
      <div className="banner banner-connected connection-banner" role="status">
        <span className="banner-icon">
          <IconChain />
        </span>
        <div className="banner-copy">
          <div className="banner-title">Ethereum connected</div>
          <p className="banner-text">
            Exchanges executed with Execute exchanges are confirmed on-chain and
            reconstructed from SolarChainEnergy contract events.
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
          </div>
        </div>
        <div className="banner-side">
          <StatusPill status="confirmed">On-chain</StatusPill>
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
          <div className="banner-title">Blockchain unavailable</div>
          <p className="banner-text">
            On-chain execution is unavailable. Manual executions will use the
            local ledger and be labelled Simulated. Previously confirmed records
            remain available.
          </p>
          {blockchain.lastError ? (
            <div className="banner-detail">{blockchain.lastError}</div>
          ) : null}
        </div>
        <div className="banner-side">
          <StatusPill status="error">Local fallback</StatusPill>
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
        <div className="banner-title">Simulation ledger</div>
        <p className="banner-text">
          Blockchain integration is not configured. Exchanges are created only
          when Execute exchanges is clicked, recorded in the local ledger, and
          labelled Simulated. These records reset when the server restarts.
        </p>
      </div>
      <div className="banner-side">
        <StatusPill status="simulated">Not on-chain</StatusPill>
      </div>
    </div>
  );
}
