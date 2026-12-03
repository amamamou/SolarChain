import { CopyButton } from '@/components/copy-button';
import { RoleBadge } from '@/components/status-pill';
import {
  formatEth,
  formatKwh,
  formatKw,
  formatPercent,
  shortAddress,
  walletStatusLabel,
} from '@/lib/format';

function primaryState(household) {
  if (household.surplusKw > 0.05) {
    return {
      tone: 'is-producer',
      label: 'Surplus',
      value: formatKw(household.surplusKw, { sign: true }),
    };
  }

  if (household.deficitKw > 0.05) {
    return {
      tone: 'is-consumer',
      label: 'Deficit',
      value: formatKw(household.deficitKw),
    };
  }

  return {
    tone: 'is-balanced',
    label: 'Balanced',
    value: '0.0',
  };
}

export function HouseholdCard({
  household,
  detailed = false,
  windowLabelText = '15-min window',
}) {
  const state = primaryState(household);
  const hasTokenBalance = household.tokenBalanceKwh != null;
  const quotaHigh = (household.quotaUsedPct ?? 0) >= 85;
  const productionPct = Math.min(
    100,
    (household.productionKw / household.capacityKw) * 100,
  );
  const consumptionPct = Math.min(
    100,
    (household.consumptionKw / household.maxLoadKw) * 100,
  );

  return (
    <article
      className={`household-card ${state.tone}${detailed ? ' is-detailed' : ''}`}
    >
      <div className="household-head">
        <div>
          <span className="household-id">{household.id}</span>
          <h3 className="household-name">{household.name}</h3>
        </div>
        <RoleBadge role={household.role} />
      </div>

      <div className="household-primary">
        <span className="household-primary-label">{state.label}</span>
        <div className="household-primary-value">
          {state.value}
          <small>kW</small>
        </div>
      </div>

      {detailed ? (
        <div className="household-meters">
          <div>
            <div className="meter-row-head">
              <span>Production</span>
              <strong>
                {formatKw(household.productionKw)}
                <span className="unit">kW</span>
              </strong>
            </div>
            <div
              className="meter-track"
              role="progressbar"
              aria-label={`${household.name} production relative to capacity`}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={Math.round(productionPct)}
            >
              <div
                className="meter-fill production"
                style={{ width: `${productionPct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="meter-row-head">
              <span>Consumption</span>
              <strong>
                {formatKw(household.consumptionKw)}
                <span className="unit">kW</span>
              </strong>
            </div>
            <div
              className="meter-track"
              role="progressbar"
              aria-label={`${household.name} consumption relative to maximum load`}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={Math.round(consumptionPct)}
            >
              <div
                className="meter-fill consumption"
                style={{ width: `${consumptionPct}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="household-pair">
          <div>
            <div className="household-stat-label">Production</div>
            <div className="household-stat-value">
              {formatKw(household.productionKw)}
              <span className="unit">kW</span>
            </div>
          </div>
          <div>
            <div className="household-stat-label">Consumption</div>
            <div className="household-stat-value">
              {formatKw(household.consumptionKw)}
              <span className="unit">kW</span>
            </div>
          </div>
        </div>
      )}

      {detailed ? (
        <div className="household-metrics">
          <div>
            <div className="metric-cell-label">Surplus</div>
            <div
              className={`metric-cell-value${household.surplusKw > 0.05 ? ' positive' : ''}`}
            >
              {formatKw(household.surplusKw)}
              <span className="unit">kW</span>
            </div>
          </div>
          <div>
            <div className="metric-cell-label">Deficit</div>
            <div
              className={`metric-cell-value${household.deficitKw > 0.05 ? ' negative' : ''}`}
            >
              {formatKw(household.deficitKw)}
              <span className="unit">kW</span>
            </div>
          </div>
          <div>
            <div className="metric-cell-label">Energy balance</div>
            <div
              className={`metric-cell-value${
                household.energyBalanceKwh > 0.005
                  ? ' positive'
                  : household.energyBalanceKwh < -0.005
                    ? ' negative'
                    : ''
              }`}
            >
              {formatKwh(household.energyBalanceKwh, { sign: true })}
              <span className="unit">kWh</span>
            </div>
            <div className="metric-cell-note">Per {windowLabelText}</div>
          </div>
        </div>
      ) : null}

      <div className="household-token">
        <div className="household-token-row">
          <span className="household-token-label">Energy tokens</span>
          <span className="household-token-value">
            {hasTokenBalance ? formatKwh(household.tokenBalanceKwh) : '—'}
            {hasTokenBalance ? <span className="unit">kWh</span> : null}
          </span>
        </div>

        {hasTokenBalance ? (
          <>
            <div
              className="quota-track"
              role="progressbar"
              aria-label={`${household.name} energy-token quota usage`}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={household.quotaUsedPct ?? 0}
            >
              <div
                className={`quota-fill${quotaHigh ? ' is-high' : ''}`}
                style={{ width: `${household.quotaUsedPct ?? 0}%` }}
              />
            </div>
            <div className="household-token-note">
              <span>
                {formatPercent(household.quotaUsedPct)} of{' '}
                {formatKwh(household.quotaKwh)} kWh quota
              </span>
              {detailed ? (
                <strong>Max {formatKwh(household.quotaKwh)} kWh</strong>
              ) : null}
            </div>
          </>
        ) : (
          <div className="household-token-note">
            On-chain balances unavailable
          </div>
        )}
      </div>

      <div className="household-wallet">
        <div className="household-wallet-head">
          <span className="household-wallet-label">Household wallet</span>
          <span
            className={`wallet-state wallet-state-${household.walletStatus || 'not-configured'}`}
          >
            {walletStatusLabel(household.walletStatus)}
          </span>
        </div>

        {household.walletAddress ? (
          <div className="household-wallet-address">
            <span className="mono" title={household.walletAddress}>
              {shortAddress(household.walletAddress, 8, 6)}
            </span>
            <CopyButton
              value={household.walletAddress}
              label="household wallet address"
            />
          </div>
        ) : (
          <div className="household-wallet-empty">No wallet configured</div>
        )}

        <div className="household-wallet-meta">
          <span>
            {household.ethBalanceEth == null
              ? 'ETH balance unknown'
              : formatEth(household.ethBalanceEth)}
          </span>
          <span>
            {household.walletRegistered
              ? 'Registered on-chain'
              : 'Not registered on-chain'}
          </span>
        </div>

        <div className="household-wallet-meta">
          <span>
            {household.role === 'consumer'
              ? 'Buyer pays energy + gas'
              : household.role === 'producer'
                ? 'Seller receives ETH'
                : 'Can buy or sell'}
          </span>
        </div>

        {household.walletNote && !household.walletAddress ? (
          <p className="household-wallet-note">{household.walletNote}</p>
        ) : null}
      </div>
    </article>
  );
}
