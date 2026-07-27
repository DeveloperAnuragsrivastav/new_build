/**
 * Leads routes — upload, get, stats, queries, delete/clear
 *
 * Scoped strictly per-user for complete data isolation.
 * Auth is checked ONCE at login (/auth/verify). After that,
 * user_id is used to identify the user on all requests.
 */

import { Router } from 'express';
import { query } from '../db/connection.js';

const router = Router();

/**
 * Helper to resolve user's internal integer ID from session or user_id param/header
 */
async function resolveUserId(req) {
  if (req.session?.userId) {
    return req.session.userId;
  }
  const userIdStr = req.query?.user_id || req.body?.user_id || req.headers['x-user-id'];
  if (userIdStr) {
    const rows = await query('SELECT id FROM users WHERE user_id = ? OR id = ?', [userIdStr, userIdStr]);
    if (rows.length > 0) return rows[0].id;
  }
  return null;
}

/**
 * POST /leads/upload
 * Inserts leads with composite deduplication on (submitted_by, website).
 */
router.post('/upload', async (req, res) => {
  try {
    const { leads } = req.body;
    const userId = await resolveUserId(req);

    if (!userId) {
      return res.status(401).json({ error: 'user_id is required' });
    }

    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ error: 'leads array is required and must not be empty' });
    }

    let inserted = 0;
    let skipped = 0;

    for (const lead of leads) {
      if (!lead.website || typeof lead.website !== 'string' || lead.website.trim() === '') {
        skipped++;
        continue;
      }

      try {
        const result = await query(
          `INSERT IGNORE INTO leads
            (website, name, email, company_name, contact, industry, country, source_query, submitted_by, date_collected)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURDATE())`,
          [
            lead.website.trim().toLowerCase(),
            lead.name || '',
            lead.email || '',
            lead.company_name || '',
            lead.contact || '',
            lead.industry || '',
            lead.country || '',
            lead.source_query || '',
            userId,
          ]
        );

        if (result.affectedRows > 0) {
          inserted++;
        } else {
          skipped++;
        }
      } catch (err) {
        console.error('Lead insert error:', err.message);
        skipped++;
      }
    }

    res.json({
      inserted,
      skipped,
      total: leads.length,
    });
  } catch (err) {
    console.error('Leads upload error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /leads/get
 * Query params:
 *   filter: 'today' | 'week' | 'all' (default: 'all')
 *   industry: filter by industry (optional)
 *   search: free-text search across website, company_name, email (optional)
 *   source_query: filter by specific search query (optional)
 *   user_id: user identifier (optional, fallback to session)
 *   limit: max rows (default: 500)
 *   offset: pagination offset (default: 0)
 */
router.get('/get', async (req, res) => {
  try {
    const { filter = 'all', industry, search, source_query, limit = '500', offset = '0' } = req.query;
    const userId = await resolveUserId(req);

    if (!userId) {
      return res.json({ leads: [], count: 0, offset: 0, limit: 500 });
    }

    let sql = 'SELECT l.*, u.user_id AS submitted_by_user FROM leads l LEFT JOIN users u ON l.submitted_by = u.id WHERE l.submitted_by = ?';
    const params = [userId];

    // Date filter
    if (filter === 'today') {
      sql += ' AND l.date_collected = CURDATE()';
    } else if (filter === 'week') {
      sql += ' AND l.date_collected >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)';
    }

    // Industry filter
    if (industry && industry.trim() !== '') {
      sql += ' AND l.industry = ?';
      params.push(industry.trim());
    }

    // Source Query filter
    if (source_query && source_query.trim() !== '') {
      sql += ' AND l.source_query LIKE ?';
      params.push(`%${source_query.trim()}%`);
    }

    // Free-text search
    if (search && search.trim() !== '') {
      const searchTerm = `%${search.trim()}%`;
      sql += ' AND (l.website LIKE ? OR l.company_name LIKE ? OR l.email LIKE ? OR l.name LIKE ?)';
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    sql += ' ORDER BY l.created_at DESC';

    const safeLimit = Math.max(1, Math.min(parseInt(limit) || 500, 50000));
    const safeOffset = Math.max(0, parseInt(offset) || 0);
    sql += ` LIMIT ${safeLimit} OFFSET ${safeOffset}`;

    const rows = await query(sql, params);

    res.json({
      leads: rows,
      count: rows.length,
      offset: safeOffset,
      limit: safeLimit,
    });
  } catch (err) {
    console.error('Leads get error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /leads/stats
 * Returns metric-strip numbers scoped to the user.
 */
router.get('/stats', async (req, res) => {
  try {
    const userId = await resolveUserId(req);

    if (!userId) {
      return res.json({
        total_leads: 0,
        new_today: 0,
        email_percentage: 0,
        industries_covered: 0,
      });
    }

    const [totalResult] = await query('SELECT COUNT(*) AS total FROM leads WHERE submitted_by = ?', [userId]);
    const [todayResult] = await query(
      'SELECT COUNT(*) AS total FROM leads WHERE submitted_by = ? AND date_collected = CURDATE()',
      [userId]
    );
    const [emailResult] = await query(
      "SELECT COUNT(*) AS total FROM leads WHERE submitted_by = ? AND email IS NOT NULL AND email != ''",
      [userId]
    );
    const [industryResult] = await query(
      "SELECT COUNT(DISTINCT industry) AS total FROM leads WHERE submitted_by = ? AND industry IS NOT NULL AND industry != ''",
      [userId]
    );

    const totalLeads = totalResult.total || 0;
    const emailCount = emailResult.total || 0;
    const emailPercentage = totalLeads > 0 ? Math.round((emailCount / totalLeads) * 100) : 0;

    res.json({
      total_leads: totalLeads,
      new_today: todayResult.total || 0,
      email_percentage: emailPercentage,
      industries_covered: industryResult.total || 0,
    });
  } catch (err) {
    console.error('Leads stats error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /leads/industries
 * Returns list of distinct industries for the user.
 */
router.get('/industries', async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return res.json({ industries: [] });
    }

    const rows = await query(
      "SELECT DISTINCT industry FROM leads WHERE submitted_by = ? AND industry IS NOT NULL AND industry != '' ORDER BY industry",
      [userId]
    );
    res.json({ industries: rows.map((r) => r.industry) });
  } catch (err) {
    console.error('Industries list error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /leads/queries
 * Returns list of distinct source search queries for the user.
 */
router.get('/queries', async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return res.json({ queries: [] });
    }

    const rows = await query(
      "SELECT DISTINCT source_query FROM leads WHERE submitted_by = ? AND source_query IS NOT NULL AND source_query != '' ORDER BY source_query",
      [userId]
    );
    res.json({ queries: rows.map((r) => r.source_query) });
  } catch (err) {
    console.error('Queries list error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /leads/update-contact
 */
router.put('/update-contact', async (req, res) => {
  try {
    const { website, email, contact, country } = req.body;
    const userId = await resolveUserId(req);

    if (!userId) {
      return res.status(401).json({ error: 'user_id is required' });
    }

    if (!website || typeof website !== 'string' || website.trim() === '') {
      return res.status(400).json({ error: 'website is required' });
    }

    const trimmedWebsite = website.trim().toLowerCase();
    const newEmail = email ? email.trim() : '';
    const newContact = contact ? contact.trim() : '';
    const newCountry = country ? country.trim() : '';

    if (!newEmail && !newContact && !newCountry) {
      return res.status(400).json({ error: 'At least one of email, contact, or country must be provided' });
    }

    const result = await query(
      `UPDATE leads 
       SET email = CASE WHEN email = '' OR email IS NULL THEN ? ELSE email END,
           contact = CASE WHEN contact = '' OR contact IS NULL THEN ? ELSE contact END,
           country = CASE WHEN country = '' OR country IS NULL THEN ? ELSE country END
       WHERE website = ? AND submitted_by = ?`,
      [newEmail, newContact, newCountry, trimmedWebsite, userId]
    );

    if (result.affectedRows > 0) {
      res.json({ success: true, message: 'Contact info updated successfully' });
    } else {
      res.status(404).json({ success: false, error: 'Lead not found or no update needed' });
    }
  } catch (err) {
    console.error('Update contact error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * DELETE /leads/clear
 * Instantly and permanently clears user's leads (optional older_than filter)
 */
router.delete('/clear', async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized or missing user identifier' });
    }

    const { older_than = 'all' } = req.query;
    let sql = 'DELETE FROM leads WHERE submitted_by = ?';
    const params = [userId];

    if (older_than === 'today') {
      sql += ' AND date_collected = CURDATE()';
    } else if (older_than === '7d') {
      sql += ' AND date_collected <= DATE_SUB(CURDATE(), INTERVAL 7 DAY)';
    } else if (older_than === '30d') {
      sql += ' AND date_collected <= DATE_SUB(CURDATE(), INTERVAL 30 DAY)';
    }

    const result = await query(sql, params);

    res.json({
      success: true,
      deleted: result.affectedRows,
      message: `Permanently deleted ${result.affectedRows} leads`,
    });
  } catch (err) {
    console.error('Clear leads error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * DELETE /leads/:id
 * Instantly and permanently deletes a single lead by ID
 */
router.delete('/:id', async (req, res) => {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized or missing user identifier' });
    }

    const leadId = req.params.id;
    const result = await query('DELETE FROM leads WHERE id = ? AND submitted_by = ?', [leadId, userId]);

    if (result.affectedRows > 0) {
      res.json({ success: true, message: 'Lead permanently deleted' });
    } else {
      res.status(404).json({ error: 'Lead not found or permission denied' });
    }
  } catch (err) {
    console.error('Delete single lead error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
