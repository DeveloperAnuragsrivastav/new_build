use crate::config::AppConfig;
use chromiumoxide::browser::{Browser, BrowserConfig};
use chromiumoxide::cdp::browser_protocol::page::{
    EventScreencastFrame, ScreencastFrameAckParams, StartScreencastFormat, StartScreencastParams,
};
use chromiumoxide::Page;
use futures::StreamExt;
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{mpsc, Mutex};

/// Prod-level Error type for the scraper engine
#[derive(Debug, Serialize, Deserialize)]
pub struct ScraperError {
    pub message: String,
}

impl std::fmt::Display for ScraperError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for ScraperError {}

impl From<Box<dyn std::error::Error + Send + Sync>> for ScraperError {
    fn from(err: Box<dyn std::error::Error + Send + Sync>) -> Self {
        ScraperError {
            message: err.to_string(),
        }
    }
}

impl From<String> for ScraperError {
    fn from(s: String) -> Self {
        ScraperError { message: s }
    }
}

impl From<&str> for ScraperError {
    fn from(s: &str) -> Self {
        ScraperError {
            message: s.to_string(),
        }
    }
}

/// Commands that the UI can send to the running scraper task
#[derive(Clone, Debug)]
pub enum ScraperCommand {
    Pause,
    Resume,
    Stop,
}

/// Strongly typed events emitted to the frontend
#[derive(Clone, Serialize)]
pub struct ScraperLogEvent {
    pub message: String,
    pub level: String,
}

#[derive(Clone, Serialize)]
pub struct ScraperProgressEvent {
    pub current_query: usize,
    pub total_queries: usize,
    pub leads_found: usize,
}

#[derive(Clone, Serialize)]
pub struct ScraperFrameEvent {
    pub data: String, // Base64 JPEG
    pub session_id: i64,
    pub device_width: f64,
    pub device_height: f64,
}

/// Global struct holding the command sender and active Page for click handling
pub struct ScraperState {
    pub tx: Mutex<Option<mpsc::Sender<ScraperCommand>>>,
    pub page: Mutex<Option<Page>>,
}

fn email_pattern() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}").unwrap())
}

fn phone_pattern() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(\+?\d{1,3}[\s-]?)?(\(?\d{2,5}\)?[\s-]?)\d{3,4}[\s-]?\d{3,4}").unwrap()
    })
}

fn guess_industry(query: &str, text: &str) -> String {
    // 1. Dynamically extract industry from the search query
    let mut cleaned_terms = Vec::new();

    for token in query.split_whitespace() {
        // Skip search operators and emails
        if token.contains(':') || token.starts_with('-') || token.contains('@') {
            continue;
        }

        let clean_token = token.replace("\"", "").replace("'", "");
        let lower = clean_token.to_lowercase();

        // Stop at common location prepositions
        if lower == "in" || lower == "near" || lower == "at" || lower == "for" || lower == "around"
        {
            break;
        }

        if !clean_token.is_empty() {
            let mut c = clean_token.chars();
            if let Some(first) = c.next() {
                let title_cased =
                    first.to_uppercase().collect::<String>() + &c.as_str().to_lowercase();

                // Preserve common acronyms
                if title_cased.to_lowercase() == "seo" {
                    cleaned_terms.push("SEO".to_string());
                } else if title_cased.to_lowercase() == "it" {
                    cleaned_terms.push("IT".to_string());
                } else {
                    cleaned_terms.push(title_cased);
                }
            }
        }
    }

    let dynamic_industry = cleaned_terms.join(" ");
    if !dynamic_industry.is_empty() {
        return dynamic_industry;
    }

    // 2. Fallback to analyzing the Google snippet text
    let text_lower = text.to_lowercase();
    let keywords = [
        ("seo", "Digital Marketing / SEO"),
        ("marketing", "Digital Marketing / SEO"),
        ("web design", "Web Design / Development"),
        ("it services", "IT Services"),
        ("software", "IT / Software"),
        ("real estate", "Real Estate"),
        ("construction", "Construction"),
        ("dental", "Healthcare / Dental"),
        ("accounting", "Accounting / Finance"),
    ];

    for (kw, ind) in keywords {
        if text_lower.contains(kw) {
            return ind.to_string();
        }
    }
    "General Business".to_string()
}

