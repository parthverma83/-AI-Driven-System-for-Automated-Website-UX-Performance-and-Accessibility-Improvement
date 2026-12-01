import Card from '../components/Card';
import { departmentStats } from '../data/dashboardData';

function DashboardPage() {
  return (
    <div className="page-section">
      <div className="section-header">
        <div>
          <p className="eyebrow">Overview</p>
          <h2>Department Dashboard</h2>
        </div>
      </div>

      <div className="dashboard-grid">
        {departmentStats.map((dept) => (
          <Card key={dept.name} title={dept.name} value={`${dept.count} Projects`} accent="#e0f2fe">
            <div className="mini-progress">
              <div
                className="mini-progress-bar"
                style={{ width: `${Math.min((dept.count / 18) * 100, 100)}%` }}
              />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export default DashboardPage;
