/**
 * Lead Scraper — Central API Server
 *
 * Architecture.md §3:
 *   Central backend (server, developer-owned) — Auth + Leads API
 *   in front of MySQL. Single shared source of truth.
 *
 * Endpoints (Architecture.md §5):
 *   POST /auth/verify    — Validate user_id, return session_token
 *   POST /leads/upload   — Insert leads with global dedup
 *   GET  /leads/get      — Fetch leads with filters
 *   GET  /leads/stats    — Dashboard metric-strip numbers
 */

import express from 'express';
import cors from 'cors';
import { testConnection } from './db/connection.js';
import authRoutes from './routes/auth.js';
import leadsRoutes from './routes/leads.js';
import adminRoutes from './routes/admin.js';
import telemetryRoutes from './routes/telemetry.js';
import updaterRoutes from './routes/updater.js';

const app = express();
const PORT = parseInt(process.env.PORT || '3001');

// ---- Middleware ----
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.originalUrl} → ${res.statusCode} (${duration}ms)`);
  });
  next();
});

// ---- Routes ----
app.get('/', (req, res) => {
  res.redirect('/admin');
});
app.use('/auth', authRoutes);
app.use('/leads', leadsRoutes);
app.use('/admin', adminRoutes);
app.use('/telemetry', telemetryRoutes);
app.use('/updater', updaterRoutes);

// Health check
app.get('/health', async (req, res) => {
  const dbOk = await testConnection();
  res.json({
    status: dbOk ? 'healthy' : 'degraded',
    database: dbOk ? 'connected' : 'disconnected',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ---- Start ----
async function start() {
  console.log('Lead Scraper Central API');
  console.log('========================\n');

  // Test DB connection
  const dbOk = await testConnection();
  if (dbOk) {
    console.log('✅ MySQL connection OK\n');
  } else {
    console.warn('⚠️  MySQL connection failed — some endpoints will error.');
    console.warn('   Run: npm run migrate  (after MySQL is ready)\n');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 API server listening on 0.0.0.0:${PORT}`);
    console.log(`   Health: /health`);
    console.log(`   Admin Dashboard: /admin`);
    console.log(`\n   Endpoints:`);
    console.log(`   POST /auth/verify`);
    console.log(`   POST /leads/upload`);
    console.log(`   GET  /leads/get`);
    console.log(`   GET  /leads/stats`);
    console.log(`   GET  /leads/industries`);
    console.log(`   GET  /admin (Admin Web Dashboard)`);
    console.log(`   POST /admin/api/users (Create user access)\n`);
  });
}

start();
