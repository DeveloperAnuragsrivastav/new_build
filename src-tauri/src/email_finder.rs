use chromiumoxide::browser::{Browser, BrowserConfig};
use futures::StreamExt;
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{mpsc, Mutex};

use crate::config::AppConfig;
use crate::scraper::guess_country;

#[derive(Clone, Debug)]
pub enum EmailFinderCommand {
    Stop,
}

#[derive(Clone, Serialize)]
pub struct EmailFinderLogEvent {
    pub message: String,
    pub level: String,
}

#[derive(Clone, Serialize)]
pub struct EmailFinderProgressEvent {
    pub current: usize,
    pub total: usize,
    pub emails_found: usize,
    pub phones_found: usize,
}

pub struct EmailFinderState {
    pub tx: Mutex<Option<mpsc::Sender<EmailFinderCommand>>>,
}

fn email_pattern() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}").unwrap())
}

fn phone_pattern() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(\+?\d{1,3}[\s-]?)?(\(?\d{2,5}\)?[\s-]?)\d{3,4}[\s-]?\d{3,4}").unwrap()
    })
}

fn link_pattern() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    // basic regex to find hrefs in a tags
    RE.get_or_init(|| {
        Regex::new(r#"(?i)href=["']([^"']*(?:contact|about|reach)[^"']*)["']"#).unwrap()
    })
}

fn auto_clip_url(raw_url: &str) -> String {
    if let Ok(url) = reqwest::Url::parse(raw_url) {
        if let Some(host) = url.host_str() {
            return format!("{}://{}", url.scheme(), host);
        }
    }
    raw_url.to_string()
}

fn get_api_client() -> (Client, String) {
    let config = AppConfig::load();
    let api_url = config
        .api_base_url
        .unwrap_or_else(|| "http://localhost:3333".to_string());
    (Client::new(), api_url)
}

async fn extract_contact_info(text: &str) -> (Option<String>, Option<String>) {
    let mut email = None;
    let mut phone = None;

    if let Some(m) = email_pattern().find(text) {
        let e = m.as_str().to_lowercase();
        // Avoid common fake/system emails or image files
        if !e.ends_with(".png")
            && !e.ends_with(".jpg")
            && !e.contains("sentry")
            && !e.contains("example")
        {
            email = Some(e);
        }
    }

    if let Some(m) = phone_pattern().find(text) {
        let p = m.as_str().to_string();
        if p.len() >= 8 {
            phone = Some(p);
        }
    }

    (email, phone)
}

async fn scan_tier_1_http(client: &Client, url: &str) -> (Option<String>, Option<String>) {
    let mut email = None;
    let mut phone = None;

    // Fetch homepage
    if let Ok(resp) = client
        .get(url)
        .timeout(Duration::from_secs(10))
        .send()
        .await
    {
        if let Ok(text) = resp.text().await {
            let (e, p) = extract_contact_info(&text).await;
            if e.is_some() {
                email = e;
            }
            if p.is_some() {
                phone = p;
            }

            // If we didn't find both, let's try to find a contact page
            if email.is_none() || phone.is_none() {
                let mut contact_links = Vec::new();
                for caps in link_pattern().captures_iter(&text) {
                    if let Some(link) = caps.get(1) {
                        let link_str = link.as_str();
                        if link_str.starts_with("http") {
                            contact_links.push(link_str.to_string());
                        } else if link_str.starts_with("/") {
                            contact_links.push(format!(
                                "{}{}",
                                url.trim_end_matches('/'),
                                link_str
                            ));
                        } else {
                            contact_links.push(format!(
                                "{}/{}",
                                url.trim_end_matches('/'),
                                link_str
                            ));
                        }
                    }
                    if contact_links.len() >= 2 {
                        break;
                    }
                }

                for cl in contact_links {
                    if let Ok(c_resp) = client
                        .get(&cl)
                        .timeout(Duration::from_secs(10))
                        .send()
                        .await
                    {
                        if let Ok(c_text) = c_resp.text().await {
                            let (ce, cp) = extract_contact_info(&c_text).await;
                            if ce.is_some() && email.is_none() {
                                email = ce;
                            }
                            if cp.is_some() && phone.is_none() {
                                phone = cp;
                            }
                        }
                    }
                    if email.is_some() && phone.is_some() {
                        break;
                    }
                }
            }
        }
    }

    (email, phone)
}

