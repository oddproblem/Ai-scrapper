export default function LoginPage({ serverDown, onDevLogin, signingIn }) {
  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-icon">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
        </div>
        <h1>Startup Aggregator</h1>
        <p>Discover opportunities from Devfolio, Unstop, and Startup India — powered by AI tagging.</p>

        <button className="login-dev-btn" onClick={onDevLogin} disabled={signingIn}>
          {signingIn ? 'Connecting to server...' : 'Continue as Developer'}
        </button>

        {serverDown && (
          <p style={{ fontSize: 13, color: '#C4603C', marginTop: 20 }}>
            Can't reach the backend server. If it's hosted on Render's free plan it may be waking up
            (this can take up to a minute) — try again shortly.
          </p>
        )}
      </div>
    </div>
  );
}
