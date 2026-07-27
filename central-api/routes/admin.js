/**
 * Admin Routes & Dashboard — /admin
 *
 * Provides both API endpoints and a web-based Admin Dashboard for managing user access.
 * Full admin control: Grant access, edit users, and revoke ANY user (including admin).
 *
 * Endpoints:
 *   GET    /admin                  — Web UI: Admin Dashboard (HTML)
 *   GET    /admin/api/users        — API: List all registered users
 *   POST   /admin/api/users        — API: Create / Grant access to a new user
 *   PUT    /admin/api/users/:user_id — API: Update user display name
 *   DELETE /admin/api/users/:user_id — API: Revoke access for ANY user
 */

import { Router } from 'express';
import { query } from '../db/connection.js';

const router = Router();

// ----------------------------------------------------
// API Endpoints
// ----------------------------------------------------

/**
 * GET /admin/api/users
 * Returns list of all users and their metadata.
 */
router.get('/api/users', async (req, res) => {
  try {
    const users = await query(
      'SELECT id, user_id, display_name, created_at, last_login FROM users ORDER BY created_at DESC'
    );
    res.json({ success: true, count: users.length, users });
  } catch (err) {
    console.error('Failed to fetch users:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch users' });
  }
});

/**
 * POST /admin/api/users
 * Create/Add a new user ID to grant access.
 * Body: { user_id, display_name }
 */
router.post('/api/users', async (req, res) => {
  try {
    const { user_id, display_name } = req.body;

    if (!user_id || typeof user_id !== 'string' || user_id.trim() === '') {
      return res.status(400).json({ success: false, error: 'User ID is required' });
    }

    const trimmedId = user_id.trim();
    const name = display_name ? display_name.trim() : trimmedId;

    // Check if user already exists
    const existing = await query('SELECT id FROM users WHERE user_id = ?', [trimmedId]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, error: 'User ID already exists' });
    }

    const result = await query(
      'INSERT INTO users (user_id, display_name) VALUES (?, ?)',
      [trimmedId, name]
    );

    const [newUser] = await query(
      'SELECT id, user_id, display_name, created_at, last_login FROM users WHERE id = ?',
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      user: newUser,
    });
  } catch (err) {
    console.error('Failed to create user:', err);
    res.status(500).json({ success: false, error: 'Failed to create user' });
  }
});

/**
 * PUT /admin/api/users/:user_id
 * Update a user's display name or status.
 */