fn clean_url(raw_url: &str) -> String {
    let mut url = raw_url.trim().to_string();
    if url.contains("google.com/url?") {
        if let Some(pos) = url.find("q=") {
            let rest = &url[pos + 2..];
            if let Some(end) = rest.find('&') {
                url = rest[..end].to_string();
            } else {
                url = rest.to_string();
            }
        }
    }
    if let Ok(decoded) = urlencoding::decode(&url) {
        url = decoded.to_string();
    }
    url
}

pub fn guess_country(phone: &str, url: &str, email: &str, query: &str) -> String {
    // 1. Check Phone Prefix
    let p = phone
        .replace(" ", "")
        .replace("-", "")
        .replace("(", "")
        .replace(")", "");
    if p.starts_with("+44") || p.starts_with("44") && p.len() == 12 {
        return "United Kingdom".to_string();
    }
    if p.starts_with("+1") {
        return "United States/Canada".to_string();
    }
    if p.starts_with("+61") {
        return "Australia".to_string();
    }
    if p.starts_with("+91") {
        return "India".to_string();
    }
    if p.starts_with("+64") {
        return "New Zealand".to_string();
    }
    if p.starts_with("+27") {
        return "South Africa".to_string();
    }
    if p.starts_with("+353") {
        return "Ireland".to_string();
    }
    if p.starts_with("+49") {
        return "Germany".to_string();
    }
    if p.starts_with("+33") {
        return "France".to_string();
    }

    // 2. Check URL / Email TLD
    let tlds = [
        (".uk", "United Kingdom"),
        (".au", "Australia"),
        (".in", "India"),
        (".nz", "New Zealand"),
        (".ca", "Canada"),
        (".za", "South Africa"),
        (".ie", "Ireland"),
        (".de", "Germany"),
        (".fr", "France"),
    ];

    for (tld, country) in &tlds {
        if url.ends_with(tld) || url.contains(&format!("{}/", tld)) || email.ends_with(tld) {
            return country.to_string();
        }
    }

    // 3. Check Source Query
    let q = query.to_lowercase();
    let locations = [
        ("uk", "United Kingdom"),
        ("united kingdom", "United Kingdom"),
        ("london", "United Kingdom"),
        ("manchester", "United Kingdom"),
        ("birmingham", "United Kingdom"),
        ("us", "United States"),
        ("united states", "United States"),
        ("usa", "United States"),
        ("new york", "United States"),
        ("los angeles", "United States"),
        ("chicago", "United States"),
        ("houston", "United States"),
        ("miami", "United States"),
        ("australia", "Australia"),
        ("sydney", "Australia"),
        ("melbourne", "Australia"),
        ("brisbane", "Australia"),
        ("india", "India"),
        ("delhi", "India"),
        ("mumbai", "India"),
        ("bangalore", "India"),
        ("canada", "Canada"),
        ("toronto", "Canada"),
        ("vancouver", "Canada"),
        ("new zealand", "New Zealand"),
        ("auckland", "New Zealand"),
        ("south africa", "South Africa"),
        ("cape town", "South Africa"),
        ("johannesburg", "South Africa"),
    ];

    for (loc, country) in &locations {
        // basic word boundary check
        if q.contains(&format!(" {} ", loc))
            || q.starts_with(&format!("{} ", loc))
            || q.ends_with(&format!(" {}", loc))
            || q == *loc
        {
            return country.to_string();
        }
    }

    "".to_string()
}

