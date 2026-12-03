'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Home,
  Loader2,
  Play,
  Sun,
  Wallet,
} from 'lucide-react';
import { useLive } from '@/components/live-provider';
import { EmptyState } from '@/components/empty-state';
import { StatusPill } from '@/components/status-pill';
import {
  executionModeLabel,
  formatCost,
  formatEth,
  formatKwh,
  formatKw,
  formatTime,
  shortAddress,
  shortHash,
  workflowStatusLabel,
} from '@/lib/format';

function compactName(name) {
  return String(name || '').replace(/\s+House$/i, '');
}

async function postJson(path, body) {
  const options = {
    method: 'POST',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  };

  if (body != null) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `The server answered with status ${response.status}.`);
  }

  return payload;
}

const MATCH_STATUS = {
  proposed: {
    label: 'Proposed',
    detail: 'Ready to execute',
    Icon: Clock3,
    className: 'proposed',
  },
  processing: {
    label: 'Processing',
    detail: 'Submitting transaction…',
    Icon: Loader2,
    className: 'processing',
  },
  executed: {
    label: 'Executed',
    detail: 'Completed successfully',
    Icon: CheckCircle2,
    className: 'executed',
  },
  failed: {
    label: 'Failed',
    detail: 'Not executed',
    Icon: AlertCircle,
    className: 'failed',
  },
};

const STEP_BY_STATUS = {
  ready: 0,
  'simulation-completed': 1,
  executing: 2,
  'execution-partial': 2,
  error: 2,
  'execution-completed': 3,
};

const WORKFLOW_STEPS = ['Simulation', 'Review', 'Execute', 'Results'];

function modeLabel(blockchain) {
  if (blockchain?.mode === 'connected') {
    return `On-chain · ${blockchain.network || 'Ethereum'} · buyer pays`;
  }

  if (blockchain?.mode === 'legacy') {
    return 'Legacy contract · read-only';
  }

  if (blockchain?.mode === 'error') {
    return 'On-chain unavailable · execution blocked';
  }

  return 'Simulation ledger · not on-chain';
}

function isRetryable(match) {
  return (
    match.status === 'proposed' ||
    (match.status === 'failed' && match.retryable !== false)
  );
}