router.put('/api/users/:user_id', async (req, res) => {
  try {
    const { user_id } = req.params;
    const { display_name } = req.body;

    const name = display_name ? display_name.trim() : user_id;

    const result = await query('UPDATE users SET display_name = ? WHERE user_id = ?', [
      name,
      user_id,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    res.json({ success: true, message: `Updated user ${user_id}` });
  } catch (err) {
    console.error('Failed to update user:', err);
    res.status(500).json({ success: false, error: 'Failed to update user' });
  }
});

/**
 * DELETE /admin/api/users/:user_id
 * Revoke access for ANY user. Full admin control enabled.
 */
router.delete('/api/users/:user_id', async (req, res) => {
  try {
    const { user_id } = req.params;

    // Find the user's primary key ID
    const users = await query('SELECT id FROM users WHERE user_id = ?', [user_id]);
    if (users.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    const dbUserId = users[0].id;

    // Unbind submitted leads to satisfy foreign key constraint while preserving leads data
    await query('UPDATE leads SET submitted_by = NULL WHERE submitted_by = ?', [dbUserId]);

    // Delete user from users table
    const result = await query('DELETE FROM users WHERE id = ?', [dbUserId]);

    res.json({ success: true, message: `Access revoked for user ${user_id}` });
  } catch (err) {
    console.error('Failed to delete user:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to delete user' });
  }
});

/**
 * GET /admin/api/activity
 * Fetch the latest live activity from all users.
 */
router.get('/api/activity', async (req, res) => {
  try {
    const activities = await query(
      'SELECT a.*, UNIX_TIMESTAMP(a.last_seen) AS last_seen_epoch, u.display_name FROM activity_log a LEFT JOIN users u ON a.user_id = u.user_id ORDER BY a.last_seen DESC'
    );
    res.json({ success: true, activities });
  } catch (err) {
    console.error('Failed to fetch activity:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch activity' });
  }
});

// ----------------------------------------------------
// Web Dashboard HTML UI (GET /admin)
// ----------------------------------------------------

router.get('/', (req, res) => {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Lead Scraper — Admin Access Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg-primary: #0f172a;
      --bg-card: #1e293b;
      --bg-card-hover: #334155;
      --text-main: #f8fafc;
      --text-muted: #94a3b8;
      --accent-blue: #38bdf8;
      --accent-purple: #818cf8;
      --accent-green: #34d399;
      --accent-red: #f87171;
      --border-color: #334155;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Inter', sans-serif; }

    body {
      background: var(--bg-primary);
      color: var(--text-main);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }

    header {
      background: rgba(30, 41, 59, 0.7);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border-color);
      padding: 1rem 2rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      position: sticky;
      top: 0;
      z-index: 100;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .brand-logo {
      width: 38px;
      height: 38px;
      background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 1.2rem;
      color: white;
      box-shadow: 0 4px 12px rgba(56, 189, 248, 0.3);
    }

    .brand-title {
      font-size: 1.25rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      background: linear-gradient(to right, #ffffff, #cbd5e1);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .badge-admin {
      background: rgba(129, 140, 248, 0.2);
      color: var(--accent-purple);
      border: 1px solid rgba(129, 140, 248, 0.4);
      padding: 0.25rem 0.6rem;
      border-radius: 9999px;
      font-size: 0.75rem;
      font-weight: 600;
    }

    main {
      max-width: 1100px;
      width: 100%;
      margin: 2rem auto;
      padding: 0 1.5rem;
      flex: 1;
    }

    .hero-section {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-bottom: 2rem;
      flex-wrap: wrap;
      gap: 1rem;
    }

    .hero-text h1 {
      font-size: 1.85rem;
      font-weight: 700;
      margin-bottom: 0.5rem;
    }

    .hero-text p {
      color: var(--text-muted);
      font-size: 0.95rem;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.65rem 1.25rem;
      border-radius: 8px;
      font-weight: 600;
      font-size: 0.9rem;
      border: none;
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .btn-primary {
      background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
      color: white;
      box-shadow: 0 4px 14px rgba(56, 189, 248, 0.25);
    }

    .btn-primary:hover {
      transform: translateY(-1px);
      box-shadow: 0 6px 20px rgba(56, 189, 248, 0.35);
    }

    .btn-danger {
      background: rgba(248, 113, 113, 0.15);
      color: var(--accent-red);
      border: 1px solid rgba(248, 113, 113, 0.3);
      padding: 0.4rem 0.75rem;
      font-size: 0.8rem;
    }

    .btn-danger:hover {
      background: rgba(248, 113, 113, 0.35);
      color: #ffffff;
    }

    .btn-secondary {
      background: rgba(56, 189, 248, 0.15);
      color: var(--accent-blue);
      border: 1px solid rgba(56, 189, 248, 0.3);
      padding: 0.4rem 0.75rem;
      font-size: 0.8rem;
      margin-right: 0.5rem;
    }

    .btn-secondary:hover {
      background: rgba(56, 189, 248, 0.3);
    }

    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 1rem;
      margin-bottom: 2rem;
    }

    .stat-card {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 12px;
      padding: 1.25rem;
    }

    .stat-card .label {
      color: var(--text-muted);
      font-size: 0.85rem;
      margin-bottom: 0.4rem;
    }

    .stat-card .value {
      font-size: 1.75rem;
      font-weight: 700;
    }

    .card {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 12px;
      overflow: hidden;
    }

    .card-header {
      padding: 1.25rem 1.5rem;
      border-bottom: 1px solid var(--border-color);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
    }

    .card-title {
      font-size: 1.1rem;
      font-weight: 600;
    }

    .search-input {
      background: #0f172a;
      border: 1px solid var(--border-color);
      border-radius: 8px;
      padding: 0.5rem 0.85rem;
      color: var(--text-main);
      font-size: 0.85rem;
      outline: none;
      width: 220px;
    }

    .search-input:focus {
      border-color: var(--accent-blue);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    th {
      background: rgba(15, 23, 42, 0.5);
      color: var(--text-muted);
      font-size: 0.8rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 1rem 1.5rem;
      border-bottom: 1px solid var(--border-color);
    }

    td {
      padding: 1rem 1.5rem;
      border-bottom: 1px solid var(--border-color);
      font-size: 0.9rem;
    }

    tr:last-child td {
      border-bottom: none;
    }

    tr:hover td {
      background: rgba(255, 255, 255, 0.02);
    }

    .code-tag {
      background: rgba(56, 189, 248, 0.1);
      color: var(--accent-blue);
      font-family: monospace;
      padding: 0.25rem 0.5rem;
      border-radius: 6px;
      font-size: 0.85rem;
      border: 1px solid rgba(56, 189, 248, 0.2);
    }

    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.75);
      backdrop-filter: blur(4px);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 1000;
    }

    .modal-overlay.active {
      display: flex;
    }

    .modal {
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: 16px;
      width: 100%;
      max-width: 480px;
      padding: 1.75rem;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.5);
    }

    .modal-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.25rem;
    }

    .modal-title {
      font-size: 1.2rem;
      font-weight: 700;
    }

    .close-btn {
      background: none;
      border: none;
      color: var(--text-muted);
      font-size: 1.5rem;
      cursor: pointer;
    }

    .form-group {
      margin-bottom: 1.25rem;
    }

    .form-group label {
      display: block;
      color: var(--text-muted);
      font-size: 0.85rem;
      margin-bottom: 0.4rem;
    }

    .form-input {
      width: 100%;
      background: #0f172a;
      border: 1px solid var(--border-color);
      border-radius: 8px;
      padding: 0.75rem 1rem;
      color: var(--text-main);
      font-size: 0.95rem;
      outline: none;
    }

    .form-input:focus {
      border-color: var(--accent-blue);
      box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
    }

    .alert {
      padding: 0.75rem 1rem;
      border-radius: 8px;
      margin-bottom: 1rem;
      font-size: 0.85rem;
      display: none;
    }

    .alert-error {
      background: rgba(248, 113, 113, 0.15);
      color: var(--accent-red);
      border: 1px solid rgba(248, 113, 113, 0.3);
    }

    .alert-success {
      background: rgba(52, 211, 153, 0.15);
      color: var(--accent-green);
      border: 1px solid rgba(52, 211, 153, 0.3);
    }
  </style>
</head>
<body>

  <header>
    <div class="brand">
      <div class="brand-logo">LS</div>
      <span class="brand-title">Lead Scraper Admin</span>
      <span class="badge-admin">Full Admin Control</span>
    </div>
    <div style="font-size: 0.85rem; color: var(--text-muted);">
      Railway & Render Cloud Active
    </div>
  </header>

  <main>
    <div class="hero-section">
      <div class="hero-text">
        <h1>User Access Management</h1>
        <p>Full control over user permissions, access grants, and instant access revocation.</p>
      </div>
      <button class="btn btn-primary" onclick="openModal()">
        + Add New User Access
      </button>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="label">Total Authorized Users</div>
        <div class="value" id="stat-total-users">-</div>
      </div>
      <div class="stat-card">
        <div class="label">Total Collected Leads</div>
        <div class="value" id="stat-total-leads">-</div>
      </div>
      <div class="stat-card">
        <div class="label">Currently Online</div>
        <div class="value" style="color: var(--accent-blue);" id="stat-online-users">0</div>
      </div>
    </div>

    <!-- Live User Activity Section -->
    <div class="card" style="margin-bottom: 2rem;">
      <div class="card-header">
        <div class="card-title">Live Device Activity</div>
        <button class="btn" style="background: transparent; color: var(--text-muted); border: 1px solid var(--border-color); padding: 0.35rem 0.75rem; font-size: 0.8rem;" onclick="loadActivity()">
          ↻ Refresh
        </button>
      </div>
      <div style="overflow-x: auto;">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Device & OS</th>
              <th>IP Address</th>
              <th>App Version</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody id="activity-table-body">
            <tr>
              <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 2rem;">Loading activity...</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">Authorized Users</div>
        <div style="display: flex; gap: 0.75rem; align-items: center;">
          <input type="text" class="search-input" id="search-users-input" placeholder="Search user ID or name..." oninput="renderFilteredUsers()">
          <button class="btn" style="background: transparent; color: var(--text-muted); border: 1px solid var(--border-color);" onclick="loadUsers()">
            ↻ Refresh
          </button>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>User ID</th>
            <th>Display Name</th>
            <th>Created At</th>
            <th>Last Active</th>
            <th style="text-align: right;">Action</th>
          </tr>
        </thead>
        <tbody id="user-table-body">
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 2rem;">Loading users...</td>
          </tr>
        </tbody>
      </table>
    </div>
  </main>

  <!-- Add User Modal -->
  <div class="modal-overlay" id="modal">
    <div class="modal">
      <div class="modal-header">
        <div class="modal-title">Create User Access</div>
        <button class="close-btn" onclick="closeModal()">&times;</button>
      </div>

      <div class="alert alert-error" id="modal-error"></div>
      <div class="alert alert-success" id="modal-success"></div>

      <form id="add-user-form" onsubmit="handleCreateUser(event)">
        <div class="form-group">
          <label for="input-user-id">User ID (Access Key)</label>
          <input type="text" id="input-user-id" class="form-input" placeholder="e.g. john_doe, agent_01" required>
        </div>
        <div class="form-group">
          <label for="input-display-name">Display Name (Optional)</label>
          <input type="text" id="input-display-name" class="form-input" placeholder="e.g. John Doe">
        </div>
        <div style="display: flex; gap: 0.75rem; justify-content: flex-end; margin-top: 1.5rem;">
          <button type="button" class="btn" style="background: transparent; border: 1px solid var(--border-color); color: var(--text-main);" onclick="closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Grant Access</button>
        </div>
      </form>
    </div>
  </div>

  <!-- Edit User Modal -->
  <div class="modal-overlay" id="edit-modal">
    <div class="modal">
      <div class="modal-header">
        <div class="modal-title">Edit User Details</div>
        <button class="close-btn" onclick="closeEditModal()">&times;</button>
      </div>

      <div class="alert alert-error" id="edit-modal-error"></div>
      <div class="alert alert-success" id="edit-modal-success"></div>

      <form id="edit-user-form" onsubmit="handleUpdateUser(event)">
        <div class="form-group">
          <label>User ID</label>
          <input type="text" id="edit-input-user-id" class="form-input" disabled style="opacity: 0.6;">
        </div>
        <div class="form-group">
          <label for="edit-input-display-name">Display Name</label>
          <input type="text" id="edit-input-display-name" class="form-input" required>
        </div>
        <div style="display: flex; gap: 0.75rem; justify-content: flex-end; margin-top: 1.5rem;">
          <button type="button" class="btn" style="background: transparent; border: 1px solid var(--border-color); color: var(--text-main);" onclick="closeEditModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Save Changes</button>
        </div>
      </form>
    </div>
  </div>

  <script>
    let allUsers = [];

    async function loadUsers() {
      try {
        const res = await fetch('/admin/api/users');
        const data = await res.json();

        if (!data.success) throw new Error(data.error);

        allUsers = data.users;
        document.getElementById('stat-total-users').innerText = allUsers.length;
        renderFilteredUsers();
      } catch (err) {
        console.error(err);
        document.getElementById('user-table-body').innerHTML = \`<tr><td colspan="5" style="text-align: center; color: var(--accent-red); padding: 2rem;">Error loading users: \${err.message}</td></tr>\`;
      }
    }

    async function loadActivity() {
      try {
        const res = await fetch('/admin/api/activity');
        const data = await res.json();
        
        if (!data.success) return;
        
        const tbody = document.getElementById('activity-table-body');
        if (data.activities.length === 0) {
          tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 2rem;">No devices have connected yet.</td></tr>';
          document.getElementById('stat-online-users').innerText = "0";
          return;
        }

        const nowMs = Date.now();
        let onlineCount = 0;

        tbody.innerHTML = data.activities.map(a => {
          const lastSeenMs = (a.last_seen_epoch || 0) * 1000;
          const diffMs = Math.max(0, nowMs - lastSeenMs);
          const diffMins = Math.floor(diffMs / 60000);
          
          let statusHtml = '';
          if (diffMins < 2) {
            statusHtml = '<span style="color: var(--accent-green);">🟢 Online</span>';
            onlineCount++;
          } else if (diffMins < 10) {
            statusHtml = '<span style="color: #fbbf24;">🟡 Away</span>';
          } else {
            statusHtml = '<span style="color: var(--text-muted);">⚫ Offline</span>';
          }

          let timeAgo = diffMins === 0 ? 'Just now' : (diffMins < 60 ? \`\${diffMins}m ago\` : \`\${Math.floor(diffMins/60)}h \${diffMins%60}m ago\`);

          return \`
            <tr>
              <td>
                <div style="font-weight: 600;">\${a.display_name || a.user_id}</div>
                <div style="font-size: 0.75rem; color: var(--text-muted);">\${a.user_id}</div>
              </td>
              <td>
                <div>\${a.device_name || 'Unknown'}</div>
                <div style="font-size: 0.75rem; color: var(--text-muted);">\${a.os_name || 'Unknown'} (\${a.os_version || '-'})</div>
              </td>
              <td><span class="code-tag">\${a.ip_address || '-'}</span></td>
              <td>\${a.app_version ? \`v\${a.app_version}\` : '-'}</td>
              <td>
                <div>\${statusHtml}</div>
                <div style="font-size: 0.7rem; color: var(--text-muted); margin-top: 0.2rem;">\${timeAgo}</div>
              </td>
            </tr>
          \`;
        }).join('');

        document.getElementById('stat-online-users').innerText = onlineCount;
      } catch (err) {
        console.error('Activity error:', err);
      }
    }

    function renderFilteredUsers() {
      const query = document.getElementById('search-users-input').value.toLowerCase().trim();
      const filtered = allUsers.filter(u => 
        u.user_id.toLowerCase().includes(query) || 
        (u.display_name && u.display_name.toLowerCase().includes(query))
      );

      const tbody = document.getElementById('user-table-body');
      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 2rem;">No matching users found.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered.map(u => \`
        <tr>
          <td><span class="code-tag">\${u.user_id}</span></td>
          <td>\${u.display_name || '-'}</td>
          <td>\${new Date(u.created_at).toLocaleDateString()}</td>
          <td>\${u.last_login ? new Date(u.last_login).toLocaleString() : '<span style="color: var(--text-muted);">Never</span>'}</td>
          <td style="text-align: right;">
            <button class="btn btn-secondary" onclick="openEditModal('\${u.user_id}', '\${u.display_name || ''}')">Edit</button>
            <button class="btn btn-danger" onclick="deleteUser('\${u.user_id}')">Revoke Access</button>
          </td>
        </tr>
      \`).join('');
    }

    async function loadStats() {
      try {
        const res = await fetch('/leads/stats');
        const data = await res.json();
        if (data.total_leads !== undefined) {
          document.getElementById('stat-total-leads').innerText = data.total_leads.toLocaleString();
        }
      } catch (err) {
        console.error('Stats error:', err);
      }
    }

    function openModal() {
      document.getElementById('modal').classList.add('active');
      document.getElementById('modal-error').style.display = 'none';
      document.getElementById('modal-success').style.display = 'none';
      document.getElementById('input-user-id').value = '';
      document.getElementById('input-display-name').value = '';
    }

    function closeModal() {
      document.getElementById('modal').classList.remove('active');
    }

    function openEditModal(userId, displayName) {
      document.getElementById('edit-modal').classList.add('active');
      document.getElementById('edit-modal-error').style.display = 'none';
      document.getElementById('edit-modal-success').style.display = 'none';
      document.getElementById('edit-input-user-id').value = userId;
      document.getElementById('edit-input-display-name').value = displayName;
    }

    function closeEditModal() {
      document.getElementById('edit-modal').classList.remove('active');
    }

    async function handleCreateUser(e) {
      e.preventDefault();
      const userId = document.getElementById('input-user-id').value;
      const displayName = document.getElementById('input-display-name').value;

      const errorEl = document.getElementById('modal-error');
      const successEl = document.getElementById('modal-success');
      errorEl.style.display = 'none';
      successEl.style.display = 'none';

      try {
        const res = await fetch('/admin/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: userId, display_name: displayName })
        });
        const data = await res.json();

        if (!data.success) {
          errorEl.innerText = data.error;
          errorEl.style.display = 'block';
          return;
        }

        successEl.innerText = 'Access granted to ' + userId;
        successEl.style.display = 'block';
        loadUsers();
        setTimeout(closeModal, 1200);
      } catch (err) {
        errorEl.innerText = err.message;
        errorEl.style.display = 'block';
      }
    }

    async function handleUpdateUser(e) {
      e.preventDefault();
      const userId = document.getElementById('edit-input-user-id').value;
      const displayName = document.getElementById('edit-input-display-name').value;

      const errorEl = document.getElementById('edit-modal-error');
      const successEl = document.getElementById('edit-modal-success');
      errorEl.style.display = 'none';
      successEl.style.display = 'none';

      try {
        const res = await fetch(\`/admin/api/users/\${userId}\`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ display_name: displayName })
        });
        const data = await res.json();

        if (!data.success) {
          errorEl.innerText = data.error;
          errorEl.style.display = 'block';
          return;
        }

        successEl.innerText = 'Updated user details';
        successEl.style.display = 'block';
        loadUsers();
        setTimeout(closeEditModal, 1200);
      } catch (err) {
        errorEl.innerText = err.message;
        errorEl.style.display = 'block';
      }
    }

    async function deleteUser(userId) {
      if (!confirm(\`Are you sure you want to REVOKE ACCESS for user '\${userId}'?\n\nThis will permanently delete this user from the system and block them from logging in.\`)) return;

      try {
        const res = await fetch(\`/admin/api/users/\${userId}\`, { method: 'DELETE' });
        const data = await res.json();
        if (!data.success) alert(data.error);
        else loadUsers();
      } catch (err) {
        alert(err.message);
      }
    }

    loadUsers();
    loadStats();
    loadActivity();
    
    // Auto refresh activity every 30 seconds
    setInterval(loadActivity, 30000);
  </script>
</body>
</html>`;

  res.send(html);
});

export default router;
