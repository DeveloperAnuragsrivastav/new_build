// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/

mod audio_solver;
mod config;
mod email_finder;
mod scraper;

use config::AppConfig;
use email_finder::{run_email_finder, EmailFinderCommand, EmailFinderState};
use reqwest::Client;
use rust_xlsxwriter::{Format, Workbook};
use scraper::{run_scraper, ScraperCommand, ScraperState};
use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::{mpsc, Mutex};

/// Returns the current app version and basic status info.
/// Used by the frontend to verify the Tauri bridge is working.
#[tauri::command]
fn get_app_info() -> serde_json::Value {
    serde_json::json!({
        "name": "Lead Scraper",
        "version": "0.1.0",
        "status": "running"
    })
}

/// Check if a session token exists locally (auto-login support).
/// Returns the cached session data if available, or null if not logged in.
#[tauri::command]
async fn get_cached_session() -> Result<serde_json::Value, String> {
    let config = AppConfig::load();
    if let Some(user_id) = config.user_id.clone() {
        // Try to re-authenticate with the API to get a fresh session token
        let api_url = config
            .api_base_url
            .clone()
            .unwrap_or_else(|| "http://localhost:3333".to_string());
        let client = Client::new();

        let res = client
            .post(format!("{}/auth/verify", api_url))
            .json(&serde_json::json!({ "user_id": user_id }))
            .send()
            .await;

        if let Ok(resp) = res {
            if resp.status().is_success() {
                if let Ok(data) = resp.json::<serde_json::Value>().await {
                    if data["valid"].as_bool().unwrap_or(false) {
                        // Update config with the fresh token
                        let mut new_config = AppConfig::load();
                        if let Some(token) = data["session_token"].as_str() {
                            new_config.session_token = Some(token.to_string());
                            let _ = new_config.save();
                        }

                        return Ok(serde_json::json!({
                            "logged_in": true,
                            "session_token": data["session_token"],
                            "display_name": data["display_name"],
                            "user_id": user_id
                        }));
                    }
                }
            }
        }
    }

    Ok(serde_json::json!({
        "logged_in": false
    }))
}

/// Check if first-run setup has been completed.
#[tauri::command]
fn is_setup_done() -> bool {
    let config = AppConfig::load();
    config.setup_done
}

