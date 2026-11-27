import { LiveStatus } from '@/components/live-status';

export function PageHeader({ title, description, children }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description ? <p className="page-subtitle">{description}</p> : null}
      </div>
      <div className="page-header-side">
        {children}
        <LiveStatus />
      </div>
    </header>
  );
}
