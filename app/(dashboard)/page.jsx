'use client';

import Link from 'next/link';
import { useLive } from '@/components/live-provider';
import { PageHeader } from '@/components/page-header';
import { SummaryStrip } from '@/components/summary-strip';
import { EnergyChart } from '@/components/energy-chart';
import { RecentExchanges } from '@/components/recent-exchanges';
import { HouseholdCard } from '@/components/household-card';
import { OverviewSkeleton } from '@/components/skeletons';
import { ErrorState } from '@/components/error-state';
import { StaleNotice } from '@/components/stale-notice';
import { ManualControls } from '@/components/manual-controls';
import { IconArrowRight } from '@/components/icons';
import { formatKw, windowLabel } from '@/lib/format';

export default function OverviewPage() {
  const { data, error, loading, refresh } = useLive();

  const header = (
    <PageHeader
      title="Microgrid overview"
      description="On-demand production, consumption and peer-to-peer energy flows across four connected households."
    />
  );

  if (loading && !data) {
    return (
      <>
        {header}
        <OverviewSkeleton />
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

  const { summary, chart, households, recentTransactions, simulation } = data;

  return (
    <>
      {header}
      <StaleNotice error={error} />
      <ManualControls />
      <SummaryStrip summary={summary} />

      <div className="overview-grid">
        <section className="card chart-card">
          <div className="card-heading">
            <div>
              <h2 className="card-title">Energy flow</h2>
              <p className="card-subtitle">
                Production and consumption across the microgrid
              </p>
            </div>
            <div className="chart-legend" aria-label="Chart legend">
              <span className="legend-item">
                <span className="legend-dot production" />
                Production
                <span className="legend-value">{formatKw(summary.productionKw)} kW</span>
              </span>
              <span className="legend-item">
                <span className="legend-dot consumption" />
                Consumption
                <span className="legend-value">
                  {formatKw(summary.consumptionKw)} kW
                </span>
              </span>
            </div>
          </div>

          <EnergyChart data={chart} />

          <div className="chart-footer">
            <span>One point per completed simulation run</span>
            <span className="mono">{windowLabel(simulation.windowHours)}</span>
          </div>
        </section>

        <RecentExchanges transactions={recentTransactions} />
      </div>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Households</h2>
            <p>Scenario meter readings and energy-token balances</p>
          </div>
          <Link href="/households" className="text-link">
            View all households
            <IconArrowRight />
          </Link>
        </div>

        <div className="household-grid">
          {households.map((household) => (
            <HouseholdCard
              key={household.id}
              household={household}
              windowLabelText={windowLabel(simulation.windowHours)}
            />
          ))}
        </div>
      </section>

      <p className="page-note">
        <strong>Reading the dashboard:</strong> power values come from the most
        recent manual simulation run and stay unchanged until you click Run
        simulation again. Energy tokens and history change only after Execute
        exchanges succeeds, over a {windowLabel(simulation.windowHours)}.
      </p>
    </>
  );
}
