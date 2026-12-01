import { teams } from '../data/dashboardData';

function TeamsPage() {
  return (
    <div className="page-section">
      <div className="section-header">
        <div>
          <p className="eyebrow">Collaboration</p>
          <h2>Teams</h2>
        </div>
      </div>

      <div className="teams-list">
        {teams.map((team) => (
          <div key={team.name} className="team-card card">
            <div className="team-row">
              <div>
                <h3>{team.name}</h3>
                <p>{team.project}</p>
              </div>
              <span className={`status-badge ${team.status === 'Completed' ? 'done' : 'ongoing'}`}>
                {team.status}
              </span>
            </div>

            <div className="team-meta">
              <span>{team.members} members</span>
              <span>Active team</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default TeamsPage;
