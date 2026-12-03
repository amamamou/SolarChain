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
  deploymentLabel,
  formatCost,
  formatDate,
  formatEth,
  formatKwh,
  formatTariff,
  formatTime,
  shortAddress,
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
      description="Every energy exchange, with its seller and buyer wallets, actual on-chain sender, contract recipient, energy quantity, billing amount and blockchain status."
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
  const hasLegacy = transactions.some(
    (transaction) => transaction.deployment === 'legacy',
  );
  const hasUnsettled = transactions.some(
    (transaction) =>
      transaction.status === 'pending' ||
      transaction.status === 'failed' ||
      transaction.status === 'unverified',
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
            ? `Tariff · ${formatTariff(tariff.eurPerKwh)}${
                tariff.eurPerEth
                  ? ` · 1 ETH = ${tariff.eurPerEth} EUR`
                  : ''
              }`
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
                  ? 'The buyer-paid household-wallet contract is connected. Run a simulation, then execute a proposal to record the first confirmed ETH settlement.'
                  : blockchain.mode === 'legacy'
                    ? 'The configured contract is the legacy read-only deployment. Its old transfers are kept separately; deploy the buyer-paid contract before creating new history.'
                    : blockchain.mode === 'error'
                      ? `${blockchain.title || 'Blockchain unavailable'}: ${blockchain.reason || blockchain.lastError}. Execution is blocked; no local-ledger fallback is used.`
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
                    <th scope="col">Seller &amp; wallet</th>
                    <th scope="col">Buyer &amp; wallet</th>
                    <th scope="col">Energy</th>
                    <th scope="col">Billing</th>
                    <th scope="col">ETH payment</th>
                    <th scope="col">Date &amp; time</th>
                    <th scope="col">On-chain proof</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((transaction) => {
                    const explorerLink =
                      blockchain.explorerUrl && transaction.txHash
                        ? `${blockchain.explorerUrl}/tx/${transaction.txHash}`
                        : null;
                    const deployment =
                      transaction.deployment ??
                      (transaction.status === 'simulated' ? 'local' : 'current');

                    return (
                      <tr key={`${deployment}:${transaction.id}`}>
                        <td data-label="Transaction">
                          <div className="tx-cell">
                            <span className="tx-id">{transaction.id}</span>
                            <span className={`deployment-badge is-${deployment}`}>
                              {deploymentLabel(deployment)}
                            </span>
                            {transaction.blockNumber ? (
                              <span className="tx-block">
                                Block {transaction.blockNumber}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Seller & wallet">
                          <div className="household-cell">
                            <strong>{transaction.sellerName}</strong>
                            <span>{transaction.sellerId}</span>
                            {transaction.sellerWallet ? (
                              <div
                                className="wallet-line"
                                title={transaction.sellerWallet}
                              >
                                <code>
                                  {shortAddress(transaction.sellerWallet, 6, 4)}
                                </code>
                                <CopyButton
                                  value={transaction.sellerWallet}
                                  label="seller wallet address"
                                />
                              </div>
                            ) : (
                              <small className="wallet-missing">
                                No seller wallet
                              </small>
                            )}
                          </div>
                        </td>
                        <td data-label="Buyer & wallet">
                          <div className="household-cell">
                            <strong>{transaction.buyerName}</strong>
                            <span>{transaction.buyerId}</span>
                            {transaction.buyerWallet ? (
                              <div
                                className="wallet-line"
                                title={transaction.buyerWallet}
                              >
                                <code>
                                  {shortAddress(transaction.buyerWallet, 6, 4)}
                                </code>
                                <CopyButton
                                  value={transaction.buyerWallet}
                                  label="buyer wallet address"
                                />
                              </div>
                            ) : (
                              <small className="wallet-missing">
                                No buyer wallet
                              </small>
                            )}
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
                        <td data-label="ETH payment">
                          <div className="payment-cell">
                            {transaction.priceEth != null &&
                            transaction.priceEth > 0 ? (
                              <>
                                <strong>
                                  {formatEth(transaction.priceEth, 6)}
                                </strong>
                                <small>
                                  {deployment === 'legacy'
                                    ? 'Legacy transfer · no ETH payment'
                                    : `Buyer → ${shortAddress(
                                        transaction.recipientWallet ||
                                          transaction.sellerWallet,
                                        6,
                                        4,
                                      )}`}
                                </small>
                                {transaction.eurPerEth ? (
                                  <small>
                                    at 1 ETH = {transaction.eurPerEth} EUR
                                  </small>
                                ) : null}
                              </>
                            ) : (
                              <span className="hash-missing">
                                {transaction.status === 'simulated'
                                  ? 'Simulated · no ETH'
                                  : deployment === 'legacy'
                                    ? 'No ETH payment'
                                    : '—'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="Date & time">
                          <div className="time-cell">
                            <span>{formatDate(transaction.timestamp)}</span>
                            <span>{formatTime(transaction.timestamp)}</span>
                          </div>
                        </td>
                        <td data-label="On-chain proof">
                          <div className="onchain-cell">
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

                            {transaction.fromAddress ? (
                              <div
                                className="onchain-address"
                                title={transaction.fromAddress}
                              >
                                <span>From</span>
                                <code>
                                  {shortAddress(transaction.fromAddress, 6, 4)}
                                </code>
                                <CopyButton
                                  value={transaction.fromAddress}
                                  label="actual transaction sender"
                                />
                              </div>
                            ) : null}

                            {transaction.contractAddress ? (
                              <div
                                className="onchain-address"
                                title={transaction.contractAddress}
                              >
                                <span>To</span>
                                <code>
                                  {shortAddress(transaction.contractAddress, 6, 4)}
                                </code>
                                <CopyButton
                                  value={transaction.contractAddress}
                                  label="contract address"
                                />
                              </div>
                            ) : null}

                            {transaction.status === 'confirmed' ? (
                              <span
                                className={`sender-check${
                                  deployment === 'legacy' ? ' is-legacy' : ''
                                }`}
                              >
                                {deployment === 'legacy'
                                  ? 'Legacy operator-signed'
                                  : transaction.senderMatchesBuyer
                                    ? 'Verified · buyer → contract → seller'
                                    : transaction.senderMatchesSeller
                                      ? 'Verified · seller-signed'
                                      : 'Verified on-chain'}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Status">
                          <div className="status-stack">
                            <StatusPill status={transaction.status} />
                            {transaction.error ? (
                              <small title={transaction.error}>
                                {transaction.error}
                              </small>
                            ) : null}
                          </div>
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
              {hasConfirmed || hasLegacy ? (
                <>
                  <strong>On-chain history.</strong> Confirmed rows are
                  reconstructed from EnergyTransferred events. The <em>From</em>{' '}
                  address is read from the real transaction, not derived from a
                  local household label. {hasLegacy ? 'Legacy rows belong to the old owner-only deployment and are kept separate from the household-wallet contract.' : ''}{' '}
                  {hasUnsettled ? 'Pending, failed or unverified submissions are never counted as confirmed exchanges.' : ''}
                </>
              ) : hasSimulated ? (
                <>
                  <strong>Simulation ledger.</strong> Rows are created only when
                  Execute exchanges is clicked. They have no blockchain sender,
                  are not immutable and are never counted as confirmed.
                </>
              ) : (
                <>
                  <strong>No settled history.</strong> Pending or failed
                  submissions, if any, never count as confirmed exchanges.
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
