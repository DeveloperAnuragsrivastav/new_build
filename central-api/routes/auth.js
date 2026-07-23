/**
 * Auth routes — POST /auth/verify
 *
 * Architecture.md §5:
 *   Body: { user_id }
 *   Returns: { valid, session_token }
 *
 * Users are issued User IDs by the developer/admin (not self-signup).
 * On successful verification, a session token is generated and the
 * user's last_login timestamp is updated.
 */

import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../db/connection.js';

const router = Router();

// In-memory session store. For a small, developer-managed set of users
// (as described in Architecture.md §8), this is sufficient.
// In production, this could be replaced with Redis or DB-backed sessions.
const sessions = new Map();

/**
 * POST /auth/verify
 * Validates a user_id against the users table.
 */
router.post('/verify', async (req, res) => {
  try {
    const { user_id } = req.body;

    if (!user_id || typeof user_id !== 'string' || user_id.trim() === '') {
      return res.status(400).json({
        valid: false,
        error: 'user_id is required',
      });
    }

    const trimmedId = user_id.trim();

    // Look up the user in the database
    const rows = await query(
      'SELECT id, user_id, display_name FROM users WHERE user_id = ?',
      [trimmedId]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        valid: false,
        error: 'Invalid user ID',
      });
    }

    const user = rows[0];

    // Generate a session token
    const sessionToken = uuidv4();
    sessions.set(sessionToken, {
      userId: user.id,
      userIdStr: user.user_id,
      displayName: user.display_name,
      createdAt: new Date(),
    });

    // Update last_login
    await query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]);

    res.json({
      valid: true,
      session_token: sessionToken,
      display_name: user.display_name,
      user_id: user.user_id,
    });
  } catch (err) {
    console.error('Auth verify error:', err);
    res.status(500).json({ valid: false, error: 'Internal server error' });
  }
});

/**
 * Middleware: validate session token from request.
 * Attaches session data to req.session if valid.
 */
export function requireAuth(req, res, next) {
  const token =
    req.headers['x-session-token'] ||
    req.body?.session_token ||
    req.query?.session_token;

  if (!token) {
    return res.status(401).json({ error: 'Session token required' });
  }

  const session = sessions.get(token);
  if (!session) {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }

  req.session = session;
  next();
}

export { sessions };
export default router;
