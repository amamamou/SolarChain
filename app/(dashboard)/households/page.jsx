'use client';

import { useLive } from '@/components/live-provider';
import { PageHeader } from '@/components/page-header';
import { HouseholdCard } from '@/components/household-card';
import { HouseholdsSkeleton } from '@/components/skeletons';
import { ErrorState } from '@/components/error-state';
import { StaleNotice } from '@/components/stale-notice';
import { IconAlert, IconChain, IconSun } from '@/components/icons';
import { formatTime, pluralize, windowLabel } from '@/lib/format';

export default function HouseholdsPage() {
  const { data, error, loading, refresh } = useLive();

  const header = (
    <PageHeader
      title="Households"
      description="Four virtual smart meters sharing one local solar microgrid, each with its own Ethereum signing wallet. Production and consumption come from manual simulations; token balances change only after a confirmed execution."
    />
  );

  if (loading && !data) {
    return (
      <>
        {header}
        <HouseholdsSkeleton />
      </>
    );
  }

  if (!data) {
    return (
      <>
        {header}
        <ErrorState message={error} onRetry={refresh} />
      </>
    );
  }

  const { households, blockchain } = data;
  const producers = households.filter((household) => household.role === 'producer').length;
  const consumers = households.filter((household) => household.role === 'consumer').length;

  return (
    <>
      {header}
      <StaleNotice error={error} />

      {blockchain.mode === 'legacy' ? (
        <div className="inline-notice" style={{ marginBottom: 16 }} role="status">
          <IconAlert />
          <span>
            The configured contract is the legacy owner-only deployment.
            Balances and history are readable, but new transfers need the
            buyer-paid household-wallet contract and four registered wallets.
          </span>
        </div>
      ) : blockchain.mode === 'error' ? (
        <div className="inline-notice" style={{ marginBottom: 16 }} role="status">
          <IconAlert />
          <span>
            {blockchain.title || 'Blockchain unavailable'}:{' '}
            {blockchain.reason || blockchain.lastError}. Execution is blocked and
            no local-ledger fallback is used.
          </span>
        </div>
      ) : null}

      <section className="definition-bar" aria-label="Units used on this page">
        <div className="definition-item power">
          <span className="definition-icon">
            <IconSun />
          </span>
          <div>
            <div className="definition-title">Instantaneous power · kW</div>
            <p className="definition-text">
              Production and consumption from the latest manual simulation run.
              Surplus and deficit are derived from those readings and stay
              unchanged until the next run.
            </p>
          </div>
        </div>
        <div className="definition-item credits">
          <span className="definition-icon">
            <IconChain />
          </span>
          <div>
            <div className="definition-title">Settled energy credits · kWh</div>
            <p className="definition-text">
              Token balances move between households when an exchange is
              executed. Each account has a maximum balance enforced by the
              contract.
            </p>
          </div>
        </div>
      </section>

      <div className="page-toolbar">
        <div className="toolbar-group">
          <span className="toolbar-count">
            {pluralize(households.length, 'connected meter')}
          </span>
          <span className="legend-inline">
            <span className="legend-dot production" />
            {producers} producing
          </span>
          <span className="legend-inline">
            <span className="legend-dot consumption" />
            {consumers} importing
          </span>
        </div>
        <span>
          {data.simulation.lastRunAt
            ? `Scenario ${formatTime(data.simulation.lastRunAt)}`
            : 'No scenario generated yet'}
        </span>
      </div>

      <div className="household-detail-grid">
        {households.map((household) => (
          <HouseholdCard
            key={household.id}
            household={household}
            detailed
            windowLabelText={windowLabel(data.simulation.windowHours)}
          />
        ))}
      </div>

      <p className="page-note">
        <strong>About quotas:</strong> the quota is the maximum energy-token
        balance a household may hold. Every transfer is capped by the seller&apos;s
        available token balance and the buyer&apos;s remaining quota headroom, both
        in the Node.js matching engine and in the Solidity contract.
      </p>
    </>
  );
}
