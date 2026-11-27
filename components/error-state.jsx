'use client';

import { IconAlert, IconRefresh } from '@/components/icons';

export function ErrorState({ message, onRetry }) {
  return (
    <section className="card state-card">
      <span className="state-icon">
        <IconAlert size={20} />
      </span>
      <h2>Dashboard data unavailable</h2>
      <p>
        {message ||
          'The dashboard could not reach the SolarChain server. Check that it is running, then try again.'}
      </p>
      {onRetry ? (
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <IconRefresh />
          Try again
        </button>
      ) : null}
    </section>
  );
}
