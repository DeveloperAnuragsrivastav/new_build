/**
 * Lead Scraper — Main Application Logic
 * Phase 3: Login, Auto-login, Home, and Navigation
 */

const { invoke } = window.__TAURI__.core;

// DOM Elements
const screens = {
  loading: document.getElementById('loading-screen'),
  login: document.getElementById('login-screen'),
  main: document.getElementById('main-layout')
};

const views = {
  home: document.getElementById('home-view'),
  warehouse: document.getElementById('warehouse-view'),
  scraper: document.getElementById('scraper-view')
};

// State
let appState = {
  sessionToken: null,
  userId: null,
  displayName: null
};

/**
 * App Initialization Flow
 */
async function initApp() {
  const logStep = (msg) => { const el = document.querySelector('.loading-subtitle'); if(el) el.textContent = msg; };
  try {
    logStep("Checking setup status...");
    const isSetupDone = await invoke('is_setup_done');
    logStep("Setup status: " + isSetupDone);
    
    if (!isSetupDone) {
      document.getElementById('loading-screen').style.display = 'none';
      document.getElementById('setup-screen').style.display = 'flex';
      setupFirstRunUI();
      return;
    }

    logStep("Fetching session...");
    const session = await invoke('get_cached_session');
    logStep("Session loaded. Waiting...");
    await new Promise(r => setTimeout(r, 800));

    logStep("Switching screens...");

    if (session && session.logged_in) {
      console.log('Auto-login successful for:', session.user_id);
      appState.sessionToken = session.session_token;
      appState.userId = session.user_id;
      setupUserProfile(session.user_id, session.user_id); 
      showScreen('main');
      
      // Load Warehouse data in background
      loadWarehouseData();
    } else {
      console.log('No valid session found, showing login.');
      showScreen('login');
    }
  } catch (err) {
    console.error('Initialization error:', err);
    showScreen('login');
  }
}

/**
 * Screen Management
 */
function showScreen(screenName) {
  // Hide all screens
  Object.values(screens).forEach(screen => {
    if (screen) screen.classList.remove('active');
  });
  
  // Show target screen
  if (screens[screenName]) {
    screens[screenName].classList.add('active');
    screens[screenName].classList.add('fade-in');
  }
}

/**
 * View Management (Navigation within Main Layout)
 */
function switchView(viewName) {
  // Hide all views
  Object.values(views).forEach(view => {
    if (view) view.classList.remove('active');
  });
  
  // Show target view
  if (views[viewName]) {
    views[viewName].classList.add('active');
    views[viewName].classList.add('fade-in');
  }

  // Update Sidebar active state
  document.querySelectorAll('.nav-item').forEach(item => {
    if (item.classList.contains('crw-nav')) {
      if (item.dataset.target === `${viewName}-view`) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    }
  });
}

/**
 * UI Setup & Event Listeners
 */
function setupUI() {
  // Login Form
  const loginForm = document.getElementById('login-form');
  const loginBtn = document.getElementById('login-btn');
  const btnText = loginBtn.querySelector('.btn-text');
  const btnSpinner = loginBtn.querySelector('.btn-spinner');
  const errorEl = document.getElementById('login-error');

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const userId = document.getElementById('user-id').value.trim();
    
    if (!userId) return;

    // UI Loading state
    loginBtn.disabled = true;
    btnText.style.display = 'none';
    btnSpinner.style.display = 'block';
    errorEl.style.display = 'none';

    try {
      const res = await invoke('login', { userId });
      
      if (res.valid) {
        appState.sessionToken = res.session_token;
        appState.userId = res.user_id;
        appState.displayName = res.display_name;
        
        setupUserProfile(res.display_name, res.user_id);
        
        // Slight delay for UX
        setTimeout(() => {
          showScreen('main');
          loadWarehouseData();
          // Reset form state
          loginBtn.disabled = false;
          btnText.style.display = 'block';
          btnSpinner.style.display = 'none';
        }, 500);
      } else {
        throw new Error(res.error || 'Login failed');
      }
    } catch (err) {
      console.error('Login error:', err);
      let errMsg = typeof err === 'string' ? err : (err.message || 'Cannot connect to Central API');
      errorEl.textContent = 'API Error: ' + errMsg;
      errorEl.style.display = 'block';
      
      loginBtn.disabled = false;
      btnText.style.display = 'block';
      btnSpinner.style.display = 'none';
    }
  });

  // Sidebar  // Navigation
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      if (target) {
        switchView(target.replace('-view', ''));
      }
    });
  });

  // Dashboard cards navigation
  document.querySelectorAll('.home-card, .crw-hero-btn').forEach(card => {
    card.addEventListener('click', () => {
      const target = card.dataset.target;
      if (target) {
        switchView(target.replace('-view', ''));
      }
    });
  });

  // Logout Button
  document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
      await invoke('logout');
      appState = { sessionToken: null, userId: null, displayName: null };
      document.getElementById('user-id').value = '';
      switchView('home'); // Reset view for next login
      showScreen('login');
    } catch (err) {
      console.error('Logout error:', err);
    }
  });
}

