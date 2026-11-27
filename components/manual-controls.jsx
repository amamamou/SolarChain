'use client';

import { useState } from 'react';
import { useLive } from '@/components/live-provider';
import { IconActivity, IconAlert, IconExchange } from '@/components/icons';
import { StatusPill } from '@/components/status-pill';
import { formatTime, pluralize, workflowStatusLabel } from '@/lib/format';

async function postAction(path) {
  const response = await fetch(path, {
    method: 'POST',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `The server answered with status ${response.status}.`);
  }

  return payload;
}

function statusMeta(simulation) {
  switch (simulation?.workflowStatus) {
    case 'simulation-completed':
      return {
        pill: 'proposed',
        detail: `${pluralize(
          simulation.proposedMatchCount,
          'proposed match',
          'proposed matches',
        )} ready to execute${simulation.scenarioId ? ` · ${simulation.scenarioId}` : ''}.`,
      };
    case 'executing':
      return {
        pill: 'processing',
        detail: 'Transaction in progress. Execution controls are locked.',
      };
    case 'execution-partial':
      return {
        pill: 'processing',
        detail: `${simulation.executedMatchCount ?? 0} of ${simulation.proposedMatchCount} proposals executed. Remaining exchanges can still be executed.`,
      };
    case 'execution-completed':
      return {
        pill: 'executed',
        detail: `${pluralize(
          simulation.exchangeCount,
          'exchange',
        )} recorded${simulation.lastExecutionAt ? ` · ${formatTime(simulation.lastExecutionAt)}` : ''}.`,
      };
    case 'execution-failed':
      return {
        pill: 'error',
        detail: simulation.lastError || 'No exchange in this scenario could be completed.',
      };
    case 'error':
      return {
        pill: 'error',
        detail: simulation.lastError || 'The last action did not complete.',
      };
    default:
      return {
        pill: 'ready',
        detail: 'No scenario generated yet. Readings and balances are unchanged.',
      };
  }
}

export function ManualControls() {
  const { data, refresh } = useLive();
  const [action, setAction] = useState(null);
  const [error, setError] = useState(null);

  const simulation = data?.simulation;
  const serverBusy = Boolean(simulation?.executing);
  const busy = action != null || serverBusy;
  const hasScenario = Boolean(simulation?.scenarioId);
  const canExecute =
    hasScenario &&
    !serverBusy &&
    action == null &&
    (simulation?.pendingMatchCount ?? simulation?.proposedMatchCount ?? 0) > 0;

  const meta = statusMeta(simulation);
  const visibleError = error || (simulation?.workflowStatus === 'error' ? simulation?.lastError : null);

  async function run() {
    if (busy) return;

    setAction('simulate');
    setError(null);
    try {
      await postAction('/api/simulate');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      await refresh();
      setAction(null);
    }
  }

  async function execute() {
    if (!canExecute) return;

    setAction('execute');
    setError(null);
    try {
      await postAction('/api/execute');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      await refresh();
      setAction(null);
    }
  }

  return (
    <section className="manual-controls" aria-label="Manual simulation controls">
      <div className="manual-controls-status">
        <span className="manual-controls-icon">
          <IconActivity />
        </span>
        <div className="manual-controls-copy">
          <div className="manual-controls-title-row">
            <span className="manual-controls-title">Manual workflow</span>
            <StatusPill status={meta.pill}>
              {workflowStatusLabel(simulation?.workflowStatus)}
            </StatusPill>
          </div>
          <p className="manual-controls-detail">{meta.detail}</p>
        </div>
      </div>

      <div className="manual-controls-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={run}
          disabled={busy}
        >
          <IconActivity />
          {action === 'simulate' ? 'Running simulation…' : 'Run simulation'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={execute}
          disabled={!canExecute}
        >
          <IconExchange />
          {action === 'execute' || serverBusy
            ? 'Executing…'
            : simulation?.executionCompleted
              ? 'Execution completed'
              : 'Execute exchanges'}
        </button>
      </div>

      {visibleError ? (
        <div className="manual-controls-error" role="alert">
          <IconAlert />
          <span>{visibleError}</span>
        </div>
      ) : null}
    </section>
  );
}
