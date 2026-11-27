'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { BlockchainBanner } from '@/components/blockchain-banner';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { HistorySkeleton } from '@/components/skeletons';
import { StatusPill } from '@/components/status-pill';
import { CopyButton } from '@/components/copy-button';
import { StaleNotice } from '@/components/stale-notice';
import {
  IconChevronLeft,
  IconChevronRight,
  IconExternalLink,
  IconHistory,
} from '@/components/icons';
import { usePollingJson } from '@/lib/use-polling-json';
import {
  formatCost,
  formatDate,
  formatKwh,
  formatTariff,
  formatTime,
  shortHash,
} from '@/lib/format';

const PAGE_SIZE = 10;

export default function HistoryPage() {
  const { data, error, loading, refresh } = usePollingJson(
    '/api/transactions',
    3000,
  );
  const [page, setPage] = useState(1);

  const header = (
    <PageHeader
      title="Transaction history"
      description="Every manually executed energy exchange, with its seller, buyer, energy quantity, billing amount and blockchain status."
    />
  );

  if (loading && !data) {
    return (
      <>
        {header}
        <HistorySkeleton />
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

  const { transactions, blockchain, tariff } = data;
  const total = transactions.length;
  const hasConfirmed = transactions.some(
    (transaction) => transaction.status === 'confirmed',
  );
  const hasSimulated = transactions.some(
    (transaction) => transaction.status === 'simulated',
  );
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * PAGE_SIZE;
  const rows = transactions.slice(start, start + PAGE_SIZE);

  return (
    <>
      {header}
      <StaleNotice error={error} />
      <BlockchainBanner blockchain={blockchain} />

      <div className="history-toolbar">
        <span className="history-count">
          <strong>{total}</strong> {total === 1 ? 'transaction' : 'transactions'}{' '}
          recorded
          {total > 0 ? ' · latest first' : ''}
        </span>
        <span className="tariff-chip">
          {tariff.configured
            ? `Tariff · ${formatTariff(tariff.eurPerKwh)}`
            : 'No tariff configured'}
        </span>
      </div>

      <section className="card table-card">
        {total === 0 ? (
          <div className="card-body">
            <EmptyState
              icon={<IconHistory />}
              title="No exchanges recorded yet"
              description={
                blockchain.mode === 'connected'
                  ? 'The contract is connected. Run a simulation, then click Execute exchanges to record the first confirmed transfer.'
                  : 'No transfer has been executed yet. Run a simulation, then click Execute exchanges to create a Simulated record.'
              }
            />
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="tx-table">
                <caption className="sr-only">
                  Energy exchange transaction history
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Transaction</th>
                    <th scope="col">Seller</th>
                    <th scope="col">Buyer</th>
                    <th scope="col">Energy</th>
                    <th scope="col">Cost</th>
                    <th scope="col">Date &amp; time</th>
                    <th scope="col">Blockchain hash</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((transaction) => {
                    const explorerLink =
                      blockchain.explorerUrl && transaction.txHash
                        ? `${blockchain.explorerUrl}/tx/${transaction.txHash}`
                        : null;

                    return (
                      <tr key={transaction.id}>
                        <td data-label="Transaction">
                          <span className="tx-id">{transaction.id}</span>
                        </td>
                        <td data-label="Seller">
                          <div className="household-cell">
                            <strong>{transaction.sellerName}</strong>
                            <span>{transaction.sellerId}</span>
                          </div>
                        </td>
                        <td data-label="Buyer">
                          <div className="household-cell">
                            <strong>{transaction.buyerName}</strong>
                            <span>{transaction.buyerId}</span>
                          </div>
                        </td>
                        <td data-label="Energy">
                          <span className="energy-cell">
                            {formatKwh(transaction.energyKwh)}
                            <span className="unit">kWh</span>
                          </span>
                        </td>
                        <td data-label="Cost">
                          <span
                            className={`cost-cell${
                              transaction.costEur == null ? ' is-empty' : ''
                            }`}
                          >
                            {formatCost(transaction.costEur)}
                          </span>
                        </td>
                        <td data-label="Date & time">
                          <div className="time-cell">
                            <span>{formatDate(transaction.timestamp)}</span>
                            <span>{formatTime(transaction.timestamp)}</span>
                          </div>
                        </td>
                        <td data-label="Blockchain hash">
                          {transaction.txHash ? (
                            <div className="hash-cell">
                              {explorerLink ? (
                                <a
                                  className="hash-value"
                                  href={explorerLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  title={transaction.txHash}
                                >
                                  {shortHash(transaction.txHash)}
                                </a>
                              ) : (
                                <span
                                  className="hash-value"
                                  title={transaction.txHash}
                                >
                                  {shortHash(transaction.txHash)}
                                </span>
                              )}
                              <CopyButton
                                value={transaction.txHash}
                                label="transaction hash"
                              />
                              {explorerLink ? (
                                <a
                                  className="icon-button"
                                  href={explorerLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label="Open transaction in block explorer"
                                  title="Open in block explorer"
                                >
                                  <IconExternalLink />
                                </a>
                              ) : null}
                            </div>
                          ) : (
                            <span className="hash-missing">Off-chain</span>
                          )}
                        </td>
                        <td data-label="Status">
                          <StatusPill status={transaction.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="table-footer">
              <span className="pagination-info">
                Showing {start + 1}–{Math.min(start + PAGE_SIZE, total)} of{' '}
                {total}
              </span>
              <div className="pagination-buttons">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                >
                  <IconChevronLeft />
                  Previous
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPage(Math.min(pageCount, currentPage + 1))}
                  disabled={currentPage === pageCount}
                >
                  Next
                  <IconChevronRight />
                </button>
              </div>
            </div>

            <p className="table-note">
              {hasConfirmed && !hasSimulated ? (
                <>
                  <strong>On-chain history.</strong> Rows are reconstructed
                  from EnergyTransferred contract events and cannot be altered
                  by the application.
                </>
              ) : hasSimulated && !hasConfirmed ? (
                <>
                  <strong>Simulation ledger.</strong> Rows are created only when
                  Execute exchanges is clicked. They are not blockchain
                  transactions and are not immutable.
                </>
              ) : (
                <>
                  <strong>Mixed history.</strong> Confirmed rows come from
                  contract events; simulated rows come from the local ledger and
                  are not immutable.
                </>
              )}
            </p>
          </>
        )}
      </section>

      <p className="page-note">
        <strong>Billing note:</strong>{' '}
        {tariff.configured
          ? `Costs are calculated at ${formatTariff(tariff.eurPerKwh)}. They are billing amounts, not on-chain payments.`
          : 'No tariff is configured, so no transaction cost is displayed.'}
      </p>
    </>
  );
}