pub async fn run_email_finder(
    app: AppHandle,
    mut rx: mpsc::Receiver<EmailFinderCommand>,
    queries: Vec<String>,
    excluded_domains: Vec<String>,
) -> Result<(), String> {
    let emit_log = |msg: &str, level: &str| {
        let _ = app.emit(
            "email_finder_log",
            EmailFinderLogEvent {
                message: msg.to_string(),
                level: level.to_string(),
            },
        );
    };

    let emit_progress = |current: usize, total: usize, emails_found: usize, phones_found: usize| {
        let _ = app.emit(
            "email_finder_progress",
            EmailFinderProgressEvent {
                current,
                total,
                emails_found,
                phones_found,
            },
        );
    };

    emit_log("Starting Missing Email Finder...", "info");

    let (api_client, api_url) = get_api_client();
    let config = AppConfig::load();
    let user_id_str = config.user_id.clone().unwrap_or_default();

    emit_log("Fetching leads from database...", "info");

    // Fetch all leads for this user
    let mut request = api_client.get(format!("{}/leads/get", api_url));
    request = request.query(&[("limit", "50000")]);
    if !user_id_str.is_empty() {
        request = request.query(&[("user_id", &user_id_str)]);
    }

    let res = request.send().await.map_err(|e| e.to_string())?;
    let data: Value = res.json().await.map_err(|e| e.to_string())?;

    let leads = data["leads"].as_array().ok_or("Failed to parse leads")?;

    // Filter leads missing email or contact AND matching our current queries
    let mut missing_leads = Vec::new();
    for lead in leads {
        let email = lead["email"].as_str().unwrap_or("").trim();
        let contact = lead["contact"].as_str().unwrap_or("").trim();
        let website = lead["website"].as_str().unwrap_or("").trim();
        let source_query = lead["source_query"].as_str().unwrap_or("").trim();

        let matches_query = queries.is_empty()
            || queries
                .iter()
                .any(|q| q.to_lowercase() == source_query.to_lowercase());
        
        let missing_email = email.is_empty() || email == "-";
        let missing_contact = contact.is_empty() || contact == "-";

        if matches_query && !website.is_empty() && (missing_email || missing_contact) {
            missing_leads.push((website.to_string(), source_query.to_string()));
        }
    }

    missing_leads.sort_by(|a, b| a.0.cmp(&b.0));
    missing_leads.dedup_by(|a, b| a.0 == b.0); // Unique websites only

    // Remove blacklisted domains + user excluded domains
    missing_leads.retain(|w| {
        let url_lower = w.0.to_lowercase();
        // Default blacklist
        let default_blocked = !url_lower.contains("facebook.com")
            && !url_lower.contains("linkedin.com")
            && !url_lower.contains("twitter.com")
            && !url_lower.contains("instagram.com")
            && !url_lower.contains("youtube.com");
        // User excluded domains
        let user_allowed = !excluded_domains.iter().any(|d| url_lower.contains(d));
        default_blocked && user_allowed
    });

    let total_missing = missing_leads.len();
    emit_log(
        &format!(
            "Found {} unique websites missing contact info.",
            total_missing
        ),
        "info",
    );
    emit_progress(0, total_missing, 0, 0);

    if total_missing == 0 {
        emit_log("No missing leads to process.", "success");
        return Ok(());
    }

    // Initialize HTTP Client for Tier 1
    let http_client = Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .build()
        .map_err(|e| e.to_string())?;

    let mut emails_found = 0;
    let mut phones_found = 0;

    // We'll prepare browser config just in case we need Tier 2
    let mut browser_opt = None;

    for (idx, (original_website, source_query)) in missing_leads.into_iter().enumerate() {
        // Check for stop signal
        if let Ok(EmailFinderCommand::Stop) = rx.try_recv() {
            emit_log("Email Finder stopped by user.", "warn");
            break;
        }

        let root_url = auto_clip_url(&original_website);
        emit_log(
            &format!("Scanning [{}/{}] {}...", idx + 1, total_missing, root_url),
            "info",
        );

        // Tier 1: Fast HTTP
        let (mut email, mut phone) = scan_tier_1_http(&http_client, &root_url).await;

        // Tier 2: Chromium Fallback if either is missing
        if email.is_none() || phone.is_none() {
            emit_log("Running deep scan for missing info...", "warn");

            if browser_opt.is_none() {
                emit_log("Warming up deep scan engine...", "info");

                let mut builder = BrowserConfig::builder()
                    .arg("--no-sandbox")
                    .arg("--disable-setuid-sandbox")
                    .arg("--disable-dev-shm-usage")
                    .arg("--disable-gpu")
                    .arg("--headless=new");

                if let Some(path) = &config.browser_path {
                    builder = builder.chrome_executable(path);
                }

                match builder.build() {
                    Ok(b) => match Browser::launch(b).await {
                        Ok((browser, mut handler)) => {
                            tokio::task::spawn(async move {
                                while let Some(_) = handler.next().await {}
                            });
                            browser_opt = Some(browser);
                            emit_log("Deep scan engine ready.", "success");
                        }
                        Err(e) => {
                            emit_log(&format!("Deep scan engine failed to start: {}", e), "error")
                        }
                    },
                    Err(e) => emit_log(
                        &format!("Deep scan engine configuration failed: {}", e),
                        "error",
                    ),
                }
            }

            if let Some(browser) = &browser_opt {
                emit_log(&format!("Deep scanning {}...", root_url), "info");
                match browser.new_page(&root_url).await {
                    Ok(page) => {
                        let _ = page.wait_for_navigation().await;
                        tokio::time::sleep(Duration::from_secs(3)).await; // wait for JS render

                        match page
                            .evaluate("document.body.innerText || document.body.textContent")
                            .await
                        {
                            Ok(res) => {
                                if let Some(text) = res.value().and_then(|v| v.as_str()) {
                                    let (ce, cp) = extract_contact_info(text).await;
                                    if email.is_none() {
                                        email = ce;
                                    }
                                    if phone.is_none() {
                                        phone = cp;
                                    }

                                    if email.is_none() && phone.is_none() {
                                        emit_log("Deep scan found no additional contacts.", "warn");
                                    }
                                } else {
                                    emit_log("Deep scan found no readable text.", "warn");
                                }
                            }
                            Err(e) => emit_log(&format!("Deep scan read error: {}", e), "error"),
                        }
                        let _ = page.close().await;
                    }
                    Err(e) => emit_log(&format!("Deep scan failed to open page: {}", e), "error"),
                }
            } else {
                emit_log("Deep scan engine is unavailable.", "error");
            }
        }

        if email.is_some() || phone.is_some() {
            let e_str = email.clone().unwrap_or_default();
            let p_str = phone.clone().unwrap_or_default();

            emit_log(
                &format!("Found -> Email: '{}', Phone: '{}'", e_str, p_str),
                "success",
            );

            let country = guess_country(&p_str, &root_url, &e_str, &source_query);

            // Upload to central-api
            let payload = serde_json::json!({
                "user_id": user_id_str,
                "website": original_website, // Use original website so it updates the correct DB row
                "email": e_str,
                "contact": p_str,
                "country": country
            });

            if let Ok(resp) = api_client
                .put(format!("{}/leads/update-contact", api_url))
                .json(&payload)
                .send()
                .await
            {
                if resp.status().is_success() {
                    if !e_str.is_empty() {
                        emails_found += 1;
                    }
                    if !p_str.is_empty() {
                        phones_found += 1;
                    }
                }
            }
        } else {
            emit_log("No contact info found.", "warn");
        }

        emit_progress(idx + 1, total_missing, emails_found, phones_found);

        // Anti-bot delay
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    emit_log(
        &format!(
            "Email Finder completed. Found {} emails and {} phones.",
            emails_found, phones_found
        ),
        "success",
    );
    let _ = app.emit("email_finder_completed", ());
    Ok(())
}
