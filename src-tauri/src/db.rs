use rusqlite::{Connection, Result};
use std::fs;
use std::path::PathBuf;

pub fn init_db() -> Result<Connection> {
    let db_dir = dirs::home_dir()
        .unwrap_or_else(|| std::env::current_dir().unwrap())
        .join(".lead_scraper");

    if !db_dir.exists() {
        fs::create_dir_all(&db_dir).expect("Failed to create .lead_scraper directory");
    }

    let db_path = db_dir.join("leads.sqlite");
    let conn = Connection::open(db_path)?;

    // Create the leads table exactly matching the old remote schema
    conn.execute(
        "CREATE TABLE IF NOT EXISTS leads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            website TEXT NOT NULL,
            name TEXT,
            email TEXT,
            company_name TEXT,
            contact TEXT,
            industry TEXT,
            country TEXT,
            source_query TEXT,
            date_collected TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            submitted_by INTEGER
        )",
        [],
    )?;

    // Unique index on website to avoid duplicates locally
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_website ON leads (website)",
        [],
    )?;

    Ok(conn)
}
