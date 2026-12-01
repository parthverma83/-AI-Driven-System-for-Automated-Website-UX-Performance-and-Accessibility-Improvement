import { Link } from 'react-router-dom';
import Card from '../components/Card';
import { stats } from '../data/dashboardData';

function HomePage() {
  return (
    <div className="page-section home-page">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">Project-based learning</p>
          <h1>PBL Dashboard</h1>
          <p className="subtitle">
            A modern workspace to track student projects, team progress, and department-wise innovation across the campus.
          </p>
          <Link to="/dashboard" className="primary-btn">
            Go to Dashboard
          </Link>
        </div>
      </section>

      <section className="stats-grid">
        {stats.map((item, index) => (
          <Card
            key={item.label}
            title={item.label}
            value={item.value}
            icon={item.icon}
            accent={['#e0f2fe', '#dbeafe', '#e2e8f0', '#d1fae5'][index % 4]}
          />
        ))}
      </section>
    </div>
  );
}

export default HomePage;
