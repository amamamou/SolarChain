export function EmptyState({ icon, title, description }) {
  return (
    <div className="empty-state">
      {icon ? <span className="empty-icon">{icon}</span> : null}
      <p className="empty-title">{title}</p>
      {description ? <p className="empty-copy">{description}</p> : null}
    </div>
  );
}