function ProposalRow({
  match,
  busy,
  action,
  explorerUrl,
  onExecute,
  sellerWallet,
  buyerWallet,
  readOnly,
  executionBlocked,
  chainConnected,
}) {
  const meta = MATCH_STATUS[match.status] || MATCH_STATUS.proposed;
  const StatusIcon = meta.Icon;
  const isBusyMatch = action === `match:${match.id}` || match.status === 'processing';
  const canExecute = !busy && !readOnly && !executionBlocked && isRetryable(match);
  const explorerLink =
    explorerUrl && match.txHash ? `${explorerUrl}/tx/${match.txHash}` : null;

  return (
    <article className={`proposal-row is-${meta.className}`}>
      <div className="proposal-main">
        <div className="proposal-route">
          <span className="proposal-party">
            <span className="party-icon seller">
              <Sun />
            </span>
            <span className="party-copy">
              <strong>{compactName(match.sellerName)}</strong>
              <small>{match.sellerId} · Seller</small>
              <small className="proposal-wallet" title={sellerWallet || undefined}>
                {sellerWallet
                  ? `${shortAddress(sellerWallet, 6, 4)} · receives ETH`
                  : 'Seller wallet unavailable'}
              </small>
            </span>
          </span>

          <span className="proposal-transfer" aria-label="transfers to">
            <ArrowRight />
          </span>

          <span className="proposal-party">
            <span className="party-icon buyer">
              <Home />
            </span>
            <span className="party-copy">
              <strong>{compactName(match.buyerName)}</strong>
              <small>{match.buyerId} · Buyer</small>
              <small className="proposal-wallet" title={buyerWallet || undefined}>
                {buyerWallet
                  ? `${shortAddress(buyerWallet, 6, 4)} · pays + signs`
                  : 'No buyer wallet'}
              </small>
            </span>
          </span>
        </div>

        <div className="proposal-facts">
          <div className="proposal-fact">
            <span>Energy</span>
            <strong>{formatKwh(match.energyKwh)} kWh</strong>
          </div>
          <div className="proposal-fact">
            <span>
              <Wallet />
              Billing
            </span>
            <strong>{formatCost(match.estimatedCostEur)}</strong>
          </div>
          <div className="proposal-fact">
            <span>ETH payment</span>
            <strong>
              {match.payment
                ? formatEth(match.payment.priceEth, 6)
                : chainConnected
                  ? 'Quote at execution'
                  : 'No ETH (simulated)'}
            </strong>
          </div>
        </div>
      </div>

      <div className="proposal-status" title={match.error || meta.detail}>
        <StatusIcon className={isBusyMatch ? 'spin' : undefined} />
        <span>
          <strong>{meta.label}</strong>
          <small>{match.error || meta.detail}</small>
        </span>
      </div>

      <div className="proposal-action">
        {match.status === 'executed' ? (
          <span className="proposal-done">
            <CheckCircle2 />
            Executed
          </span>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-compact"
            onClick={() => onExecute(match.id)}
            disabled={!canExecute}
          >
            {isBusyMatch ? <Loader2 className="spin" /> : null}
            {readOnly
              ? 'Legacy read-only'
              : executionBlocked
                ? 'Execution blocked'
                : isBusyMatch
                  ? 'Executing…'
                  : match.status === 'failed'
                    ? 'Retry exchange'
                    : 'Execute exchange'}
          </button>
        )}
      </div>

      {match.status === 'executed' ? (
        <div className="proposal-detail">
          {match.txHash ? (
            <>
              <span>Confirmed on-chain</span>
              {explorerLink ? (
                <a href={explorerLink} target="_blank" rel="noreferrer">
                  {shortHash(match.txHash)}
                  <ArrowUpRight />
                </a>
              ) : (
                <code title={match.txHash}>{shortHash(match.txHash)}</code>
              )}
              {match.transaction?.priceEth != null ? (
                <span>
                  Buyer paid {formatEth(match.transaction.priceEth, 6)} to the
                  seller wallet
                </span>
              ) : null}
            </>
          ) : (
            <span>
              Simulated record · no blockchain hash · no ETH payment
              {match.executedAt ? ` · ${formatTime(match.executedAt)}` : ''}
            </span>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function ExchangeWorkspace() {
  const { data, refresh } = useLive();
  const [action, setAction] = useState(null);
  const [error, setError] = useState(null);
  const [summary, setSummary] = useState(null);
  const actionRef = useRef(false);

  const simulation = data?.simulation;
  const blockchain = data?.blockchain;
  const proposedMatches = data?.proposedMatches ?? [];
  const recentTransactions = data?.recentTransactions ?? [];
  const households = data?.households ?? [];
  const summaryData = data?.summary;
  const windowHours = simulation?.windowHours ?? 0.25;
  const hasScenario = Boolean(simulation?.scenarioId);
  const serverBusy = Boolean(simulation?.executing);
  const busy = action != null || serverBusy;
  const executionMode = simulation?.executionMode ?? 'manual';
  const readOnly = blockchain?.mode === 'legacy';
  const executionBlocked = blockchain?.mode === 'error';
  const automaticReady =
    executionMode === 'automatic' && blockchain?.mode === 'connected';

  const stepIndex = STEP_BY_STATUS[simulation?.workflowStatus] ?? 0;
  const pendingCount = simulation?.pendingMatchCount ?? 0;
  const executedCount = simulation?.executedMatchCount ?? 0;
  const failedCount = simulation?.failedMatchCount ?? 0;
  const canExecuteAll =
    hasScenario && pendingCount > 0 && !busy && !readOnly && !executionBlocked;

  const sellers = households.filter((household) => household.surplusKw > 0.05);
  const buyers = households.filter((household) => household.deficitKw > 0.05);
  const surplusKw = sellers.reduce((sum, household) => sum + household.surplusKw, 0);
  const deficitKw = buyers.reduce((sum, household) => sum + household.deficitKw, 0);

  function begin(nextAction) {
    if (actionRef.current) return false;
    actionRef.current = true;
    setAction(nextAction);
    setError(null);
    return true;
  }

  function finish() {
    actionRef.current = false;
    setAction(null);
  }

  async function changeMode(mode) {
    if (busy || mode === executionMode || !begin(`mode:${mode}`)) return;

    try {
      await postJson('/api/execution-mode', { mode });
      setSummary(null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      await refresh();
      finish();
    }
  }

  async function runSimulation() {
    if (busy || !begin('simulate')) return;

    try {
      const result = await postJson('/api/simulate');
      const auto = result.autoExecution;

      if (auto) {
        setSummary({
          executed: auto.executed ?? 0,
          failed: auto.failed ?? 0,
          error: auto.error ?? null,
        });
        if (auto.error) setError(auto.error);
      } else {
        setSummary(null);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      await refresh();
      finish();
    }
  }

  async function executeMatch(matchId) {
    if (busy || !begin(`match:${matchId}`)) return;

    try {
      const result = await postJson('/api/execute-match', { matchId });
      setSummary(
        result.ok
          ? null
          : { executed: 0, failed: 1, error: result.error },
      );
      if (!result.ok && result.error) setError(result.error);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      await refresh();
      finish();
    }
  }

  async function executeAll() {
    if (!canExecuteAll || !begin('all')) return;

    try {
      const result = await postJson('/api/execute');
      setSummary({
        executed: result.executed ?? 0,
        failed: result.failed ?? 0,
        error: result.error ?? null,
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      await refresh();
      finish();
    }
  }

  return (
    <>
      <section className="exchange-workflow" aria-label={`${executionModeLabel(executionMode)} workflow`}>
        <div className="workflow-heading">
          <div>
            <p className="eyebrow">{executionModeLabel(executionMode)} workflow</p>
            <h2>
              {automaticReady
                ? 'Simulate, pay from the buyer wallet, and confirm'
                : 'Run a scenario, then settle each exchange'}
            </h2>
            <p className="workflow-detail">
              {hasScenario
                ? `${simulation.scenarioId} · ${workflowStatusLabel(simulation.workflowStatus)}${simulation.lastRunAt ? ` · ${formatTime(simulation.lastRunAt)}` : ''}`
                : 'No scenario generated yet. Readings and balances are unchanged.'}
            </p>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={runSimulation}
            disabled={busy}
          >
            {action === 'simulate' ? <Loader2 className="spin" /> : <Play />}
            {action === 'simulate'
              ? 'Running simulation…'
              : automaticReady
                ? 'Run simulation & execute'
                : 'Run simulation'}
          </button>
        </div>

        <div className="execution-mode-control">
          <div>
            <span className="execution-mode-label">Execution mode</span>
            <span className="execution-mode-note">
              {automaticReady
                ? 'Valid proposals execute immediately; each buyer wallet signs, pays the seller and covers gas.'
                : executionMode === 'automatic'
                  ? 'Automatic execution needs the buyer-paid household-wallet contract to be connected.'
                  : 'Review each proposal, then let the buyer wallet pay the seller manually.'}
            </span>
          </div>
          <div className="segmented-control" role="group" aria-label="Execution mode">
            <button
              type="button"
              className={executionMode === 'automatic' ? 'is-active' : ''}
              onClick={() => changeMode('automatic')}
              disabled={busy}
              aria-pressed={executionMode === 'automatic'}
            >
              Automatic
            </button>
            <button
              type="button"
              className={executionMode === 'manual' ? 'is-active' : ''}
              onClick={() => changeMode('manual')}
              disabled={busy}
              aria-pressed={executionMode === 'manual'}
            >
              Manual
            </button>
          </div>
        </div>

        <ol className="workflow-steps" aria-label="Workflow progress">
          {WORKFLOW_STEPS.map((label, index) => (
            <li
              key={label}
              className={
                index < stepIndex ? 'is-done' : index === stepIndex ? 'is-current' : ''
              }
              aria-current={index === stepIndex ? 'step' : undefined}
            >
              <span className="step-index">{index < stepIndex ? <CheckCircle2 /> : index + 1}</span>
              <span>{label}</span>
            </li>
          ))}
        </ol>

        <div className="workflow-foot">
          <span className="workflow-mode">{modeLabel(blockchain)}</span>
          <span className="workflow-meta">
            {hasScenario
              ? `${proposedMatches.length} proposal${proposedMatches.length === 1 ? '' : 's'} · ${executedCount} executed${failedCount ? ` · ${failedCount} failed` : ''}`
              : automaticReady
                ? 'One scenario per click · buyer wallets pay valid proposals automatically'
                : 'One scenario per click · nothing executes automatically'}
          </span>
        </div>

        {error ? (
          <div className="inline-alert" role="alert">
            <AlertCircle />
            <span>{error}</span>
          </div>
        ) : null}
      </section>

      <section className="exchange-balance" aria-label="Available surplus and open deficit">
        <div className="balance-item">
          <span className="balance-icon supply">
            <Sun />
          </span>
          <div>
            <span className="balance-label">Available surplus</span>
            <strong>
              {formatKw(surplusKw)} <small>kW</small>
            </strong>
            <span className="balance-note">
              {formatKwh(surplusKw * windowHours)} kWh this window
            </span>
          </div>
        </div>
        <div className="balance-item">
          <span className="balance-icon demand">
            <Home />
          </span>
          <div>
            <span className="balance-label">Open deficit</span>
            <strong>
              {formatKw(deficitKw)} <small>kW</small>
            </strong>
            <span className="balance-note">
              {formatKwh(deficitKw * windowHours)} kWh this window
            </span>
          </div>
        </div>
        <div className="balance-item is-quiet">
          <span className="balance-icon token">
            <Wallet />
          </span>
          <div>
            <span className="balance-label">Exchanged</span>
            <strong>
              {formatKwh(summaryData?.exchangedKwh ?? simulation?.totalExchangedKwh ?? 0)}{' '}
              <small>kWh</small>
            </strong>
            <span className="balance-note">
              {simulation?.exchangeCount ?? 0} recorded transfer
              {(simulation?.exchangeCount ?? 0) === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </section>

      <section className="card proposal-card" aria-label="Proposed exchanges">
        <div className="card-heading">
          <div>
            <h2 className="card-title">Proposed exchanges</h2>
            <p className="card-subtitle">Review each transfer before execution</p>
          </div>
          <StatusPill status={pendingCount > 0 ? 'proposed' : 'executed'}>
            {pendingCount > 0
              ? `${pendingCount} pending`
              : `${executedCount} executed`}
          </StatusPill>
        </div>

        {proposedMatches.length === 0 ? (
          <div className="card-body">
            <EmptyState
              icon={<Clock3 />}
              title="No proposals yet"
              description={
                hasScenario
                  ? 'This scenario has no valid pair after balance and quota checks.'
                  : 'Run a simulation to calculate one scenario for the four households.'
              }
            />
          </div>
        ) : (
          <div className="proposal-list">
            {proposedMatches.map((match) => (
              <ProposalRow
                key={match.id}
                match={match}
                busy={busy}
                action={action}
                explorerUrl={blockchain?.explorerUrl}
                onExecute={executeMatch}
                readOnly={readOnly}
                executionBlocked={executionBlocked}
                chainConnected={blockchain?.mode === 'connected'}
                sellerWallet={
                  households.find((household) => household.id === match.sellerId)
                    ?.walletAddress
                }
                buyerWallet={
                  households.find((household) => household.id === match.buyerId)
                    ?.walletAddress
                }
              />
            ))}
          </div>
        )}

        {summary ? (
          <div
            className={`execution-summary${summary.failed > 0 ? ' has-failures' : ''}`}
            role="status"
          >
            {summary.failed > 0 ? <AlertCircle /> : <CheckCircle2 />}
            <span>
              <strong>
                {summary.executed} executed · {summary.failed} failed
              </strong>
              {summary.error ? <small>{summary.error}</small> : null}
            </span>
          </div>
        ) : null}

        <div className="proposal-footer">
          <div>
            <strong>Execute the rest together</strong>
            <span>
              Each buyer wallet rechecks ETH funds, energy balance and quota
              before signing.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={executeAll}
            disabled={!canExecuteAll}
          >
            {action === 'all' ? <Loader2 className="spin" /> : null}
            {readOnly
              ? 'Legacy contract read-only'
              : executionBlocked
                ? 'Execution blocked'
                : action === 'all'
                  ? 'Executing remaining…'
                  : 'Execute all remaining exchanges'}
          </button>
        </div>
      </section>

      <section className="card exchange-recent" aria-label="Recently executed exchanges">
        <div className="card-heading">
          <div>
            <h2 className="card-title">Recently executed</h2>
            <p className="card-subtitle">Latest recorded transfers</p>
          </div>
          <Link href="/history" className="text-link">
            All transactions
            <ArrowUpRight />
          </Link>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="card-body">
            <EmptyState
              icon={<CheckCircle2 />}
              title="Nothing executed yet"
              description="Executed exchanges will appear here and in the full history."
            />
          </div>
        ) : (
          <div className="recent-list">
            {recentTransactions.slice(0, 3).map((transaction) => (
              <div className="recent-entry" key={transaction.id}>
                <div className="recent-route">
                  <strong>
                    {compactName(transaction.sellerName)}
                    <ArrowRight />
                    {compactName(transaction.buyerName)}
                  </strong>
                  <small>
                    {transaction.id} · {formatTime(transaction.timestamp)}
                    {transaction.txHash ? ` · ${shortHash(transaction.txHash)}` : ''}
                  </small>
                </div>
                <div className="recent-value">
                  <strong>{formatKwh(transaction.energyKwh)} kWh</strong>
                  {transaction.priceEth ? (
                    <small>
                      {formatEth(transaction.priceEth, 6)} → seller
                    </small>
                  ) : null}
                  <StatusPill status={transaction.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
