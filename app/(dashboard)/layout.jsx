import { LiveProvider } from '@/components/live-provider';
import { DashboardShell } from '@/components/dashboard-shell';

export default function DashboardLayout({ children }) {
  return (
    <LiveProvider>
      <DashboardShell>{children}</DashboardShell>
    </LiveProvider>
  );
}
