/**
 * Database migration script.
 * Creates the users and leads tables as defined in Architecture.md §4.
 *
 * Run with: npm run migrate
 */

import { query, testConnection } from './connection.js';

const MIGRATIONS = [
  {
    name: 'Create users table',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(64) UNIQUE NOT NULL,
        display_name VARCHAR(128),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_login TIMESTAMP NULL
      )
    `,
  },
  {
    name: 'Create leads table',
    sql: `
      CREATE TABLE IF NOT EXISTS leads (
        id INT AUTO_INCREMENT PRIMARY KEY,
        website VARCHAR(255) UNIQUE NOT NULL,
        name VARCHAR(128),
        email VARCHAR(128),
        company_name VARCHAR(255),
        contact VARCHAR(64),
        industry VARCHAR(128),
        country VARCHAR(128),
        source_query TEXT,
        submitted_by INT,
        date_collected DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (submitted_by) REFERENCES users(id)
      )
    `,
  },
  {
    name: 'Create index on leads.date_collected',
    sql: `CREATE INDEX idx_leads_date ON leads(date_collected)`,
    // Index creation will fail silently if it already exists
    ignoreError: true,
  },
  {
    name: 'Create index on leads.industry',
    sql: `CREATE INDEX idx_leads_industry ON leads(industry)`,
    ignoreError: true,
  },
  {
    name: 'Seed admin user',
    sql: `INSERT IGNORE INTO users (user_id, display_name) VALUES ('admin', 'Admin User')`,
  },
  {
    name: 'Add country column to leads (if not exists)',
    sql: `ALTER TABLE leads ADD COLUMN country VARCHAR(128)`,
    ignoreError: true, // Will fail if column already exists
  },
  {
    name: 'Create activity_log table',
    sql: `
      CREATE TABLE IF NOT EXISTS activity_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        device_name VARCHAR(128),
        os_name VARCHAR(64),
        os_version VARCHAR(64),
        app_version VARCHAR(32),
        ip_address VARCHAR(45),
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_user (user_id)
      )
    `,
  },
  {
    name: 'Drop standalone website index if exists',
    sql: `ALTER TABLE leads DROP INDEX website`,
    ignoreError: true,
  },
  {
    name: 'Add composite unique key on (submitted_by, website)',
    sql: `ALTER TABLE leads ADD UNIQUE KEY idx_user_website (submitted_by, website)`,
    ignoreError: true,
  },
];

async function migrate() {
  console.log('Testing database connection...');
  const connected = await testConnection();
  if (!connected) {
    console.error('Cannot connect to the database. Is MySQL running?');
    process.exit(1);
  }
  console.log('Connected to MySQL.\n');

  for (const migration of MIGRATIONS) {
    try {
      await query(migration.sql);
      console.log(`✅ ${migration.name}`);
    } catch (err) {
      if (migration.ignoreError) {
        console.log(`⏩ ${migration.name} (already exists)`);
      } else {
        console.error(`❌ ${migration.name}: ${err.message}`);
        process.exit(1);
      }
    }
  }

  console.log('\nMigration complete.');
  process.exit(0);
}

migrate();
