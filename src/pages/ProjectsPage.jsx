import { projects } from '../data/dashboardData';

function ProjectsPage() {
  return (
    <div className="page-section">
      <div className="section-header">
        <div>
          <p className="eyebrow">PBL Portfolio</p>
          <h2>Projects</h2>
        </div>
      </div>

      <div className="project-grid">
        {projects.map((project) => (
          <article key={project.title} className="project-card card">
            <div className="project-card-top">
              <span className={`status-badge ${project.status === 'Completed' ? 'done' : 'ongoing'}`}>
                {project.status}
              </span>
            </div>

            <h3>{project.title}</h3>
            <p className="project-team">Team: {project.team}</p>
            <p className="project-dept">Department: {project.department}</p>

            <div className="progress-box">
              <div className="progress-meta">
                <span>Progress</span>
                <strong>{project.progress}%</strong>
              </div>
              <div className="progress-bar">
                <span style={{ width: `${project.progress}%` }} />
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export default ProjectsPage;