function setupUserProfile(name, id) {
  const display = name || id || 'User';
  const nameEl = document.getElementById('sidebar-user-name');
  if (nameEl) nameEl.textContent = display;
  
  const avatarEl = document.getElementById('sidebar-avatar');
  if (avatarEl) avatarEl.textContent = display.charAt(0).toUpperCase();
}

window.addEventListener('DOMContentLoaded', () => {
  setupUI();
  setupWarehouseUI();
  setupScraperUI();
  initApp();
});

/* ============================================
   PHASE 4: Leads Warehouse Logic
   ============================================ */

function setupWarehouseUI() {
  const filterDate = document.getElementById('filter-date');
  const filterIndustry = document.getElementById('filter-industry');
  const filterSearch = document.getElementById('filter-search');
  const btnExport = document.getElementById('btn-export');
  const selectAll = document.getElementById('select-all');

  const filterQuery = document.getElementById('filter-query');

  // Reload data when filters change
  const reloadData = () => loadLeadsTable();
  
  filterDate.addEventListener('change', reloadData);
  filterIndustry.addEventListener('change', reloadData);
  
  // Debounce search
  let searchTimeout;
  const handleSearch = () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(reloadData, 300);
  };
  filterSearch.addEventListener('input', handleSearch);
  filterQuery.addEventListener('input', handleSearch);

  // Export to Excel
  btnExport.addEventListener('click', async () => {
    try {
      const originalText = btnExport.innerHTML;
      btnExport.innerHTML = '<div class="spinner spinner-small"></div> Exporting...';
      btnExport.disabled = true;

      const filter = filterDate.value;
      const industry = filterIndustry.value || null;
      const search = filterSearch.value || null;
      const sourceQuery = filterQuery.value || null;

      const filePath = await invoke('export_leads', { filter, industry, search, sourceQuery });
      console.log('Exported to:', filePath);
      
      btnExport.innerHTML = '✅ Saved';
      alert(`Excel file successfully saved to:\n\n${filePath}\n\nPlease check your computer's Downloads folder!`);
      setTimeout(() => {
        btnExport.innerHTML = originalText;
        btnExport.disabled = false;
      }, 2000);
    } catch (err) {
      console.error('Export failed:', err);
      alert('Export failed: ' + err);
      btnExport.innerHTML = 'Export to Excel';
      btnExport.disabled = false;
    }
  });

  // Select all checkbox
  selectAll.addEventListener('change', (e) => {
    const checkboxes = document.querySelectorAll('.row-checkbox');
    checkboxes.forEach(cb => cb.checked = e.target.checked);
  });
}

async function loadWarehouseData() {
  await Promise.all([
    loadStats(),
    loadIndustries(),
    loadLeadsTable()
  ]);
}

