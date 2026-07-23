/**
 * Leads routes — upload, get, stats
 *
 * Architecture.md §5:
 *   POST /leads/upload — Insert leads, ignore duplicates on website (UNIQUE key)
 *   GET  /leads/get    — Return leads with filter/search/industry params
 *   GET  /leads/stats  — Return metric-strip numbers
 *
 * Global deduplication (Architecture.md §8):
 *   The website column is UNIQUE across the whole leads table.
 *   If two users scrape the same company, only the first insert counts.
 *   INSERT IGNORE is used to silently skip duplicates.
 */

import { Router } from 'express';
import { query } from '../db/connection.js';
import { requireAuth } from './auth.js';

const router = Router();

/**
 * POST /leads/upload
 * Body: { session_token, leads: [...] }
 * Each lead: { website, name, email, company_name, contact, industry, source_query }
 *
 * Inserts leads with INSERT IGNORE for dedup on website.
 * Returns { inserted, skipped, total }
 */
router.post('/upload', requireAuth, async (req, res) => {
  try {
    const { leads } = req.body;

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
            req.session.userId,
          ]
        );

        // INSERT IGNORE returns affectedRows=0 if the row was a duplicate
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
 *   limit: max rows to return (default: 500)
 *   offset: pagination offset (default: 0)
 *
 * Architecture.md §9: Leads visibility is global — every user sees
 * the full shared pool.
 */
router.get('/get', async (req, res) => {
  try {
    const { filter = 'all', industry, search, limit = '500', offset = '0' } = req.query;

    let sql = 'SELECT l.*, u.user_id AS submitted_by_user FROM leads l LEFT JOIN users u ON l.submitted_by = u.id';
    const conditions = [];
    const params = [];

    // Date filter
    if (filter === 'today') {
      conditions.push('l.date_collected = CURDATE()');
    } else if (filter === 'week') {
      conditions.push('l.date_collected >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)');
    }
    // 'all' = no date filter

    // Industry filter
    if (industry && industry.trim() !== '') {
      conditions.push('l.industry = ?');
      params.push(industry.trim());
    }

    // Free-text search
    if (search && search.trim() !== '') {
      const searchTerm = `%${search.trim()}%`;
      conditions.push('(l.website LIKE ? OR l.company_name LIKE ? OR l.email LIKE ? OR l.name LIKE ?)');
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }

    sql += ' ORDER BY l.created_at DESC';

    // LIMIT/OFFSET must be inlined as integers — mysql2 prepared statements
    // throw ER_WRONG_ARGUMENTS when mixing string and integer param types.
    const safeLimit = Math.max(1, Math.min(parseInt(limit) || 500, 5000));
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
 * Returns metric-strip numbers (Architecture.md §5):
 *   - total_leads: count of all leads
 *   - new_today: leads collected today
 *   - email_percentage: % of leads that have a non-empty email
 *   - industries_covered: count of distinct non-empty industries
 */
router.get('/stats', async (req, res) => {
  try {
    const [totalResult] = await query('SELECT COUNT(*) AS total FROM leads');
    const [todayResult] = await query(
      'SELECT COUNT(*) AS total FROM leads WHERE date_collected = CURDATE()'
    );
    const [emailResult] = await query(
      "SELECT COUNT(*) AS total FROM leads WHERE email IS NOT NULL AND email != ''"
    );
    const [industryResult] = await query(
      "SELECT COUNT(DISTINCT industry) AS total FROM leads WHERE industry IS NOT NULL AND industry != ''"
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
 * Returns a list of distinct industries for the filter dropdown.
 */
router.get('/industries', async (req, res) => {
  try {
    const rows = await query(
      "SELECT DISTINCT industry FROM leads WHERE industry IS NOT NULL AND industry != '' ORDER BY industry"
    );
    res.json({ industries: rows.map((r) => r.industry) });
  } catch (err) {
    console.error('Industries list error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /leads/update-contact
 * Body: { website, email, contact, country }
 * Updates the email, contact (phone), and country for a specific website, 
 * but only if the lead already exists and lacks this info.
 */
router.put('/update-contact', requireAuth, async (req, res) => {
  try {
    const { website, email, contact, country } = req.body;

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

    // Update the record. We don't restrict to empty fields because 
    // a deep scan might find better info than what was initially scraped.
    const result = await query(
      `UPDATE leads 
       SET email = CASE WHEN email = '' OR email IS NULL THEN ? ELSE email END,
           contact = CASE WHEN contact = '' OR contact IS NULL THEN ? ELSE contact END,
           country = CASE WHEN country = '' OR country IS NULL THEN ? ELSE country END
       WHERE website = ?`,
      [newEmail, newContact, newCountry, trimmedWebsite]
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

export default router;
