import { Link } from 'react-router-dom';

function Navbar() {
  return (
    <header className="navbar">
      <div className="navbar-brand">
        <div className="brand-mark">P</div>
        <div>
          <p className="brand-title">PBL Dashboard</p>
          <span className="brand-subtitle">Project Based Learning</span>
        </div>
      </div>

      <nav className="nav-links" aria-label="Main navigation">
        <Link to="/">Home</Link>
        <Link to="/dashboard">Dashboard</Link>
        <Link to="/projects">Projects</Link>
        <Link to="/teams">Teams</Link>
      </nav>

      <div className="user-badge" aria-label="User profile">
        <span>AS</span>
      </div>
    </header>
  );
}

export default Navbar;
