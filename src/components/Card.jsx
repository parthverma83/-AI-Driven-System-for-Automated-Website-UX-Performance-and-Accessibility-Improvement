function Card({ title, value, accent, icon, children }) {
  return (
    <div className="card stat-card">
      <div className="card-header">
        <span className="card-icon" style={{ background: accent }}>{icon}</span>
        <span className="card-label">{title}</span>
      </div>
      <h3 className="card-value">{value}</h3>
      {children}
    </div>
  );
}

export default Card;
