export function OverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard">
      <div className="loading-summary">
        {[0, 1, 2, 3].map((index) => (
          <div key={index}>
            <div className="skeleton skeleton-line short" />
            <div className="skeleton skeleton-line value" />
            <div className="skeleton skeleton-line note" />
          </div>
        ))}
      </div>

      <div className="loading-grid">
        <div className="loading-card">
          <div className="skeleton skeleton-line short" />
          <div className="skeleton skeleton-chart" />
        </div>
        <div className="loading-card">
          <div className="skeleton skeleton-line short" />
          <div style={{ display: 'grid', gap: 18, marginTop: 22 }}>
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" style={{ height: 38 }} />
            ))}
          </div>
        </div>
      </div>

      <div className="loading-households">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="skeleton skeleton-card" />
        ))}
      </div>
    </div>
  );
}

export function HouseholdsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading households">
      <div className="skeleton" style={{ height: 68, borderRadius: 16 }} />
      <div className="loading-households" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="skeleton" style={{ height: 330, borderRadius: 18 }} />
        ))}
      </div>
    </div>
  );
}

export function ExchangesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading energy exchanges">
      <div className="skeleton" style={{ height: 72, borderRadius: 16 }} />
      <div className="skeleton" style={{ height: 330, marginTop: 20, borderRadius: 20 }} />
      <div className="loading-grid">
        <div className="skeleton" style={{ height: 250, borderRadius: 20 }} />
        <div className="skeleton" style={{ height: 250, borderRadius: 20 }} />
      </div>
    </div>
  );
}

export function HistorySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading transaction history">
      <div className="skeleton" style={{ height: 76, borderRadius: 16 }} />
      <div className="loading-table" style={{ marginTop: 20 }}>
        <div className="skeleton skeleton-line short" />
        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
          <div className="loading-row" key={index}>
            <div className="skeleton" style={{ height: 12, flex: 1 }} />
            <div className="skeleton" style={{ height: 12, flex: 2 }} />
            <div className="skeleton" style={{ height: 12, flex: 2 }} />
            <div className="skeleton" style={{ height: 12, flex: 1 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
