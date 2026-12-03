import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { IconArrowRight, IconExchange } from '@/components/icons';
import { StatusPill } from '@/components/status-pill';
import { formatEth, formatKwh, formatTime } from '@/lib/format';

function compactName(name) {
  return name.replace(/\s+House$/i, '');
}

export function RecentExchanges({ transactions }) {
  return (
    <section className="card recent-card">
      <div className="card-heading">
        <div>
          <h2 className="card-title">Recent exchanges</h2>
          <p className="card-subtitle">Latest executed peer-to-peer transfers</p>
        </div>
      </div>

      {transactions.length === 0 ? (
        <div className="recent-list">
          <EmptyState
            icon={<IconExchange />}
            title="No exchanges yet"
            description="Run a simulation, then execute the proposed matches to create the first record."
          />
        </div>
      ) : (
        <div className="recent-list">
          {transactions.map((transaction) => (
            <div className="exchange-item" key={transaction.id}>
              <div className="exchange-main">
                <div className="exchange-route">
                  <span>{compactName(transaction.sellerName)}</span>
                  <IconArrowRight className="arrow" size={12} />
                  <span>{compactName(transaction.buyerName)}</span>
                </div>
                <div className="exchange-meta">
                  <span className="mono">
                    {transaction.sellerId} → {transaction.buyerId}
                  </span>
                  <span className="sep">·</span>
                  <span>{formatTime(transaction.timestamp)}</span>
                  {transaction.priceEth ? (
                    <>
                      <span className="sep">·</span>
                      <span>
                        buyer paid {formatEth(transaction.priceEth, 6)}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
              <div className="exchange-side">
                <div className="exchange-amount">
                  {formatKwh(transaction.energyKwh)}
                  <span className="unit">kWh</span>
                </div>
                <StatusPill status={transaction.status} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="recent-footer">
        <Link href="/history" className="text-link">
          View transaction history
          <IconArrowRight />
        </Link>
      </div>
    </section>
  );
}