/// Perform login via the Central API
#[tauri::command]
async fn login(user_id: String) -> Result<Value, String> {
    let config = AppConfig::load();
    let api_url = config
        .api_base_url
        .unwrap_or_else(|| "http://localhost:3333".to_string());

    let client = Client::new();
    let res = client
        .post(format!("{}/auth/verify", api_url))
        .json(&serde_json::json!({ "user_id": user_id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if res.status().is_success() {
        let data: Value = res.json().await.map_err(|e| e.to_string())?;

        // If login successful, save token locally
        if data["valid"].as_bool().unwrap_or(false) {
            let mut new_config = AppConfig::load();
            if let Some(token) = data["session_token"].as_str() {
                new_config.session_token = Some(token.to_string());
                new_config.user_id = Some(user_id);
                // We're ignoring the error here for simplicity in the command,
                // but in a real app you might want to handle it.
                let _ = new_config.save();
            }
        }

        Ok(data)
    } else {
        // Try to parse error message from API
        let data: Value = res
            .json()
            .await
            .unwrap_or(serde_json::json!({"error": "Failed to connect to API"}));
        Err(data["error"].as_str().unwrap_or("Login failed").to_string())
    }
}

/// Logout the current user by clearing the local session token.
#[tauri::command]
fn logout() -> Result<(), String> {
    let mut config = AppConfig::load();
    config.session_token = None;
    config.user_id = None;
    config.save()
}

/// Helper to get the API client, base URL, and current user_id
fn get_api_client() -> (Client, String, Option<String>) {
    let config = AppConfig::load();
    let api_url = config
        .api_base_url
        .unwrap_or_else(|| "http://localhost:3333".to_string());
    (Client::new(), api_url, config.user_id)
}

#[tauri::command]
async fn get_stats() -> Result<Value, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut req = client.get(format!("{}/leads/stats", api_url));
    if let Some(uid) = user_id {
        req = req.query(&[("user_id", uid)]);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    res.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_industries() -> Result<Value, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut req = client.get(format!("{}/leads/industries", api_url));
    if let Some(uid) = user_id {
        req = req.query(&[("user_id", uid)]);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    res.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_source_queries() -> Result<Value, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut req = client.get(format!("{}/leads/queries", api_url));
    if let Some(uid) = user_id {
        req = req.query(&[("user_id", uid)]);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    res.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_leads(
    filter: Option<String>,
    industry: Option<String>,
    search: Option<String>,
    source_query: Option<String>,
) -> Result<Value, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut request = client.get(format!("{}/leads/get", api_url));

    if let Some(uid) = user_id {
        request = request.query(&[("user_id", uid)]);
    }
    if let Some(f) = filter {
        request = request.query(&[("filter", f)]);
    }
    if let Some(i) = industry {
        request = request.query(&[("industry", i)]);
    }
    if let Some(s) = search {
        request = request.query(&[("search", s)]);
    }
    if let Some(q) = &source_query {
        if !q.is_empty() {
            request = request.query(&[("source_query", q)]);
        }
    }

    let res = request.send().await.map_err(|e| e.to_string())?;
    let data: Value = res.json().await.map_err(|e| e.to_string())?;
    Ok(data)
}

#[tauri::command]
async fn clear_leads(older_than: Option<String>) -> Result<Value, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut req = client.delete(format!("{}/leads/clear", api_url));
    if let Some(uid) = user_id {
        req = req.query(&[("user_id", uid)]);
    }
    if let Some(ot) = older_than {
        req = req.query(&[("older_than", ot)]);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    res.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_lead(lead_id: i64) -> Result<Value, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut req = client.delete(format!("{}/leads/{}", api_url, lead_id));
    if let Some(uid) = user_id {
        req = req.query(&[("user_id", uid)]);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    res.json().await.map_err(|e| e.to_string())
}

fn sanitize_sheet_name(name: &str) -> String {
    let invalid_chars = [':', '\\', '/', '?', '*', '[', ']'];
    let clean: String = name
        .chars()
        .filter(|c| !invalid_chars.contains(c))
        .collect();
    let clean_trimmed = clean.trim();
    if clean_trimmed.is_empty() {
        "Sheet1".to_string()
    } else {
        clean_trimmed.chars().take(31).collect()
    }
}

fn write_sheet_headers(
    worksheet: &mut rust_xlsxwriter::Worksheet,
    cols: &[String],
    format: &Format,
) -> Result<(), String> {
    for (i, col) in cols.iter().enumerate() {
        let label = match col.as_str() {
            "email" => "Email Address",
            "company_name" => "Company Name",
            "name" => "Contact Name",
            "contact" => "Phone / Contact",
            "website" => "Website URL",
            "industry" => "Industry Sector",
            "source_query" => "Source Search Query",
            "date_collected" => "Date Collected",
            "submitted_by_user" => "Submitted By",
            _ => col.as_str(),
        };
        worksheet
            .write_string_with_format(0, i as u16, label, format)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_sheet_rows(
    worksheet: &mut rust_xlsxwriter::Worksheet,
    cols: &[String],
    leads: &[&Value],
) -> Result<(), String> {
    for (row_idx, lead) in leads.iter().enumerate() {
        let r = (row_idx + 1) as u32;
        for (col_idx, col) in cols.iter().enumerate() {
            let val = lead[col.as_str()].as_str().unwrap_or("");
            let _ = worksheet.write_string(r, col_idx as u16, val);
        }
    }
    Ok(())
}

#[tauri::command]
async fn export_leads(
    filter: Option<String>,
    industry: Option<String>,
    search: Option<String>,
    source_query: Option<String>,
    email_filter: Option<String>,
    categorize_by: Option<String>,
    columns: Option<Vec<String>>,
    selected_ids: Option<Vec<i64>>,
) -> Result<String, String> {
    let (client, api_url, user_id) = get_api_client();
    let mut request = client.get(format!("{}/leads/get", api_url));
    request = request.query(&[("limit", "50000")]);

    if let Some(uid) = user_id {
        request = request.query(&[("user_id", uid)]);
    }
    if let Some(f) = &filter {
        if f != "all" {
            request = request.query(&[("filter", f)]);
        }
    }
    if let Some(i) = &industry {
        if !i.is_empty() {
            request = request.query(&[("industry", i)]);
        }
    }
    if let Some(s) = &search {
        if !s.is_empty() {
            request = request.query(&[("search", s)]);
        }
    }
    if let Some(q) = &source_query {
        if !q.is_empty() {
            request = request.query(&[("source_query", q)]);
        }
    }

    let res = request.send().await.map_err(|e| e.to_string())?;
    let mut data: Value = res.json().await.map_err(|e| e.to_string())?;

    let leads_list = data["leads"]
        .as_array_mut()
        .ok_or("Failed to parse leads")?;

    // Email status filter
    if let Some(ef) = &email_filter {
        if ef == "with_email" {
            leads_list.retain(|lead| {
                let email = lead["email"].as_str().unwrap_or("").trim();
                !email.is_empty() && email != "-"
            });
        } else if ef == "without_email" {
            leads_list.retain(|lead| {
                let email = lead["email"].as_str().unwrap_or("").trim();
                email.is_empty() || email == "-"
            });
        }
    }

    if let Some(ids) = &selected_ids {
        if !ids.is_empty() {
            leads_list.retain(|lead| {
                if let Some(id) = lead["id"].as_i64() {
                    ids.contains(&id)
                } else {
                    false
                }
            });
        }
    }

    let default_cols = vec![
        "website".to_string(),
        "name".to_string(),
        "email".to_string(),
        "company_name".to_string(),
        "contact".to_string(),
        "industry".to_string(),
        "date_collected".to_string(),
    ];
    let selected_cols = columns.as_ref().unwrap_or(&default_cols);

    let mut workbook = Workbook::new();
    let header_format = Format::new().set_bold();

    let category_mode = categorize_by.as_deref().unwrap_or("none");

    if category_mode == "industry" {
        let mut industries_map: std::collections::BTreeMap<String, Vec<&Value>> =
            std::collections::BTreeMap::new();
        for lead in leads_list.iter() {
            let ind = lead["industry"].as_str().unwrap_or("Uncategorized").trim();
            let key = if ind.is_empty() {
                "Uncategorized".to_string()
            } else {
                ind.to_string()
            };
            industries_map.entry(key).or_default().push(lead);
        }

        if industries_map.is_empty() {
            let worksheet = workbook.add_worksheet();
            let _ = worksheet.set_name("Leads");
            write_sheet_headers(worksheet, selected_cols, &header_format)?;
        } else {
            for (ind_name, ind_leads) in industries_map {
                let worksheet = workbook.add_worksheet();
                let sanitized_name = sanitize_sheet_name(&ind_name);
                let _ = worksheet.set_name(&sanitized_name);
                write_sheet_headers(worksheet, selected_cols, &header_format)?;
                write_sheet_rows(worksheet, selected_cols, &ind_leads)?;
            }
        }
    } else if category_mode == "date" {
        let mut date_map: std::collections::BTreeMap<String, Vec<&Value>> =
            std::collections::BTreeMap::new();
        for lead in leads_list.iter() {
            let dt = lead["date_collected"]
                .as_str()
                .unwrap_or("Unknown Date")
                .trim();
            let key = if dt.is_empty() {
                "Unknown Date".to_string()
            } else {
                dt.to_string()
            };
            date_map.entry(key).or_default().push(lead);
        }

        if date_map.is_empty() {
            let worksheet = workbook.add_worksheet();
            let _ = worksheet.set_name("Leads");
            write_sheet_headers(worksheet, selected_cols, &header_format)?;
        } else {
            for (date_name, date_leads) in date_map {
                let worksheet = workbook.add_worksheet();
                let sanitized_name = sanitize_sheet_name(&date_name);
                let _ = worksheet.set_name(&sanitized_name);
                write_sheet_headers(worksheet, selected_cols, &header_format)?;
                write_sheet_rows(worksheet, selected_cols, &date_leads)?;
            }
        }
    } else {
        let worksheet = workbook.add_worksheet();
        let _ = worksheet.set_name("All Leads");
        write_sheet_headers(worksheet, selected_cols, &header_format)?;
        let refs: Vec<&Value> = leads_list.iter().collect();
        write_sheet_rows(worksheet, selected_cols, &refs)?;
    }

    let default_path = dirs::download_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(format!(
            "leads_export_{}.xlsx",
            chrono::Local::now().format("%Y%m%d_%H%M%S")
        ));

    workbook.save(&default_path).map_err(|e| e.to_string())?;

    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open")
        .arg("-R")
        .arg(&default_path)
        .spawn();
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("explorer")
        .arg("/select,")
        .arg(&default_path)
        .spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open")
        .arg(default_path.parent().unwrap_or(std::path::Path::new(".")))
        .spawn();

    Ok(default_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn start_scraper(
    app: AppHandle,
    state: State<'_, ScraperState>,
    queries: Vec<String>,
    headless: bool,
    proxy: Option<String>,
    excluded_domains: Option<Vec<String>>,
) -> Result<(), String> {
    let (tx, rx) = mpsc::channel(32);

    // Store the sender in global state so we can pause/stop it
    {
        let mut tx_lock = state.tx.lock().await;
        *tx_lock = Some(tx);
    }

    let domains = excluded_domains.unwrap_or_default();

    // Spawn the scraper task in the background
    tauri::async_runtime::spawn(async move {
        if let Err(e) = run_scraper(app, queries, headless, proxy, rx, domains).await {
            eprintln!("Scraper error: {}", e);
        }
    });

    Ok(())
}

#[tauri::command]
async fn pause_scraper(state: State<'_, ScraperState>) -> Result<(), String> {
    let tx_lock = state.tx.lock().await;
    if let Some(tx) = &*tx_lock {
        let _ = tx.send(ScraperCommand::Pause).await;
    }
    Ok(())
}

#[tauri::command]
async fn resume_scraper(state: State<'_, ScraperState>) -> Result<(), String> {
    let tx_lock = state.tx.lock().await;
    if let Some(tx) = &*tx_lock {
        let _ = tx.send(ScraperCommand::Resume).await;
    }
    Ok(())
}

#[tauri::command]
async fn stop_scraper(state: State<'_, ScraperState>) -> Result<(), String> {
    let mut tx_lock = state.tx.lock().await;
    if let Some(tx) = tx_lock.take() {
        let _ = tx.send(ScraperCommand::Stop).await;
    }
    Ok(())
}

#[tauri::command]
async fn start_email_finder(
    app: AppHandle,
    state: State<'_, EmailFinderState>,
    queries: Vec<String>,
    excluded_domains: Vec<String>,
) -> Result<(), String> {
    let (tx, rx) = mpsc::channel(32);

    // Store the sender in global state so we can stop it
    {
        let mut tx_lock = state.tx.lock().await;
        *tx_lock = Some(tx);
    }

    // Spawn the email finder task in the background
    tauri::async_runtime::spawn(async move {
        if let Err(e) = run_email_finder(app, rx, queries, excluded_domains).await {
            eprintln!("Email Finder error: {}", e);
        }
    });

    Ok(())
}

#[tauri::command]
async fn stop_email_finder(state: State<'_, EmailFinderState>) -> Result<(), String> {
    let mut tx_lock = state.tx.lock().await;
    if let Some(tx) = tx_lock.take() {
        let _ = tx.send(EmailFinderCommand::Stop).await;
    }
    Ok(())
}

#[tauri::command]
async fn send_click(state: State<'_, ScraperState>, x: f64, y: f64) -> Result<(), String> {
    let p_lock = state.page.lock().await;
    if let Some(page) = &*p_lock {
        use chromiumoxide::cdp::browser_protocol::input::{
            DispatchMouseEventParams, DispatchMouseEventType, MouseButton,
        };

        let press = DispatchMouseEventParams::builder()
            .r#type(DispatchMouseEventType::MousePressed)
            .x(x)
            .y(y)
            .button(MouseButton::Left)
            .click_count(1)
            .build()
            .unwrap();

        let release = DispatchMouseEventParams::builder()
            .r#type(DispatchMouseEventType::MouseReleased)
            .x(x)
            .y(y)
            .button(MouseButton::Left)
            .click_count(1)
            .build()
            .unwrap();

        page.execute(press).await.map_err(|e| e.to_string())?;
        page.execute(release).await.map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn get_dir_size(path: &std::path::Path) -> u64 {
    let mut total = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    total += meta.len();
                } else if meta.is_dir() {
                    total += get_dir_size(&entry.path());
                }
            }
        }
    }
    total
}

#[tauri::command]
async fn download_chromium(app: AppHandle) -> Result<String, String> {
    use chromiumoxide_fetcher::{BrowserFetcher, BrowserFetcherOptions};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    let browser_dir = dirs::data_local_dir()
        .unwrap_or_else(|| std::env::current_dir().unwrap())
        .join("lead_scraper_browser");

    std::fs::create_dir_all(&browser_dir)
        .map_err(|e| format!("Failed to create directory: {}", e))?;

    let options = BrowserFetcherOptions::builder()
        .with_path(&browser_dir)
        .build()
        .map_err(|e| e.to_string())?;

    let fetcher = BrowserFetcher::new(options);
    let is_done = Arc::new(AtomicBool::new(false));
    let is_done_clone = is_done.clone();
    let app_clone = app.clone();
    let monitor_dir = browser_dir.clone();

    // Spawn background task to monitor real-time file size & calculate percentage
    tokio::task::spawn(async move {
        let expected_archive_bytes = 145_000_000.0f64; // ~145 MB Chromium archive
        while !is_done_clone.load(Ordering::Relaxed) {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;

            let current_bytes = get_dir_size(&monitor_dir);

            if current_bytes > 0 {
                let current_mb = (current_bytes as f64) / (1024.0 * 1024.0);

                let (status_msg, percent) = if (current_bytes as f64) <= expected_archive_bytes {
                    // Downloading phase (0 to 145 MB)
                    let downloaded_mb = current_mb;
                    let total_mb = 145.0f64;
                    let pct = ((current_bytes as f64) / expected_archive_bytes) * 90.0;
                    (
                        format!(
                            "Downloading Search Engine... {:.1} MB / {:.1} MB ({:.0}%)",
                            downloaded_mb, total_mb, pct
                        ),
                        pct,
                    )
                } else {
                    // Extracting & Installing phase (> 145 MB)
                    let pct = 90.0 + ((current_mb - 145.0) / (300.0 - 145.0)) * 8.0;
                    let clamped_pct = pct.min(98.0);
                    (
                        format!(
                            "Extracting & Installing Search Engine... ({:.0}%)",
                            clamped_pct
                        ),
                        clamped_pct,
                    )
                };

                let _ = app_clone.emit(
                    "download_progress",
                    serde_json::json!({
                        "status": status_msg,
                        "percent": percent
                    }),
                );
            }
        }
    });

    let _ = app.emit(
        "download_progress",
        serde_json::json!({
            "status": "Starting download... 0.0 MB / 145.0 MB (0%)",
            "percent": 0.0
        }),
    );

    let browser_info = match fetcher.fetch().await {
        Ok(info) => {
            is_done.store(true, Ordering::Relaxed);
            info
        }
        Err(e) => {
            is_done.store(true, Ordering::Relaxed);
            use std::error::Error;
            let mut err_msg = format!("Download failed: {}", e);
            let mut current = e.source();
            while let Some(cause) = current {
                err_msg.push_str(&format!("\nCaused by: {}", cause));
                current = cause.source();
            }
            eprintln!("{}", err_msg);
            return Err(err_msg);
        }
    };

    let mut config = AppConfig::load();
    config.browser_path = Some(browser_info.executable_path.to_string_lossy().to_string());
    config.setup_done = true;
    config
        .save()
        .map_err(|e| format!("Failed to save config: {}", e))?;

    let _ = app.emit(
        "download_progress",
        serde_json::json!({
            "status": "Extraction Complete! (100%)",
            "percent": 100.0
        }),
    );

    Ok(browser_info.executable_path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let client = reqwest::Client::builder()
                    .timeout(std::time::Duration::from_secs(5))
                    .build()
                    .unwrap_or_else(|_| reqwest::Client::new());
                    
                loop {
                    let config = AppConfig::load();
                    if let Some(user_id) = config.user_id {
                        let api_url = config
                            .api_base_url
                            .unwrap_or_else(|| "http://localhost:3333".to_string());
                        
                        let device_name = std::env::var("COMPUTERNAME")
                            .or_else(|_| std::env::var("HOSTNAME"))
                            .or_else(|_| std::env::var("USER"))
                            .unwrap_or_else(|_| "Unknown Device".to_string());
                        
                        let app_version = handle.package_info().version.to_string();

                        let _ = client
                            .post(format!("{}/telemetry/heartbeat", api_url))
                            .json(&serde_json::json!({
                                "user_id": user_id,
                                "device_name": device_name,
                                "os_name": std::env::consts::OS,
                                "os_version": std::env::consts::ARCH,
                                "app_version": app_version,
                            }))
                            .send()
                            .await;
                    }
                    // Wait 60 seconds before sending the next heartbeat
                    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                }
            });
            Ok(())
        })
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(ScraperState {
            tx: Mutex::new(None),
            page: Mutex::new(None),
        })
        .manage(EmailFinderState {
            tx: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            get_cached_session,
            is_setup_done,
            login,
            logout,
            get_stats,
            get_industries,
            get_source_queries,
            get_leads,
            export_leads,
            clear_leads,
            delete_lead,
            start_scraper,
            pause_scraper,
            resume_scraper,
            stop_scraper,
            start_email_finder,
            stop_email_finder,
            send_click,
            download_chromium
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app_handle, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                // Kill dangling browser processes matching our profile dir
                #[cfg(not(target_os = "windows"))]
                let _ = std::process::Command::new("pkill")
                    .args(["-f", "lead_scraper_persistent_profile"])
                    .spawn();
                    
                #[cfg(target_os = "windows")]
                let _ = std::process::Command::new("powershell")
                    .args(["-Command", "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'lead_scraper_persistent_profile' } | Invoke-CimMethod -MethodName Terminate"])
                    .spawn();
            }
        });
}
