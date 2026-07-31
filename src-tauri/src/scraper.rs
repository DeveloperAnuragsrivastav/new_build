use crate::config::AppConfig;
use chromiumoxide::browser::{Browser, BrowserConfig};
use chromiumoxide::cdp::browser_protocol::page::{
    EventScreencastFrame, ScreencastFrameAckParams, StartScreencastFormat, StartScreencastParams,
};
use chromiumoxide::Page;
use futures::StreamExt;
use rand::seq::SliceRandom;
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

    let app_config = AppConfig::load();
    
    let mut current_query_idx = 0;
    let mut proxy_offset = 0;
    let mut total_leads_found = 0;
    let mut total_pages_scraped: u64 = 0;
    
    // Persistent pagination state across browser restarts
    let mut start = 0;
    let mut page_num = 1;

    let mut all_proxies_str = String::new();
    let base_paths = [
        "/Users/admin/Desktop/extension/dummy test",
        ".",
    ];
    let file_names = ["proxies.txt", "proxi1.txt", "proxi2.txt", "proxi3.txt", "proxi4.txt"];
    
    for path in base_paths.iter() {
        for file_name in file_names.iter() {
            let full_path = std::path::Path::new(path).join(file_name);
            if let Ok(content) = std::fs::read_to_string(full_path) {
                all_proxies_str.push_str(&content);
                all_proxies_str.push_str("\n");
            }
        }
    }
    
    if all_proxies_str.trim().is_empty() {
        if let Some(h) = dirs::home_dir() {
            if let Ok(content) = std::fs::read_to_string(h.join(".lead_scraper").join("proxies.txt")) {
                all_proxies_str.push_str(&content);
            }
        }
    }

    let mut proxy_list: Vec<String> = all_proxies_str
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty() && !l.starts_with("#"))
        .collect();

    // Shuffle the proxies so every job starts with a random proxy order
    proxy_list.shuffle(&mut rand::rng());

    'browser_loop: while current_query_idx < queries.len() {
        emit_log("Initializing Lead Finder Chrome Engine...", "info");

        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis();

        let profile_dir = dirs::data_dir()
            .unwrap_or_else(|| std::env::temp_dir())
            .join("lead_scraper_persistent_profile");
        std::fs::create_dir_all(&profile_dir).unwrap();
        // Remove dangling lock file to prevent "Profile error occurred" popup on fast proxy rotations
        let _ = std::fs::remove_file(profile_dir.join("SingletonLock"));
        
        let proxy_list_clone = proxy_list.clone();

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
                "--disable-features=Translate,BackForwardCache,AcceptCHFrame,AvoidUnnecessaryBeforeUnloadCheckSync,IsolateOrigins,site-per-process,CalculateNativeWinOcclusion,CalculateNativeMacOcclusion,CalculateWindowOcclusion".to_string(),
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
                "--disable-web-security".to_string(), // Allow cross-origin iframe access for CAPTCHA extraction
                "--disable-site-isolation-trials".to_string(),
                "--disable-infobars".to_string(),
                "--hide-crash-restore-window".to_string(),
            ];

            let uas = [
                "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                "--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
                "--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
                "--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            ];
            a.push(uas[(timestamp as usize) % uas.len()].to_string());

            if headless {
                a.push("--window-position=-10000,-10000".to_string());
            }

            if !proxy_list_clone.is_empty() {
                let proxy_line = &proxy_list_clone[proxy_offset % proxy_list_clone.len()];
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

            a
        });

    if let Some(path) = &app_config.browser_path {
        builder = builder.chrome_executable(path);
    }

    let builder = builder.with_head().disable_default_args();

    let config = builder.build().map_err(|e| ScraperError::from(e))?;

    let (mut browser, mut handler) = match Browser::launch(config).await {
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

    // Dynamically randomize WebGL based on timestamp so each proxy gets a different hardware profile
    let hw_concurrency = [4, 8, 12, 16][(timestamp as usize) % 4];
    let device_mem = [4, 8, 16, 32][(timestamp as usize) % 4];
    
    // Rotate GPU vendors to avoid WebGL static fingerprinting
    let webgl_vendors = [
        ("Google Inc. (NVIDIA)", "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)"),
        ("Google Inc. (Intel)", "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)"),
        ("Google Inc. (AMD)", "ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)"),
        ("Google Inc. (Apple)", "ANGLE (Apple, Apple M1 Pro, OpenGL 4.1)"),
    ];
    let gpu = webgl_vendors[(timestamp as usize) % webgl_vendors.len()];

    let evasion_script = format!(r#"
        // 1. Webdriver & Chrome runtime spoofing
        Object.defineProperty(navigator, 'webdriver', {{ get: () => undefined }});
        window.chrome = {{ runtime: {{}}, loadTimes: function(){{}}, csi: function(){{}}, app: {{}} }};
        
        // 2. Languages & Plugins
        Object.defineProperty(navigator, 'languages', {{ get: () => ['en-US', 'en'] }});
        
        // 3. True Canvas Spoofing (Add microscopic invisible random noise to image data)
        const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function() {{
            const context = this.getContext('2d');
            if (context) {{
                const width = this.width;
                const height = this.height;
                const shift = {{
                    r: Math.floor(Math.random() * 10) - 5,
                    g: Math.floor(Math.random() * 10) - 5,
                    b: Math.floor(Math.random() * 10) - 5
                }};
                context.fillStyle = `rgba(${{shift.r}},${{shift.g}},${{shift.b}},0.001)`;
                context.fillRect(0, 0, width, height);
            }}
            return originalToDataURL.apply(this, arguments);
        }};

        // 4. Dynamic WebGL Spoofing
        const getParameter = WebGLRenderingContext.prototype.getParameter;
        WebGLRenderingContext.prototype.getParameter = function(parameter) {{
            if (parameter === 37445) return '{0}';
            if (parameter === 37446) return '{1}';
            return getParameter.apply(this, arguments);
        }};
        
        // 5. AudioContext Spoofing
        if (window.OfflineAudioContext) {{
            const originalGetChannelData = AudioBuffer.prototype.getChannelData;
            AudioBuffer.prototype.getChannelData = function(channel) {{
                const results = originalGetChannelData.apply(this, arguments);
                for (let i = 0; i < results.length; i += 100) {{
                    results[i] = results[i] + (Math.random() * 0.0000001);
                }}
                return results;
            }};
        }}

        // 6. ChromeDriver fingerprint deletion
        try {{
            delete window.cdc_adoQpoasnfa76pfcZLmcfl_Array;
            delete window.cdc_adoQpoasnfa76pfcZLmcfl_Promise;
            delete window.cdc_adoQpoasnfa76pfcZLmcfl_Symbol;
        }} catch(e) {{}}

        // 7. Permissions API override
        if (navigator.permissions && navigator.permissions.query) {{
            const originalQuery = navigator.permissions.query;
            navigator.permissions.query = (parameters) => (
                parameters.name === 'notifications'
                    ? Promise.resolve({{ state: Notification.permission }})
                    : originalQuery(parameters)
            );
        }}

        // 8. Battery API spoofing
        Object.defineProperty(navigator, 'getBattery', {{
            get: () => () => Promise.resolve({{
                charging: true, chargingTime: 0,
                dischargingTime: Infinity, level: 1,
            }}),
        }});

        // 9. Hardware concurrency & device memory (Randomized)
        Object.defineProperty(navigator, 'hardwareConcurrency', {{ get: () => {2} }});
        Object.defineProperty(navigator, 'deviceMemory', {{ get: () => {3} }});

        // 10. Vendor override
        Object.defineProperty(navigator, 'vendor', {{ get: () => 'Google Inc.' }});
    "#, gpu.0, gpu.1, hw_concurrency, device_mem);
    let _ = page.evaluate_on_new_document(evasion_script.as_str()).await;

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

    while current_query_idx < queries.len() {
        let idx = current_query_idx;
        let query = &queries[idx];
        emit_progress(idx + 1, queries.len(), total_leads_found);
        emit_log(
            &format!("Processing query {}/{} : {}", idx + 1, queries.len(), query),
            "info",
        );

        loop {
            // Check for pause/stop signals
            match rx.try_recv() {
                Ok(ScraperCommand::Stop) => {
                    emit_log("Scraper stopped by user.", "warn");
                    let _ = browser.close().await;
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
                                let _ = browser.close().await;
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

            let mut goto_success = false;
            for _ in 0..3 {
                if let Err(e) = page.goto(&search_url).await {
                    emit_log(&format!("Navigation error: {}. Retrying...", e), "error");
                    tokio::time::sleep(Duration::from_secs(2)).await;
                } else {
                    goto_success = true;
                    break;
                }
            }

            if !goto_success {
                emit_log("Failed to navigate 3 times. Rotating proxy and restarting browser...", "error");
                let _ = browser.close().await;
                tokio::time::sleep(tokio::time::Duration::from_millis(1500)).await;
                frame_task.abort();
                handler_task.abort();
                {
                    let state = app.state::<ScraperState>();
                    let mut p_lock = state.page.lock().await;
                    *p_lock = None;
                }
                proxy_offset += 1;
                continue 'browser_loop;
            }

            if let Err(e) = page.wait_for_navigation().await {
                emit_log(
                    &format!("Wait for navigation timed out (safe to ignore if page loaded): {}", e),
                    "warn",
                );
            }

            let is_hard_block = page.evaluate("document.body.innerText.includes('Our systems have detected unusual traffic') && document.querySelector('form#captcha-form') === null").await
                .ok()
                .and_then(|r| r.value().and_then(|v| v.as_bool()))
                .unwrap_or(false);

            if is_hard_block {
                emit_log("Google Hard Block (IP ban) detected. Rotating proxy and restarting browser...", "error");
                let _ = browser.close().await;
                tokio::time::sleep(tokio::time::Duration::from_millis(1500)).await;
                frame_task.abort();
                handler_task.abort();
                {
                    let state = app.state::<ScraperState>();
                    let mut p_lock = state.page.lock().await;
                    *p_lock = None;
                }
                proxy_offset += 1;
                continue 'browser_loop;
            }

            use chromiumoxide::cdp::browser_protocol::input::{
    DispatchMouseEventParams, DispatchMouseEventType, MouseButton, SetIgnoreInputEventsParams,
};
            
            // Lock inputs so the user cannot click while scraping
            let ignore_input = SetIgnoreInputEventsParams::builder().ignore(true).build().unwrap();
            let _ = page.execute(ignore_input).await;

            // HUMAN BEHAVIOR EVASION: Randomly scroll down the page and move mouse to mimic reading
            let scroll_script = r#"
                (async () => {
                    // Simulate curved mouse movements
                    const drawMousePath = () => {
                        let x = Math.random() * window.innerWidth;
                        let y = Math.random() * window.innerHeight;
                        const steps = 10 + Math.floor(Math.random() * 10);
                        
                        for(let i = 0; i < steps; i++) {
                            setTimeout(() => {
                                // Add slight curve/noise to movement
                                x += (Math.random() - 0.5) * 50;
                                y += (Math.random() - 0.5) * 50;
                                
                                // Dispatch mouse event
                                const event = new MouseEvent('mousemove', {
                                    view: window,
                                    bubbles: true,
                                    cancelable: true,
                                    clientX: x,
                                    clientY: y
                                });
                                document.dispatchEvent(event);
                            }, i * 50);
                        }
                    };
                
                    let totalHeight = 0;
                    let distance = 100 + Math.random() * 50;
                    let timer = setInterval(() => {
                        window.scrollBy(0, distance);
                        totalHeight += distance;
                        
                        if (Math.random() > 0.7) drawMousePath();
                        
                        if(totalHeight >= document.body.scrollHeight / 2 || totalHeight > 3000){
                            clearInterval(timer);
                        }
                    }, 200 + Math.random() * 100);
                })();
            "#;
            let _ = page.evaluate(scroll_script).await;

            // Smart human-like pacing: vary delays based on how many pages we've scraped
            total_pages_scraped += 1;
            let rand_seed = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis() as u64;
            let base_delay = 3000 + (rand_seed % 4000); // 3-7 seconds base "reading" delay
            tokio::time::sleep(Duration::from_millis(base_delay)).await;

            // Every 5 pages: take a longer "reading break" (15-30s)
            if total_pages_scraped % 5 == 0 && total_pages_scraped > 0 {
                let break_secs = 15 + (rand_seed % 16); // 15-30 seconds
                emit_log(&format!("Reading break ({:.0}s) to mimic human pacing...", break_secs), "info");
                tokio::time::sleep(Duration::from_secs(break_secs)).await;
            }
            // Every 15 pages: take a "coffee break" (60-120s)
            if total_pages_scraped % 15 == 0 && total_pages_scraped > 0 {
                let break_secs = 60 + (rand_seed % 61); // 60-120 seconds
                emit_log(&format!("Coffee break ({:.0}s) to avoid detection...", break_secs), "info");
                tokio::time::sleep(Duration::from_secs(break_secs)).await;
            }
            // Every 50 pages: take a "session break" (5-10 min)
            if total_pages_scraped % 50 == 0 && total_pages_scraped > 0 {
                let break_secs = 300 + (rand_seed % 301); // 5-10 minutes
                emit_log(&format!("Session break ({:.0}s) to reset Google's rate counter...", break_secs / 60), "info");
                tokio::time::sleep(Duration::from_secs(break_secs)).await;
            }

            // Continuous CAPTCHA check loop (handles multiple consecutive CAPTCHAs)
            loop {
                // Check for Google's /sorry CAPTCHA page OR embedded captcha-form
                let is_sorry_page = if let Ok(url_val) = page.evaluate("window.location.href").await {
                    url_val.value()
                        .and_then(|v| v.as_str().map(|s| s.contains("/sorry")))
                        .unwrap_or(false)
                } else {
                    false
                };

                let has_captcha_form = page.find_element("form#captcha-form").await.is_ok();

                if is_sorry_page || has_captcha_form {
                    emit_log(
                        "CAPTCHA detected! Attempting auto-dismiss...",
                        "warn",
                    );


                    tokio::time::sleep(Duration::from_millis(500)).await;

                    // ── SETUP BROWSER CONSOLE LOGGING ──
                    if let Ok(mut console_events) = page.event_listener::<chromiumoxide::cdp::js_protocol::runtime::EventConsoleApiCalled>().await {
                        tokio::spawn(async move {
                            use futures::StreamExt;
                            while let Some(ev) = console_events.next().await {
                                if matches!(ev.r#type, chromiumoxide::cdp::js_protocol::runtime::ConsoleApiCalledType::Error) {
                                    println!("[BROWSER CONSOLE ERROR] {:?}", ev.args);
                                }
                            }
                        });
                    }

                    // ── PHASE 2: NATIVE CDP IFRAME CLICK (DOM.getContentQuads) ──
                    emit_log("Searching for reCAPTCHA checkbox using CDP Node resolution...", "info");
                    
                    let mut click_result = "no_recaptcha_found".to_string();
                    
                    if let Ok(iframe_el) = page.find_element("iframe[name^=\"a-\"], iframe[src*=\"recaptcha/api2/anchor\"]").await {
                        emit_log("Found checkbox iframe. Resolving content document...", "info");
                        
                        if let Ok(desc) = iframe_el.description().await {
                            if let Some(content_doc) = desc.content_document {
                                // Find the checkbox natively inside the iframe's DOM
                                let query = chromiumoxide::cdp::browser_protocol::dom::QuerySelectorParams::builder()
                                    .node_id(content_doc.node_id)
                                    .selector("#recaptcha-anchor")
                                    .build()
                                    .unwrap();
                                
                                if let Ok(res) = page.execute(query).await {
                                    let checkbox_node_id = res.result.node_id;
                                    
                                    // Get its absolute position on the main screen!
                                    let quads = chromiumoxide::cdp::browser_protocol::dom::GetContentQuadsParams::builder()
                                        .node_id(checkbox_node_id)
                                        .build();
                                        
                                    if let Ok(quads_res) = page.execute(quads).await {
                                        if !quads_res.result.quads.is_empty() {
                                            let q = quads_res.result.quads[0].inner();
                                            if q.len() == 8 {
                                                let x = (q[0] + q[2] + q[4] + q[6]) / 4.0;
                                                let y = (q[1] + q[3] + q[5] + q[7]) / 4.0;
                                                
                                                emit_log(&format!("Native Checkbox coordinate resolved: ({}, {}). Waiting for CAPTCHA scripts to initialize...", x, y), "info");
                                                tokio::time::sleep(Duration::from_millis(2500)).await;
                                                
                                                let pt = chromiumoxide::layout::Point::new(x, y);
                                                let _ = page.move_mouse(pt.clone()).await;
                                                tokio::time::sleep(Duration::from_millis(50)).await;
                                                let _ = page.click(pt).await;

                                                // Fallback: V8 Native Click
                                                let resolve = chromiumoxide::cdp::browser_protocol::dom::ResolveNodeParams::builder()
                                                    .node_id(checkbox_node_id)
                                                    .build();
                                                if let Ok(res) = page.execute(resolve).await {
                                                    if let Some(obj_id) = res.result.object.object_id {
                                                        let call = chromiumoxide::cdp::js_protocol::runtime::CallFunctionOnParams::builder()
                                                            .object_id(obj_id)
                                                            .function_declaration("function() { this.click(); }")
                                                            .build()
                                                            .unwrap();
                                                        let _ = page.execute(call).await;
                                                        emit_log("Executed V8 native .click() fallback on checkbox", "info");
                                                    }
                                                }
                                                
                                                click_result = "clicked_iframe".to_string();
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    emit_log(&format!("Auto-dismiss attempt result: {}", click_result), "info");
                    
                    tokio::time::sleep(Duration::from_secs(4)).await; // Wait to see if it solves immediately

                    // Check if CAPTCHA is solved or if it triggered the Audio/Image challenge
                    let challenge_script = r#"
                        (document.querySelector('iframe[name^="c-"]') !== null) || 
                        (document.body.innerHTML.includes('rc-imageselect-desc'))
                    "#;
                    let is_challenge = page.evaluate(challenge_script).await
                        .ok()
                        .and_then(|r| r.value().and_then(|v| v.as_bool()))
                        .unwrap_or(false);

                    if !is_challenge && click_result == "clicked_iframe" {
                        emit_log("CAPTCHA auto-dismissed successfully!", "success");
                        break;
                    }

                    // ── PHASE 3: AUDIO SOLVER ATTEMPT (NATIVE CDP) ──
                    emit_log("Auto-dismiss failed. Attempting Audio CAPTCHA solve...", "warn");
                    
                    if let Ok(challenge_iframe) = page.find_element("iframe[name^=\"c-\"], iframe[src*=\"recaptcha/api2/bframe\"]").await {
                        if let Ok(desc) = challenge_iframe.description().await {
                            if let Some(content_doc) = desc.content_document {
                                let query = chromiumoxide::cdp::browser_protocol::dom::QuerySelectorParams::builder()
                                    .node_id(content_doc.node_id)
                                    .selector("button#recaptcha-audio-button, div.rc-button-audio, button[title*=\"audio\" i]")
                                    .build()
                                    .unwrap();
                                    
                                if let Ok(res) = page.execute(query).await {
                                    let audio_btn_node_id = res.result.node_id;
                                    
                                    let quads = chromiumoxide::cdp::browser_protocol::dom::GetContentQuadsParams::builder()
                                        .node_id(audio_btn_node_id)
                                        .build();
                                        
                                    if let Ok(quads_res) = page.execute(quads).await {
                                        if !quads_res.result.quads.is_empty() {
                                            let q = quads_res.result.quads[0].inner();
                                            if q.len() == 8 {
                                                let x = (q[0] + q[2] + q[4] + q[6]) / 4.0;
                                                let y = (q[1] + q[3] + q[5] + q[7]) / 4.0;
                                                
                                                emit_log(&format!("Native Audio Button coordinate resolved: ({}, {}). Waiting before click...", x, y), "info");
                                                tokio::time::sleep(Duration::from_millis(2000)).await;
                                                
                                                let pt = chromiumoxide::layout::Point::new(x, y);
                                                let _ = page.move_mouse(pt.clone()).await;
                                                tokio::time::sleep(Duration::from_millis(50)).await;
                                                let _ = page.click(pt).await;

                                                // Fallback: V8 Native Click
                                                let resolve = chromiumoxide::cdp::browser_protocol::dom::ResolveNodeParams::builder()
                                                    .node_id(audio_btn_node_id)
                                                    .build();
                                                if let Ok(res) = page.execute(resolve).await {
                                                    if let Some(obj_id) = res.result.object.object_id {
                                                        let call = chromiumoxide::cdp::js_protocol::runtime::CallFunctionOnParams::builder()
                                                            .object_id(obj_id)
                                                            .function_declaration("function() { this.click(); }")
                                                            .build()
                                                            .unwrap();
                                                        let _ = page.execute(call).await;
                                                        emit_log("Executed V8 native .click() fallback on audio button", "info");
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(3)).await;

                    let mut audio_solved = false;
                    for attempt in 1..=3 {
                        emit_log(&format!("--- Audio Solve Attempt {}/3 ---", attempt), "info");

                        // Extract the audio source URL
                        let extract_audio_url_script = r#"
                            (async () => {
                                const challengeIframes = document.querySelectorAll('iframe[name^="c-"], iframe[src*="recaptcha/api2/bframe"]');
                                if (challengeIframes.length > 0) {
                                    try {
                                        const doc = challengeIframes[0].contentDocument || challengeIframes[0].contentWindow.document;
                                        const audioTag = doc.querySelector('audio');
                                        if (audioTag && audioTag.src) return audioTag.src;
                                        
                                        const dlLink = doc.querySelector('.rc-audiochallenge-tdownload-link');
                                        if (dlLink && dlLink.href) return dlLink.href;
                                    } catch (e) {
                                        console.error("Iframe access blocked:", e);
                                    }
                                }
                                
                                // Fallback: check top-level document just in case it's exposed
                                const topAudioTag = document.querySelector('audio');
                                if (topAudioTag && topAudioTag.src) return topAudioTag.src;
                                const topDlLink = document.querySelector('.rc-audiochallenge-tdownload-link');
                                if (topDlLink && topDlLink.href) return topDlLink.href;
                                
                                return 'not_found';
                            })()
                        "#;
                        
                        let audio_url_result = page.evaluate(extract_audio_url_script).await;

                        if let Ok(val) = audio_url_result {
                            if let Some(url) = val.value().and_then(|v| v.as_str()) {
                                if url.starts_with("http") && !url.contains("not_found") {
                                    emit_log("Audio URL found! Downloading and transcribing...", "info");
                                    
                                    match crate::audio_solver::solve_audio_challenge(url).await {
                                        Ok(transcription) => {
                                            emit_log(&format!("Transcription complete: {}", transcription), "success");
                                            
                                            // ── PHASE 5: INJECT AUDIO TEXT NATIVELY VIA CDP ──
                                            if let Ok(challenge_iframe) = page.find_element("iframe[name^=\"c-\"], iframe[src*=\"recaptcha/api2/bframe\"]").await {
                                                if let Ok(desc) = challenge_iframe.description().await {
                                                    if let Some(content_doc) = desc.content_document {
                                                        
                                                        // 1. Find the input box inside the iframe
                                                        let input_query = chromiumoxide::cdp::browser_protocol::dom::QuerySelectorParams::builder()
                                                            .node_id(content_doc.node_id)
                                                            .selector("#audio-response")
                                                            .build()
                                                            .unwrap();
                                                            
                                                        if let Ok(res) = page.execute(input_query).await {
                                                            let input_node_id = res.result.node_id;
                                                            
                                                            // 2. Focus the input box natively by clicking it
                                                            let quads = chromiumoxide::cdp::browser_protocol::dom::GetContentQuadsParams::builder()
                                                                .node_id(input_node_id)
                                                                .build();
                                                            if let Ok(quads_res) = page.execute(quads).await {
                                                                if !quads_res.result.quads.is_empty() {
                                                                    let q = quads_res.result.quads[0].inner();
                                                                    let x = (q[0] + q[2] + q[4] + q[6]) / 4.0;
                                                                    let y = (q[1] + q[3] + q[5] + q[7]) / 4.0;
                                                                    let pt = chromiumoxide::layout::Point::new(x, y);
                                                                    let _ = page.move_mouse(pt.clone()).await;
                                                                    tokio::time::sleep(Duration::from_millis(50)).await;
                                                                    let _ = page.click(pt).await;
                                                                    emit_log("Natively clicked #audio-response to focus it", "info");
                                                                }
                                                            }

                                                            let focus_cmd = chromiumoxide::cdp::browser_protocol::dom::FocusParams::builder()
                                                                .node_id(input_node_id)
                                                                .build();
                                                            let _ = page.execute(focus_cmd).await;
                                                            tokio::time::sleep(Duration::from_millis(200)).await;
                                                            
                                                            // 3. Type the text using native Keyboard events
                                                            for ch in transcription.chars() {
                                                                let ch_str = ch.to_string();
                                                                let char_event = chromiumoxide::cdp::browser_protocol::input::DispatchKeyEventParams::builder()
                                                                    .r#type(chromiumoxide::cdp::browser_protocol::input::DispatchKeyEventType::Char)
                                                                    .text(ch_str.clone())
                                                                    .unmodified_text(ch_str)
                                                                    .build()
                                                                    .unwrap();
                                                                let _ = page.execute(char_event).await;
                                                                tokio::time::sleep(Duration::from_millis(30)).await; // Human typing delay
                                                            }
                                                            
                                                            // 3.5 Fallback: Native CDP SetNodeValue
                                                            let set_value = chromiumoxide::cdp::browser_protocol::dom::SetNodeValueParams::builder()
                                                                .node_id(input_node_id)
                                                                .value(transcription.clone())
                                                                .build()
                                                                .unwrap();
                                                            match page.execute(set_value).await {
                                                                Ok(_) => emit_log("Executed SetNodeValue fallback", "info"),
                                                                Err(e) => emit_log(&format!("SetNodeValue failed: {:?}", e), "warn"),
                                                            }
                                                            
                                                            // 3.6 Fallback: Native CDP SetAttributeValue
                                                            let set_attr = chromiumoxide::cdp::browser_protocol::dom::SetAttributeValueParams::builder()
                                                                .node_id(input_node_id)
                                                                .name("value")
                                                                .value(transcription.clone())
                                                                .build()
                                                                .unwrap();
                                                            let _ = page.execute(set_attr).await;

                                                            // 3.7 Fallback: Native CDP InsertText
                                                            let insert_text = chromiumoxide::cdp::browser_protocol::input::InsertTextParams::builder()
                                                                .text(transcription.clone())
                                                                .build()
                                                                .unwrap();
                                                            let _ = page.execute(insert_text).await;
                                                            
                                                            tokio::time::sleep(Duration::from_millis(300)).await;

                                                            // V8 Native fallback for input value
                                                            let resolve = chromiumoxide::cdp::browser_protocol::dom::ResolveNodeParams::builder()
                                                                .node_id(input_node_id)
                                                                .build();
                                                            match page.execute(resolve).await {
                                                                Ok(res) => {
                                                                    if let Some(obj_id) = res.result.object.object_id {
                                                                        let call = chromiumoxide::cdp::js_protocol::runtime::CallFunctionOnParams::builder()
                                                                            .object_id(obj_id)
                                                                            .function_declaration(&format!("function() {{ this.value = \"{}\"; this.dispatchEvent(new Event('input', {{ bubbles: true }})); this.dispatchEvent(new Event('change', {{ bubbles: true }})); return 'success'; }}", transcription.replace("\"", "\\\"")))
                                                                            .build()
                                                                            .unwrap();
                                                                        match page.execute(call).await {
                                                                            Ok(call_res) => {
                                                                                emit_log(&format!("Executed V8 fallback to set #audio-response value. Result: {:?}", call_res.result), "info");
                                                                            }
                                                                            Err(e) => {
                                                                                emit_log(&format!("V8 fallback execution error: {:?}", e), "error");
                                                                            }
                                                                        }
                                                                    } else {
                                                                        emit_log("V8 fallback ResolveNode returned no object_id", "warn");
                                                                    }
                                                                }
                                                                Err(e) => {
                                                                    emit_log(&format!("V8 fallback ResolveNode error: {:?}", e), "error");
                                                                }
                                                            }
                                                            
                                                            // 4. Send Enter to verify
                                                            let enter_down = chromiumoxide::cdp::browser_protocol::input::DispatchKeyEventParams::builder()
                                                                .r#type(chromiumoxide::cdp::browser_protocol::input::DispatchKeyEventType::KeyDown)
                                                                .key("Enter")
                                                                .text("\r")
                                                                .unmodified_text("\r")
                                                                .build()
                                                                .unwrap();
                                                            let enter_up = chromiumoxide::cdp::browser_protocol::input::DispatchKeyEventParams::builder()
                                                                .r#type(chromiumoxide::cdp::browser_protocol::input::DispatchKeyEventType::KeyUp)
                                                                .key("Enter")
                                                                .build()
                                                                .unwrap();
                                                                
                                                            let _ = page.execute(enter_down).await;
                                                            let _ = page.execute(enter_up).await;

                                                            // 5. Find verify button and click it natively as a fallback
                                                            let verify_query = chromiumoxide::cdp::browser_protocol::dom::QuerySelectorParams::builder()
                                                                .node_id(content_doc.node_id)
                                                                .selector("#recaptcha-verify-button")
                                                                .build()
                                                                .unwrap();
                                                            if let Ok(v_res) = page.execute(verify_query).await {
                                                                let verify_btn_node_id = v_res.result.node_id;
                                                                let quads = chromiumoxide::cdp::browser_protocol::dom::GetContentQuadsParams::builder()
                                                                    .node_id(verify_btn_node_id)
                                                                    .build();
                                                                if let Ok(quads_res) = page.execute(quads).await {
                                                                    if !quads_res.result.quads.is_empty() {
                                                                        let q = quads_res.result.quads[0].inner();
                                                                        let x = (q[0] + q[2] + q[4] + q[6]) / 4.0;
                                                                        let y = (q[1] + q[3] + q[5] + q[7]) / 4.0;
                                                                        let pt = chromiumoxide::layout::Point::new(x, y);
                                                                        let _ = page.move_mouse(pt.clone()).await;
                                                                        tokio::time::sleep(Duration::from_millis(50)).await;
                                                                        let _ = page.click(pt).await;
                                                                    }
                                                                }
                                                                // Fallback: V8 Native Click verify
                                                                let resolve = chromiumoxide::cdp::browser_protocol::dom::ResolveNodeParams::builder()
                                                                    .node_id(verify_btn_node_id)
                                                                    .build();
                                                                match page.execute(resolve).await {
                                                                    Ok(res) => {
                                                                        if let Some(obj_id) = res.result.object.object_id {
                                                                            let call = chromiumoxide::cdp::js_protocol::runtime::CallFunctionOnParams::builder()
                                                                                .object_id(obj_id)
                                                                                .function_declaration("function() { this.click(); return 'success'; }")
                                                                                .build()
                                                                                .unwrap();
                                                                            match page.execute(call).await {
                                                                                Ok(call_res) => {
                                                                                    emit_log(&format!("Executed V8 fallback click on verify button. Result: {:?}", call_res.result), "info");
                                                                                }
                                                                                Err(e) => {
                                                                                    emit_log(&format!("V8 fallback click execution error: {:?}", e), "error");
                                                                                }
                                                                            }
                                                                        } else {
                                                                            emit_log("V8 fallback ResolveNode for verify returned no object_id", "warn");
                                                                        }
                                                                    }
                                                                    Err(e) => {
                                                                        emit_log(&format!("V8 fallback ResolveNode for verify error: {:?}", e), "error");
                                                                    }
                                                                }
                                                            }
                                                            
                                                            emit_log("Native typing and submit complete.", "success");
                                                        } else {
                                                            emit_log("Could not resolve #audio-response input natively", "error");
                                                        }
                                                    }
                                                }
                                            }
                                        },
                                        Err(e) => {
                                            emit_log(&format!("Audio solve failed: {:?}", e), "error");
                                        }
                                    }
                                } else {
                                    emit_log("Could not extract audio URL (Cross-Origin restricted).", "warn");
                                }
                            }
                        }

                        // Wait for Google's verification request to finish
                        tokio::time::sleep(Duration::from_secs(4)).await;

                        // Check if audio solved it by seeing if CAPTCHA is still on page
                        let still_captcha = if let Ok(url_val) = page.evaluate("window.location.href").await {
                            let url = url_val.value()
                                .and_then(|v| v.as_str().map(String::from))
                                .unwrap_or_default();
                            url.contains("/sorry") || page.find_element("form#captcha-form").await.is_ok()
                        } else {
                            true
                        };

                        if !still_captcha {
                            emit_log("CAPTCHA solved via Audio!", "success");
                            tokio::time::sleep(Duration::from_secs(3)).await;
                            audio_solved = true;
                            break;
                        } else {
                            // If still captcha, try to click the reload button for a new challenge
                            if attempt < 3 {
                                emit_log("Audio challenge rejected. Clicking reload button for a new challenge...", "warn");
                                if let Ok(challenge_iframe) = page.find_element("iframe[name^=\"c-\"], iframe[src*=\"recaptcha/api2/bframe\"]").await {
                                    if let Ok(desc) = challenge_iframe.description().await {
                                        if let Some(content_doc) = desc.content_document {
                                            let reload_query = chromiumoxide::cdp::browser_protocol::dom::QuerySelectorParams::builder()
                                                .node_id(content_doc.node_id)
                                                .selector("#recaptcha-reload-button")
                                                .build()
                                                .unwrap();
                                            if let Ok(r_res) = page.execute(reload_query).await {
                                                let resolve = chromiumoxide::cdp::browser_protocol::dom::ResolveNodeParams::builder()
                                                    .node_id(r_res.result.node_id)
                                                    .build();
                                                if let Ok(res) = page.execute(resolve).await {
                                                    if let Some(obj_id) = res.result.object.object_id {
                                                        let call = chromiumoxide::cdp::js_protocol::runtime::CallFunctionOnParams::builder()
                                                            .object_id(obj_id)
                                                            .function_declaration("function() { this.click(); }")
                                                            .build()
                                                            .unwrap();
                                                        let _ = page.execute(call).await;
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                // Give it time to load the new audio challenge
                                tokio::time::sleep(Duration::from_secs(3)).await;
                            }
                        }
                    }

                    if audio_solved {
                        break;
                    }

                    // ── FALLBACK: PROXY ROTATION ──
                    emit_log(
                        "Audio solver failed or CAPTCHA is stuck. Treating as hard block. Rotating proxy...",
                        "error",
                    );
                    
                    let _ = browser.close().await;
                    tokio::time::sleep(tokio::time::Duration::from_millis(1500)).await;
                    frame_task.abort();
                    handler_task.abort();
                    {
                        let state = app.state::<ScraperState>();
                        let mut p_lock = state.page.lock().await;
                        *p_lock = None;
                    }
                    proxy_offset += 1;
                    continue 'browser_loop;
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
                        let is_end = page.evaluate("document.body.innerText.includes('did not match any documents')").await
                            .ok()
                            .and_then(|r| r.value().and_then(|v| v.as_bool()))
                            .unwrap_or(false);
                            
                        if is_end || page_num > 15 {
                            emit_log(
                                "No more results found (reached end). Moving to next query.",
                                "warn",
                            );
                            break;
                        } else {
                            emit_log("Possible soft block (no results). Rotating proxy...", "error");
                            let _ = browser.close().await;
                            tokio::time::sleep(tokio::time::Duration::from_millis(1500)).await;
                            frame_task.abort();
                            handler_task.abort();
                            {
                                let state = app.state::<ScraperState>();
                                let mut p_lock = state.page.lock().await;
                                *p_lock = None;
                            }
                            proxy_offset += 1;
                            continue 'browser_loop;
                        }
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

        current_query_idx += 1;
        start = 0;
        page_num = 1;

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

        let _ = browser.close().await;
        frame_task.abort();
        handler_task.abort();
        {
            let state = app.state::<ScraperState>();
            let mut p_lock = state.page.lock().await;
            *p_lock = None;
        }
    } // end 'browser_loop

    emit_log("Scraping completed for all queries.", "success");
    let _ = app.emit("scraper_finished", ());

    Ok(())
}