async function loadStats() {
  try {
    const stats = await invoke('get_stats');
    document.getElementById('metric-total').textContent = stats.total_leads || 0;
    document.getElementById('metric-today').textContent = stats.new_today || 0;
    document.getElementById('metric-email').textContent = (stats.email_percentage || 0) + '%';
    document.getElementById('metric-industries').textContent = stats.industries_covered || 0;
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

async function loadIndustries() {
  try {
    const res = await invoke('get_industries');
    const select = document.getElementById('filter-industry');
    
    // Keep the "All Industries" option and clear the rest
    select.innerHTML = '<option value="">All Industries</option>';
    
    if (res.industries) {
      res.industries.forEach(ind => {
        const opt = document.createElement('option');
        opt.value = ind;
        opt.textContent = ind;
        select.appendChild(opt);
      });
    }
  } catch (err) {
    console.error('Failed to load industries:', err);
  }
}

async function loadLeadsTable() {
  const tbody = document.getElementById('leads-table-body');
  tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-muted">Loading leads...</td></tr>';

  try {
    const filter = document.getElementById('filter-date').value;
    const industry = document.getElementById('filter-industry').value || null;
    const search = document.getElementById('filter-search').value || null;
    const sourceQuery = document.getElementById('filter-query').value || null;

    const res = await invoke('get_leads', { filter, industry, search, sourceQuery });
    
    if (!res.leads || res.leads.length === 0) {
      tbody.innerHTML = `
        <tr id="empty-state-row">
          <td colspan="7" class="text-center" style="padding: 60px 20px;">
            <div style="display: flex; flex-direction: column; align-items: center; gap: 16px; color: var(--color-text-muted);">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
              <div>
                <h3 style="color: var(--color-text-primary); font-family: var(--font-mono); margin-bottom: 8px;">DATABASE_EMPTY</h3>
                <p style="max-width: 300px; margin: 0 auto;">No leads found in the warehouse. Switch to the Scraper Engine to extract data.</p>
              </div>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = '';
    res.leads.forEach(lead => {
      const tr = document.createElement('tr');
      // If we just finished a scrape, add the row-new flash animation
      if (window.isAutoReloading) {
        tr.classList.add('row-new');
      }
      tr.innerHTML = `
        <td><input type="checkbox" class="row-checkbox" value="${lead.id}"></td>
        <td title="${lead.website}"><a href="${lead.website}" target="_blank">${lead.website}</a></td>
        <td title="${lead.company_name}">${lead.company_name || '-'}</td>
        <td>${lead.email || '-'}</td>
        <td>${lead.contact || '-'}</td>
        <td>${lead.industry || '-'}</td>
        <td>${new Date(lead.date_collected).toLocaleDateString()}</td>
      `;
      tbody.appendChild(tr);
    });
    
    window.isAutoReloading = false;
    
    // Reset select all
    document.getElementById('select-all').checked = false;

  } catch (err) {
    console.error('Failed to load leads:', err);
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-error">Error loading leads: ${err}</td></tr>`;
  }
}

/* ============================================
   PHASE 5: Scraper Engine Logic
   ============================================ */
const { listen } = window.__TAURI__.event;

let unlistenLog = null;
let unlistenProgress = null;
let unlistenCaptcha = null;
let unlistenFinished = null;
let unlistenFrame = null;

function appendLog(message, level = 'info') {
  const windowEl = document.getElementById('scraper-log-window');
  const entry = document.createElement('div');
  entry.className = `log-entry log-${level}`;
  
  const time = new Date().toLocaleTimeString([], {hour12: false});
  entry.textContent = `[${time}] ${message}`;
  
  windowEl.appendChild(entry);
  windowEl.scrollTop = windowEl.scrollHeight; // Auto-scroll
}

const captchaAlarm = new Audio('alarm.mp3');
captchaAlarm.loop = true;

document.addEventListener('mousemove', () => {
  if (!captchaAlarm.paused) {
    captchaAlarm.pause();
    captchaAlarm.currentTime = 0;
  }
});

async function setupScraperUI() {
  const btnStart = document.getElementById('btn-scraper-start');
  const btnPause = document.getElementById('btn-scraper-pause');
  const btnResume = document.getElementById('btn-scraper-resume');
  const btnStop = document.getElementById('btn-scraper-stop');
  const btnRotate = document.getElementById('btn-scraper-rotate-proxy');
  const queriesInput = document.getElementById('scraper-queries');
  const headlessCheck = document.getElementById('setting-headless');
  const excludeDomainsInput = document.getElementById('exclude-domains');
  
  const statQueries = document.getElementById('stat-queries');
  const statLeads = document.getElementById('stat-leads');

  // Exclude domain suggestion buttons
  document.querySelectorAll('.exclude-suggestion').forEach(btn => {
    btn.addEventListener('click', () => {
      const domain = btn.dataset.domain;
      const current = excludeDomainsInput.value.split('\n').map(d => d.trim()).filter(d => d.length > 0);
      
      if (current.includes(domain)) {
        // Remove it
        excludeDomainsInput.value = current.filter(d => d !== domain).join('\n');
        btn.textContent = '+ ' + domain;
        btn.style.opacity = '0.7';
        btn.style.background = 'none';
        btn.style.color = 'var(--navy)';
      } else {
        // Add it
        current.push(domain);
        excludeDomainsInput.value = current.join('\n');
        btn.textContent = '✓ ' + domain;
        btn.style.opacity = '1';
        btn.style.background = 'var(--navy)';
        btn.style.color = '#fff';
      }
    });
  });

  // Register Tauri Event Listeners
  if (!unlistenLog) {
    unlistenLog = await listen('scraper_log', (event) => {
      appendLog(event.payload.message, event.payload.level);
    });
  }

  if (!unlistenProgress) {
    unlistenProgress = await listen('scraper_progress', (event) => {
      statQueries.textContent = `Queries: ${event.payload.current_query}/${event.payload.total_queries}`;
      statLeads.textContent = `Leads: ${event.payload.leads_found}`;
    });
  }

  if (!unlistenCaptcha) {
    unlistenCaptcha = await listen('captcha_detected', () => {
      captchaAlarm.play().catch(e => console.error("Audio playback blocked:", e));
    });
  }
  
  if (!unlistenFrame) {
    unlistenFrame = await listen('scraper_frame', (event) => {
      const canvas = document.getElementById('scraper-screencast');
      const ctx = canvas.getContext('2d');
      const overlay = document.getElementById('screencast-overlay');
      
      overlay.style.display = 'none';
      
      const img = new Image();
      img.onload = () => {
        // Dynamically resize the canvas to match the EXACT CSS viewport resolution from Chromium!
        const cssWidth = event.payload.device_width;
        const cssHeight = event.payload.device_height;
        
        if (canvas.width !== cssWidth || canvas.height !== cssHeight) {
          canvas.width = cssWidth;
          canvas.height = cssHeight;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // Draw the image scaled to the true CSS viewport size
        ctx.drawImage(img, 0, 0, cssWidth, cssHeight);
      };
      img.src = "data:image/jpeg;base64," + event.payload.data;
    });
  }

  // Handle Canvas Clicks
  const canvas = document.getElementById('scraper-screencast');
  canvas.addEventListener('click', async (e) => {
    // The canvas uses object-fit: contain, which centers and scales the image.
    const rect = canvas.getBoundingClientRect();
    
    // Calculate the scale used by object-fit: contain
    const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    
    // Calculate the actual drawn size of the image on the screen
    const drawnWidth = canvas.width * scale;
    const drawnHeight = canvas.height * scale;
    
    // Calculate the letterbox offsets (empty space on the sides or top/bottom)
    const offsetX = (rect.width - drawnWidth) / 2;
    const offsetY = (rect.height - drawnHeight) / 2;
    
    // Translate the mouse click to the internal 1024x768 resolution
    const x = ((e.clientX - rect.left) - offsetX) / scale;
    const y = ((e.clientY - rect.top) - offsetY) / scale;
    
    // Ignore clicks in the letterbox margins
    if (x < 0 || x > canvas.width || y < 0 || y > canvas.height) {
      return;
    }
    
    try {
      await invoke('send_click', { x, y });
    } catch (err) {
      console.error("Failed to send click:", err);
    }
  });

  if (!unlistenFinished) {
    unlistenFinished = await listen('scraper_finished', () => {
      btnStart.style.display = 'block';
      btnPause.style.display = 'none';
      btnResume.style.display = 'none';
      btnStop.style.display = 'none';
      btnRotate.style.display = 'none';
      queriesInput.disabled = false;
      headlessCheck.disabled = false;
      excludeDomainsInput.disabled = false;
      
      // Remove glowing active scrape state
      document.querySelector('.scraper-log-panel').classList.remove('active-scrape');
      
      // Auto-update the warehouse
      window.isAutoReloading = true;
      loadWarehouseData();
    });
  }

  // Button Actions
  btnStart.addEventListener('click', async () => {
    const rawText = queriesInput.value;
    const queries = rawText.split('\n').map(q => q.trim()).filter(q => q.length > 0);
    
    if (queries.length === 0) {
      alert("Please enter at least one query.");
      return;
    }

    // Parse excluded domains
    const excludedDomains = excludeDomainsInput.value
      .split('\n')
      .map(d => d.trim().toLowerCase())
      .filter(d => d.length > 0);

    // UI state change
    btnStart.style.display = 'none';
    btnPause.style.display = 'block';
    btnStop.style.display = 'block';
    btnResume.style.display = 'none';
    queriesInput.disabled = true;
    headlessCheck.disabled = true;
    excludeDomainsInput.disabled = true;
    
    // Clear logs and stats
    document.getElementById('scraper-log-window').innerHTML = '';
    document.getElementById('screencast-overlay').style.display = 'block';
    
    const canvas = document.getElementById('scraper-screencast');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    statQueries.textContent = `Queries: 0/${queries.length}`;
    statLeads.textContent = `Leads: 0`;

    if (excludedDomains.length > 0) {
      appendLog(`Excluding ${excludedDomains.length} domain(s): ${excludedDomains.join(', ')}`, 'info');
    }
    appendLog('Starting engine...', 'info');

    try {
      await invoke('start_scraper', { 
        queries, 
        headless: headlessCheck.checked, 
        proxy: null,
        excludedDomains
      });
    } catch (err) {
      appendLog(`Failed to start: ${err}`, 'error');
      btnStart.style.display = 'block';
      btnPause.style.display = 'none';
      btnStop.style.display = 'none';
      btnRotate.style.display = 'none';
      queriesInput.disabled = false;
      headlessCheck.disabled = false;
      excludeDomainsInput.disabled = false;
    }
  });

  btnPause.addEventListener('click', async () => {
    try {
      await invoke('pause_scraper');
      btnPause.style.display = 'none';
      btnResume.style.display = 'block';
    } catch (err) {
      appendLog(`Pause failed: ${err}`, 'error');
    }
  });

  btnResume.addEventListener('click', async () => {
    try {
      await invoke('resume_scraper');
      btnResume.style.display = 'none';
      btnPause.style.display = 'block';
    } catch (err) {
      appendLog(`Resume failed: ${err}`, 'error');
    }
  });

  btnStop.addEventListener('click', async () => {
    try {
      await invoke('stop_scraper');
      // UI resets via scraper_finished event or here
      btnStart.style.display = 'block';
      btnPause.style.display = 'none';
      btnResume.style.display = 'none';
      btnStop.style.display = 'none';
      btnRotate.style.display = 'none';
      queriesInput.disabled = false;
      headlessCheck.disabled = false;
      excludeDomainsInput.disabled = false;
      
      // Remove glowing active scrape state
      document.querySelector('.scraper-log-panel').classList.remove('active-scrape');
      
      // Auto-update the warehouse just in case we scraped some leads before stopping
      window.isAutoReloading = true;
      loadWarehouseData();
    } catch (err) {
      appendLog(`Stop failed: ${err}`, 'error');
    }
  });

  btnRotate.addEventListener('click', async () => {
    try {
      appendLog("Changing IP... Restarting scraper...", "warn");
      await invoke('stop_scraper');
      // Briefly wait for backend loop to abort, then start again
      setTimeout(() => {
        btnStart.click();
      }, 1500);
    } catch (err) {
      appendLog(`IP Change failed: ${err}`, 'error');
    }
  });
}

function setupFirstRunUI() {
  const btnSetup = document.getElementById('btn-start-setup');
  const progressContainer = document.getElementById('setup-progress-container');
  const statusText = document.getElementById('setup-status-text');
  
  listen('download_progress', (event) => {
    statusText.textContent = event.payload.status;
  });

  btnSetup.addEventListener('click', async () => {
    btnSetup.querySelector('.btn-text').style.display = 'none';
    btnSetup.querySelector('.btn-spinner').style.display = 'flex';
    btnSetup.disabled = true;
    progressContainer.style.display = 'block';
    
    const errDiv = document.getElementById('setup-error');
    errDiv.style.display = 'none';
    
    try {
      await invoke('download_chromium');
      document.getElementById('setup-screen').style.display = 'none';
      // Proceed to login check now that setup is done
      initApp();
    } catch (err) {
      errDiv.textContent = "Error: " + err;
      errDiv.style.display = 'block';
      
      btnSetup.querySelector('.btn-text').style.display = 'block';
      btnSetup.querySelector('.btn-spinner').style.display = 'none';
      btnSetup.disabled = false;
      progressContainer.style.display = 'none';
    }
  });
}
