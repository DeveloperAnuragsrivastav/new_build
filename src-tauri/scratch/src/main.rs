use chromiumoxide_fetcher::{BrowserFetcher, BrowserFetcherOptions};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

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

#[tokio::main]
async fn main() {
    let browser_dir = std::env::current_dir().unwrap().join("test_browser_dl");
    std::fs::create_dir_all(&browser_dir).unwrap();

    let options = BrowserFetcherOptions::builder()
        .with_path(&browser_dir)
        .build()
        .unwrap();

    let fetcher = BrowserFetcher::new(options);
    let is_done = Arc::new(AtomicBool::new(false));
    let is_done_clone = is_done.clone();
    let monitor_dir = browser_dir.clone();

    tokio::task::spawn(async move {
        while !is_done_clone.load(Ordering::Relaxed) {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            let current_bytes = get_dir_size(&monitor_dir);
            println!("Current bytes: {}", current_bytes);
        }
    });

    println!("Fetching...");
    fetcher.fetch().await.unwrap();
    is_done.store(true, Ordering::Relaxed);
    std::fs::remove_dir_all(browser_dir).unwrap();
    println!("Done");
}
