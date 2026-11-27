'use client';

import { useLive } from '@/components/live-provider';
import { formatTime, workflowStatusLabel } from '@/lib/format';

export function LiveStatus() {
  const { data, error, loading } = useLive();
  const simulation = data?.simulation;

  let label = 'Ready';
  let dotClass = 'is-idle';
  let detail = 'No scenario generated yet';

  if (!data && loading) {
    label = 'Connecting';
    dotClass = 'is-idle';
    detail = 'Loading server state';
  } else if (!data && error) {
    label = 'Offline';
    dotClass = 'is-error';
    detail = 'Server unreachable';
  } else if (error) {
    label = 'Reconnecting';
    dotClass = 'is-warn';
    detail = 'Retrying the server connection';
  } else if (simulation?.executing) {
    label = workflowStatusLabel('executing');
    dotClass = 'is-warn';
    detail = 'Transaction in progress';
  } else if (simulation?.workflowStatus === 'simulation-completed') {
    label = workflowStatusLabel('simulation-completed');
    dotClass = 'is-done';
    detail = `Run ${formatTime(simulation.lastRunAt)}`;
  } else if (simulation?.workflowStatus === 'execution-partial') {
    label = workflowStatusLabel('execution-partial');
    dotClass = 'is-warn';
    detail = `${simulation.executedMatchCount ?? 0} of ${simulation.proposedMatchCount} executed`;
  } else if (simulation?.workflowStatus === 'execution-completed') {
    label = workflowStatusLabel('execution-completed');
    dotClass = 'is-done';
    detail = `Executed ${formatTime(simulation.lastExecutionAt)}`;
  } else if (simulation?.workflowStatus === 'execution-failed') {
    label = workflowStatusLabel('execution-failed');
    dotClass = 'is-error';
    detail = `${simulation.failedMatchCount ?? 0} exchange(s) failed`;
  } else if (simulation?.workflowStatus === 'error') {
    label = workflowStatusLabel('error');
    dotClass = 'is-error';
    detail = 'Check the manual controls';
  }

  return (
    <div className="live-status" title={error || 'Manual workflow status'}>
      <span className={`status-dot ${dotClass}`} />
      <span className="live-copy">
        <span className="live-label">{label}</span>
        <span className="live-updated">{detail}</span>
      </span>
    </div>
  );
}
