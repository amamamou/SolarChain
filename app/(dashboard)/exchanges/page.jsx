'use client';

import { useLive } from '@/components/live-provider';
import { PageHeader } from '@/components/page-header';
import { ExchangesSkeleton } from '@/components/skeletons';
import { ErrorState } from '@/components/error-state';
import { StaleNotice } from '@/components/stale-notice';
import { ExchangeWorkspace } from '@/components/exchange-workspace';

export default function ExchangesPage() {
  const { data, error, loading, refresh } = useLive();

  const header = (
    <PageHeader
      title="Energy exchanges"
      description="Generate one scenario, review each proposed transfer, then execute exchanges individually or together."
    />
  );

  if (loading && !data) {
    return (
      <>
        {header}
        <ExchangesSkeleton />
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

  return (
    <>
      {header}
      <StaleNotice error={error} />
      <ExchangeWorkspace />
    </>
  );
}
