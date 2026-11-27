import { IconAlert } from '@/components/icons';

export function StaleNotice({ error }) {
  if (!error) return null;

  return (
    <div className="inline-notice warn" style={{ marginBottom: 16 }} role="status">
      <IconAlert />
      <span>
        Showing the last loaded state. No new readings or transactions are being
        generated while the connection is retried.
      </span>
    </div>
  );
}
