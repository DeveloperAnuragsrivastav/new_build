import { Router } from 'express';
import { query } from '../db/connection.js';

const router = Router();

/**
 * POST /telemetry/heartbeat
 * Receives device info from desktop app and logs activity
 */
router.post('/heartbeat', async (req, res) => {
  try {
    const { user_id, device_name, os_name, os_version, app_version } = req.body;

    if (!user_id || typeof user_id !== 'string' || user_id.trim() === '') {
      return res.status(400).json({ success: false, error: 'user_id is required' });
    }

    // Extract IP (Render proxy sets x-forwarded-for)
    let ipAddress = req.headers['x-forwarded-for'] || req.ip || 'Unknown';
    if (typeof ipAddress === 'string' && ipAddress.includes(',')) {
      ipAddress = ipAddress.split(',')[0].trim();
    }

    // Upsert into activity_log (UNIQUE KEY on user_id makes this a single row per user)
    await query(`
      INSERT INTO activity_log (user_id, device_name, os_name, os_version, app_version, ip_address)
      VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        device_name = VALUES(device_name),
        os_name = VALUES(os_name),
        os_version = VALUES(os_version),
        app_version = VALUES(app_version),
        ip_address = VALUES(ip_address),
        last_seen = NOW()
    `, [
      user_id.trim(),
      device_name || 'Unknown',
      os_name || 'Unknown',
      os_version || 'Unknown',
      app_version || 'Unknown',
      ipAddress
    ]);

    res.json({ success: true });
  } catch (err) {
    console.error('Heartbeat error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

export default router;
