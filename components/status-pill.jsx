import { AlertCircle, CheckCircle2, Clock3 } from 'lucide-react';
import { transactionStatusLabel } from '@/lib/format';

const variantByStatus = {
  confirmed: 'confirmed',
  simulated: 'simulated',
  queued: 'queued',
  pending: 'processing',
  unverified: 'error',
  proposed: 'proposed',
  processing: 'processing',
  executed: 'executed',
  ready: 'ready',
  error: 'error',
  failed: 'error',
};

const iconByVariant = {
  confirmed: CheckCircle2,
  executed: CheckCircle2,
  error: AlertCircle,
  proposed: Clock3,
  processing: Clock3,
  queued: Clock3,
  ready: Clock3,
};

export function StatusPill({ status, children }) {
  const variant = variantByStatus[status] || 'queued';
  const Icon = iconByVariant[variant];

  return (
    <span className={`pill pill-${variant}`}>
      {Icon ? <Icon /> : <span className="status-dot" />}
      {children || transactionStatusLabel(status)}
    </span>
  );
}

const roleCopy = {
  producer: { label: 'Producer', className: 'role-producer' },
  consumer: { label: 'Consumer', className: 'role-consumer' },
  balanced: { label: 'Balanced', className: 'role-balanced' },
};

export function RoleBadge({ role }) {
  const copy = roleCopy[role] || roleCopy.balanced;

  return (
    <span className={`role-badge ${copy.className}`}>
      <span className="status-dot" />
      {copy.label}
    </span>
  );
}
