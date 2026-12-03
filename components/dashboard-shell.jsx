'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Brand } from '@/components/logo';
import {
  IconExchange,
  IconHistory,
  IconHome,
  IconOverview,
} from '@/components/icons';
import { useLive } from '@/components/live-provider';
import { shortAddress } from '@/lib/format';

const NAV_ITEMS = [
  { href: '/', label: 'Overview', mobileLabel: 'Overview', icon: IconOverview },
  {
    href: '/households',
    label: 'Households',
    mobileLabel: 'Households',
    icon: IconHome,
  },
  {
    href: '/exchanges',
    label: 'Energy Exchanges',
    mobileLabel: 'Exchanges',
    icon: IconExchange,
  },
  {
    href: '/history',
    label: 'Transaction History',
    mobileLabel: 'History',
    icon: IconHistory,
  },
];

function isActivePath(pathname, href) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavigationLink({ item, pathname, mobile = false }) {
  const active = isActivePath(pathname, item.href);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      className={`nav-link${active ? ' active' : ''}`}
      aria-current={active ? 'page' : undefined}
      title={mobile ? item.label : undefined}
    >
      <Icon />
      <span>{mobile ? item.mobileLabel : item.label}</span>
    </Link>
  );
}

function networkPresentation(blockchain, error, loading) {
  if (!blockchain && loading) {
    return {
      dot: 'is-idle',
      label: 'Connecting',
      detail: 'Waiting for the engine',
      mobile: 'Connecting',
    };
  }

  if (!blockchain && error) {
    return {
      dot: 'is-error',
      label: 'Offline',
      detail: 'Simulation engine unreachable',
      mobile: 'Offline',
    };
  }

  if (blockchain?.mode === 'connected') {
    return {
      dot: 'is-live',
      label: 'Ethereum connected',
      detail: `${blockchain.network || 'Ethereum'} · ${shortAddress(blockchain.contractAddress)}`,
      mobile: 'On-chain',
    };
  }

  if (blockchain?.mode === 'legacy') {
    return {
      dot: 'is-idle',
      label: 'Legacy contract read-only',
      detail: 'Deploy the household-wallet contract',
      mobile: 'Legacy',
    };
  }

  if (blockchain?.mode === 'error') {
    return {
      dot: 'is-error',
      label: blockchain.title || 'Blockchain unavailable',
      detail: 'Execution blocked · no local fallback',
      mobile: 'Blocked',
    };
  }

  return {
    dot: 'is-idle',
    label: 'Simulation mode',
    detail: 'Local simulation · not on-chain',
    mobile: 'Simulation',
  };
}

export function DashboardShell({ children }) {
  const pathname = usePathname();
  const { data, error, loading } = useLive();
  const network = networkPresentation(data?.blockchain, error, loading);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand" aria-label="SolarChain overview">
          <Brand />
        </Link>

        <nav className="side-nav" aria-label="Primary navigation">
          <p className="nav-label">Workspace</p>
          {NAV_ITEMS.map((item) => (
            <NavigationLink key={item.href} item={item} pathname={pathname} />
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="network-card">
            <div className="network-card-top">
              <span className="network-label">Network</span>
              <span className={`status-dot ${network.dot}`} />
            </div>
            <div className="network-status">{network.label}</div>
            <p className="network-detail">{network.detail}</p>
          </div>

          <p className="sidebar-meta">
            Microgrid 01 · 4 virtual meters
            <br />
            SolarChain · University project
          </p>
        </div>
      </aside>

      <div className="app-main">
        <header className="mobile-header">
          <div className="mobile-brand-row">
            <Link href="/" className="brand" aria-label="SolarChain overview">
              <Brand compact />
            </Link>
            <span className="mobile-mode">
              <span className={`status-dot ${network.dot}`} />
              {network.mobile}
            </span>
          </div>

          <nav className="mobile-nav" aria-label="Mobile navigation">
            {NAV_ITEMS.map((item) => (
              <NavigationLink
                key={item.href}
                item={item}
                pathname={pathname}
                mobile
              />
            ))}
          </nav>
        </header>

        <main className="page-container">{children}</main>
      </div>
    </div>
  );
}
