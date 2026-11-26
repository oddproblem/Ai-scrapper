import User from '../models/User.js';

/**
 * Google login is only used when explicitly enabled AND keys are present.
 * Otherwise the app runs in developer mode: every request is treated as the dev user.
 */
export function googleAuthEnabled() {
  return (
    process.env.ENABLE_GOOGLE_AUTH === 'true' &&
    !!process.env.GOOGLE_CLIENT_ID &&
    !!process.env.GOOGLE_CLIENT_SECRET
  );
}

/**
 * Auth middleware — checks for Bearer token, or passes through in developer mode.
 */
export async function ensureAuth(req, res, next) {
  if (!googleAuthEnabled()) {
    req.userId = 'dev-user';
    return next();
  }

  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const user = await User.findById(token).select('_id').lean();
    if (!user) return res.status(401).json({ error: 'Invalid token' });
    req.userId = user._id.toString();
    next();
  } catch {
    res.status(401).json({ error: 'Authentication required' });
  }
}

export function ensureGuest(req, res, next) {
  next();
}
