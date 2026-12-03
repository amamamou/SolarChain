const numberFormat = new Intl.NumberFormat('en-GB');
const decimalFormat = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const oneDecimalFormat = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const currencyFormat = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatKw(value, { sign = false } = {}) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const number = Number(value);
  const prefix = sign && number > 0.005 ? '+' : number < -0.005 ? '−' : '';
  return `${prefix}${oneDecimalFormat.format(Math.abs(number))}`;
}

export function formatKwh(value, { sign = false, digits = 2 } = {}) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const number = Number(value);
  const prefix = sign && number > 0.005 ? '+' : number < -0.005 ? '−' : '';
  const formatter = digits === 1 ? oneDecimalFormat : decimalFormat;
  return `${prefix}${formatter.format(Math.abs(number))}`;
}

export function formatCost(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return currencyFormat.format(Number(value));
}

export function formatTariff(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return `${currencyFormat.format(Number(value))}/kWh`;
}

export function formatPercent(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return `${numberFormat.format(Number(value))}%`;
}

export function formatTime(iso, { seconds = true } = {}) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hour12: false,
  });
}

export function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

export function formatRelative(timestamp) {
  if (!timestamp) return 'just now';
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 2) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

export function shortAddress(value, leading = 6, trailing = 4) {
  if (!value) return '—';
  if (value.length <= leading + trailing + 2) return value;
  return `${value.slice(0, leading)}…${value.slice(-trailing)}`;
}

export function shortHash(value) {
  return shortAddress(value, 8, 6);
}

export function formatEth(value, digits = 4) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toFixed(digits)} ETH`;
}

export function transactionStatusLabel(status) {
  if (status === 'confirmed') return 'Confirmed';
  if (status === 'simulated') return 'Simulated';
  if (status === 'pending') return 'Pending';
  if (status === 'unverified') return 'Unverified';
  if (status === 'queued') return 'Queued';
  if (status === 'proposed') return 'Proposed';
  if (status === 'processing') return 'Processing';
  if (status === 'executed') return 'Executed';
  if (status === 'failed') return 'Failed';
  return status || 'Unknown';
}

export function walletStatusLabel(status) {
  switch (status) {
    case 'ready':
      return 'Wallet ready';
    case 'low-gas':
      return 'Needs SepoliaETH';
    case 'unregistered':
      return 'Not registered';
    case 'signer-missing':
      return 'No signer';
    case 'mismatch':
      return 'Address mismatch';
    case 'legacy':
      return 'Legacy contract';
    case 'configured':
      return 'Configured';
    case 'not-configured':
      return 'Not configured';
    default:
      return status || 'Unknown';
  }
}

export function deploymentLabel(deployment) {
  switch (deployment) {
    case 'current':
      return 'Sepolia';
    case 'legacy':
      return 'Legacy';
    case 'local':
      return 'Local';
    default:
      return '—';
  }
}

export function executionModeLabel(mode) {
  return mode === 'automatic' ? 'Automatic' : 'Manual';
}

export function workflowStatusLabel(status) {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'simulation-completed':
      return 'Simulation completed';
    case 'executing':
      return 'Processing';
    case 'execution-partial':
      return 'Partially executed';
    case 'execution-completed':
      return 'Execution completed';
    case 'execution-failed':
      return 'Execution failed';
    case 'error':
      return 'Action failed';
    default:
      return status || 'Ready';
  }
}

export function windowLabel(hours) {
  if (hours == null) return '—';
  const minutes = Math.round(hours * 60);
  if (minutes < 60) return `${minutes}-min window`;
  return `${hours}-hour window`;
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}