pub async fn run_scraper(
    app: AppHandle,
    queries: Vec<String>,
    headless: bool,
    _proxy: Option<String>,
    mut rx: mpsc::Receiver<ScraperCommand>,
    excluded_domains: Vec<String>,
) -> Result<(), ScraperError> {
    let emit_log = |msg: &str, level: &str| {
        let _ = app.emit(
            "scraper_log",
            ScraperLogEvent {
                message: msg.to_string(),
                level: level.to_string(),
            },
        );
    };

    let emit_progress = |current: usize, total: usize, leads: usize| {
        let _ = app.emit(
            "scraper_progress",
            ScraperProgressEvent {
                current_query: current,
                total_queries: total,
                leads_found: leads,
            },
        );
    };

    emit_log("Initializing Lead Finder Chrome Engine...", "info");

    let app_config = AppConfig::load();
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis();

    let profile_dir = dirs::data_dir()
        .unwrap_or_else(|| std::env::temp_dir())
        .join("lead_scraper_persistent_profile");
    std::fs::create_dir_all(&profile_dir).unwrap();

    let mut builder = BrowserConfig::builder()
        .arg("--no-sandbox")
        .arg("--disable-setuid-sandbox")
        .arg("--disable-dev-shm-usage")
        .arg("--disable-gpu")
        .arg("--window-size=1280,800")
        .user_data_dir(profile_dir)
        .args({
            let mut a = vec![
                "--disable-background-networking".to_string(),
                "--disable-background-timer-throttling".to_string(),
                "--disable-backgrounding-occluded-windows".to_string(),
                "--disable-breakpad".to_string(),
                "--disable-client-side-phishing-detection".to_string(),
                "--disable-component-extensions-with-background-pages".to_string(),
                "--disable-default-apps".to_string(),
                "--disable-extensions".to_string(),
                "--disable-features=Translate,BackForwardCache,AcceptCHFrame,AvoidUnnecessaryBeforeUnloadCheckSync".to_string(),
                "--disable-hang-monitor".to_string(),
                "--disable-ipc-flooding-protection".to_string(),
                "--disable-popup-blocking".to_string(),
                "--disable-prompt-on-repost".to_string(),
                "--disable-renderer-backgrounding".to_string(),
                "--disable-sync".to_string(),
                "--force-color-profile=srgb".to_string(),
                "--metrics-recording-only".to_string(),
                "--no-first-run".to_string(),
                "--password-store=basic".to_string(),
                "--use-mock-keychain".to_string(),
                "--disable-blink-features=AutomationControlled".to_string(),
                "--hide-scrollbars".to_string(),
                "--mute-audio".to_string(),
                "--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36".to_string()
            ];

            if headless {
                a.push("--window-position=-10000,-10000".to_string());
            }

            let proxy_content = std::fs::read_to_string("proxies.txt")
                .or_else(|_| std::fs::read_to_string("/Users/admin/Desktop/extension/dummy test/proxies.txt"))
                .or_else(|_| {
                    if let Some(h) = dirs::home_dir() {
                        std::fs::read_to_string(h.join(".lead_scraper").join("proxies.txt"))
                    } else {
                        Err(std::io::Error::new(std::io::ErrorKind::NotFound, "No home dir"))
                    }
                });

            if let Ok(proxies_str) = proxy_content {
                let proxies: Vec<&str> = proxies_str.lines().filter(|l| !l.trim().is_empty() && !l.starts_with("#")).collect();
                if !proxies.is_empty() {
                    let now = timestamp as usize;
                    let proxy_line = proxies[now % proxies.len()];
                    let parts: Vec<&str> = proxy_line.split(':').collect();
                    if parts.len() == 4 {
                        let (ip, port, user, pwd) = (parts[0], parts[1], parts[2], parts[3]);
                        let ext_dir = std::env::temp_dir().join(format!("proxy_ext_{}", timestamp));
                        std::fs::create_dir_all(&ext_dir).unwrap();
                        let manifest = r#"{"version": "1.0.0", "manifest_version": 2, "name": "Proxy Auth", "permissions": ["proxy", "tabs", "unlimitedStorage", "storage", "<all_urls>", "webRequest", "webRequestBlocking"], "background": { "scripts": ["bg.js"] }, "minimum_chrome_version": "22.0.0"}"#;
                        std::fs::write(ext_dir.join("manifest.json"), manifest).unwrap();
                        let bg = format!(r#"var config = {{ mode: "fixed_servers", rules: {{ singleProxy: {{ scheme: "http", host: "{}", port: {} }}, bypassList: ["localhost"] }} }}; chrome.proxy.settings.set({{value: config, scope: "regular"}}, function() {{}}); chrome.webRequest.onAuthRequired.addListener(function(details) {{ return {{ authCredentials: {{ username: "{}", password: "{}" }} }}; }}, {{urls: ["<all_urls>"]}}, ["blocking"]);"#, ip, port, user, pwd);
                        std::fs::write(ext_dir.join("bg.js"), bg).unwrap();
                        
                        a.push(format!("--load-extension={}", ext_dir.to_string_lossy()));
                        emit_log(&format!("Rotated Proxy: {}:{}", ip, port), "info");
                    }
                }
            }

            a
        });

    if let Some(path) = &app_config.browser_path {
        builder = builder.chrome_executable(path);
    }

    let builder = builder.with_head();

    let config = builder.build().map_err(|e| ScraperError::from(e))?;

    let (browser, mut handler) = match Browser::launch(config).await {
        Ok(b) => b,
        Err(e) => {
            return Err(ScraperError::from(format!(
                "Failed to launch browser: {}",
                e
            )))
        }
    };

    let handler_task = tokio::task::spawn(async move {
        while let Some(h) = handler.next().await {
            if h.is_err() {
                break;
            }
        }
    });

    emit_log("Browser launched successfully.", "success");

    let page = browser
        .new_page("about:blank")
        .await
        .map_err(|e| ScraperError::from(format!("Failed to open page: {}", e)))?;

    // Inject bot evasion scripts before navigating to prevent infinite CAPTCHAs
    let evasion_script = r#"
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        window.navigator.chrome = { runtime: {} };
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
        Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    "#;
    let _ = page.evaluate_on_new_document(evasion_script).await;

    // Now safely navigate to Google
    let _ = page
        .goto("https://www.google.com")
        .await
        .map_err(|e| ScraperError::from(format!("Failed to navigate to Google: {}", e)))?;

    // Store page globally for click passing
    {
        let state = app.state::<ScraperState>();
        let mut p_lock = state.page.lock().await;
        *p_lock = Some(page.clone());
    }

    // Set up Screencast
    let mut frame_events = page
        .event_listener::<EventScreencastFrame>()
        .await
        .map_err(|e| ScraperError::from(e.to_string()))?;

    // Tell Chrome to start screencasting
    let start_screencast = StartScreencastParams::builder()
        .format(StartScreencastFormat::Jpeg)
        .quality(70)
        .max_width(1024)
        .max_height(768)
        .build();
    page.execute(start_screencast)
        .await
        .map_err(|e| ScraperError::from(e.to_string()))?;

    let app_clone = app.clone();
    let page_clone = page.clone();

    // Spawn task to forward frames to Tauri
    let frame_task = tokio::spawn(async move {
        while let Some(event) = frame_events.next().await {
            let _ = app_clone.emit(
                "scraper_frame",
                ScraperFrameEvent {
                    data: event.data.clone().into(),
                    session_id: event.session_id,
                    device_width: event.metadata.device_width,
                    device_height: event.metadata.device_height,
                },
            );
            let ack = ScreencastFrameAckParams::builder()
                .session_id(event.session_id)
                .build()
                .unwrap();
            let _ = page_clone.execute(ack).await;
        }
    });

    let mut total_leads_found = 0;

    for (idx, query) in queries.iter().enumerate() {
        emit_progress(idx + 1, queries.len(), total_leads_found);
        emit_log(
            &format!("Processing query {}/{} : {}", idx + 1, queries.len(), query),
            "info",
        );

        let mut start = 0;
        let mut page_num = 1;

        loop {
            // Check for pause/stop signals
            match rx.try_recv() {
                Ok(ScraperCommand::Stop) => {
                    emit_log("Scraper stopped by user.", "warn");
                    handler_task.abort();
                    frame_task.abort();
                    return Ok(());
                }
                Ok(ScraperCommand::Pause) => {
                    emit_log("Scraper paused. Waiting for resume...", "warn");
                    while let Some(cmd) = rx.recv().await {
                        match cmd {
                            ScraperCommand::Resume => {
                                emit_log("Scraper resumed.", "success");
                                break;
                            }
                            ScraperCommand::Stop => {
                                emit_log("Scraper stopped.", "warn");
                                handler_task.abort();
                                frame_task.abort();
                                return Ok(());
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }

            let search_url = format!(
                "https://www.google.com/search?q={}&start={}",
                urlencoding::encode(query),
                start
            );
            emit_log(&format!("Navigating to page {}...", page_num), "info");

            if let Err(e) = page.goto(&search_url).await {
                emit_log(&format!("Navigation error: {}. Retrying...", e), "error");
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            }

            if let Err(e) = page.wait_for_navigation().await {
                emit_log(
                    &format!(
                        "Wait for navigation timed out (safe to ignore if page loaded): {}",
                        e
                    ),
                    "warn",
                );
            }

            // HUMAN BEHAVIOR EVASION: Randomly scroll down the page slowly to mimic reading
            let scroll_script = r#"
                (async () => {
                    let totalHeight = 0;
                    let distance = 100 + Math.random() * 50;
                    let timer = setInterval(() => {
                        window.scrollBy(0, distance);
                        totalHeight += distance;
                        if(totalHeight >= document.body.scrollHeight / 2 || totalHeight > 3000){
                            clearInterval(timer);
                        }
                    }, 200 + Math.random() * 100);
                })();
            "#;
            let _ = page.evaluate(scroll_script).await;

            // Wait while scrolling happens
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis() as u64;
            let read_delay = 2000 + (now % 3000); // 2-5 seconds
            tokio::time::sleep(Duration::from_millis(read_delay)).await;

            // Continuous CAPTCHA check loop (handles multiple consecutive CAPTCHAs)
            loop {
                if page.find_element("form#captcha-form").await.is_ok() {
                    emit_log(
                        "CAPTCHA detected! Please solve it in the canvas view.",
                        "error",
                    );
                    let _ = app.emit("captcha_detected", ());

                    loop {
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_secs(3)) => {
                                if page.find_element("form#captcha-form").await.is_err() {
                                    emit_log("CAPTCHA submitted. Waiting for next page to load...", "success");
                                    // Wait for the actual search results page (or a second CAPTCHA) to load
                                    tokio::time::sleep(Duration::from_secs(5)).await;
                                    break;
                                }
                            }
                            cmd_opt = rx.recv() => {
                                if let Some(ScraperCommand::Stop) = cmd_opt {
                                    emit_log("Scraper stopped.", "warn");
                                    handler_task.abort();
                                    frame_task.abort();
                                    return Ok(());
                                }
                            }
                        }
                    }
                } else {
                    // No CAPTCHA detected, safe to proceed with extraction!
                    break;
                }
            }

            // Extract content reliably mimicking Python's div#search h3 logic
            let extract_script = r#"
                (function() {
                    let results = [];
                    let h3s = document.querySelectorAll('div#search h3');
                    for (let i = 0; i < h3s.length; i++) {
                        try {
                            let h3 = h3s[i];
                            let title = h3.innerText || h3.textContent;
                            if (!title) continue;
                            
                            let a = h3.closest('a');
                            if (!a) continue;
                            let url = a.href;
                            
                            let container = a.closest('div.g') || a.closest('div.MjjYud') || a.closest('div[data-sokoban-container]');
                            let snippet = container ? (container.innerText || container.textContent) : "";
                            
                            results.push({title: title, url: url, snippet: snippet});
                        } catch (e) {}
                    }
                    return results;
                })();
            "#;

            let content_res = page.evaluate(extract_script).await;

            if let Ok(res) = content_res {
                if let Some(results) = res.value().and_then(|v| v.as_array()) {
                    let mut page_leads = Vec::new();

                    for item in results {
                        let title = item
                            .get("title")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();
                        let raw_url = item
                            .get("url")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();
                        let snippet = item
                            .get("snippet")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();

                        if !raw_url.starts_with("http") || title.is_empty() {
                            continue;
                        }

                        let website = clean_url(raw_url);

                        // Skip excluded domains
                        let website_lower = website.to_lowercase();
                        if excluded_domains.iter().any(|d| website_lower.contains(d)) {
                            continue;
                        }

                        let email = email_pattern().find(snippet).map_or("", |m| m.as_str());
                        let contact = phone_pattern().find(snippet).map_or("", |m| m.as_str());
                        let industry =
                            guess_industry(query, &format!("{} {} {}", title, title, snippet));
                        let country = guess_country(contact, &website, email, query);

                        page_leads.push(serde_json::json!({
                            "name": "",
                            "email": email,
                            "contact": contact,
                            "linkedin": "",
                            "website": website,
                            "company_name": title,
                            "industry": industry,
                            "country": country,
                            "source_query": query,
                        }));
                    }

                    if !page_leads.is_empty() {
                        total_leads_found += page_leads.len();
                        emit_log(
                            &format!(
                                "Extracted {} leads from page {}.",
                                page_leads.len(),
                                page_num
                            ),
                            "success",
                        );

                        let _ = app.emit(
                            "scraper_progress",
                            ScraperProgressEvent {
                                current_query: idx + 1,
                                total_queries: queries.len(),
                                leads_found: total_leads_found,
                            },
                        );

                        let config = AppConfig::load();
                        if let Some(uid) = config.user_id {
                            let api_url = config
                                .api_base_url
                                .unwrap_or_else(|| "http://localhost:3001".to_string());
                            let client = Client::new();
                            let payload = serde_json::json!({
                                "user_id": uid,
                                "leads": page_leads
                            });

                            match client
                                .post(format!("{}/leads/upload", api_url))
                                .json(&payload)
                                .send()
                                .await
                            {
                                Ok(resp) if resp.status().is_success() => {
                                    emit_log("Successfully uploaded leads to Central API.", "info");
                                }
                                Ok(resp) => {
                                    emit_log(
                                        &format!(
                                            "Failed to upload leads. API responded with status {}",
                                            resp.status()
                                        ),
                                        "error",
                                    );
                                }
                                Err(e) => {
                                    emit_log(
                                        &format!("Network error uploading leads: {}", e),
                                        "error",
                                    );
                                }
                            }
                        }
                    } else {
                        emit_log(
                            "No leads extracted on this page. Reached end of results.",
                            "warn",
                        );
                        break;
                    }
                }
            }

            start += 10;
            page_num += 1;

            // HUMAN BEHAVIOR EVASION: Random delay between pages
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis() as u64;
            let page_delay = 3000 + (now % 3000); // 3-6 seconds delay between pages
            tokio::time::sleep(Duration::from_millis(page_delay)).await;

            if page_num > 50 {
                emit_log(
                    "Reached 50 pages depth limit (500 leads). Moving to next query.",
                    "warn",
                );
                break;
            }
        }

        // HUMAN BEHAVIOR EVASION: Large random delay between entirely new queries
        if idx < queries.len() - 1 {
            emit_log("Human emulation: Resting before next query...", "info");
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis() as u64;
            let query_delay = 8000 + (now % 7000); // 8-15 seconds delay between queries
            tokio::time::sleep(Duration::from_millis(query_delay)).await;
        }
    }

    emit_log("Scraping completed for all queries.", "success");
    let _ = app.emit("scraper_finished", ());

    // Cleanup
    frame_task.abort();
    handler_task.abort();
    {
        let state = app.state::<ScraperState>();
        let mut p_lock = state.page.lock().await;
        *p_lock = None;
    }

    Ok(())
}
