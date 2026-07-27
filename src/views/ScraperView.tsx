import React, { useState, useRef, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useAppStore } from '@/store/useAppStore';
import { Play, Pause, Square, ChevronDown, ChevronUp, Terminal, Monitor, AlertTriangle, ArrowDown } from 'lucide-react';

export const ScraperView: React.FC = () => {
  const {
    scrapeJob,
    setScrapeStatus,
    clearScraperLogs,
    setScreencastFrame,
    setCaptchaDetected,
    addToast,
    setCurrentQueries,
    setScrapePhase,
    setExcludedDomains,
  } = useAppStore();

  const [queriesInput, setQueriesInput] = useState<string>('SEO agency New York\nDigital marketing firm Miami');
  const [excludeDomainsInput, setExcludeDomainsInput] = useState<string>('facebook.com\nlinkedin.com\ninstagram.com\ntwitter.com\nyoutube.com');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [headless, setHeadless] = useState<boolean>(true);
  const [proxyRotation, setProxyRotation] = useState<boolean>(true);
  const [userScrolledUp, setUserScrolledUp] = useState<boolean>(false);
  const [isAbortModalOpen, setIsAbortModalOpen] = useState(false);

  const handleToggleExcludeDomain = (domain: string) => {
    const list = excludeDomainsInput
      .split('\n')
      .map((d) => d.trim().toLowerCase())
      .filter((d) => d.length > 0);

    if (list.includes(domain)) {
      setExcludeDomainsInput(list.filter((d) => d !== domain).join('\n'));
    } else {
      list.push(domain);
      setExcludeDomainsInput(list.join('\n'));
    }
  };

  const logWindowRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isRunning = scrapeJob.status === 'running';
  const isPaused = scrapeJob.status === 'paused';
  const isActive = isRunning || isPaused;

  // Auto-scroll logs unless user has manually scrolled up
  useEffect(() => {
    if (logWindowRef.current && !userScrolledUp) {
      logWindowRef.current.scrollTop = logWindowRef.current.scrollHeight;
    }
  }, [scrapeJob.logs, userScrolledUp]);

  const handleLogScroll = () => {
    if (!logWindowRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = logWindowRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 40;
    setUserScrolledUp(!isAtBottom);
  };

  const scrollToBottom = () => {
    if (logWindowRef.current) {
      logWindowRef.current.scrollTop = logWindowRef.current.scrollHeight;
      setUserScrolledUp(false);
    }
  };

  // Draw screencast frame to canvas
  useEffect(() => {
    if (!canvasRef.current || !scrapeJob.screencastFrame) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      // For Phase 2, screencastDim is not in state anymore, we'll just use the image's dimensions
      if (canvas.width !== img.width || canvas.height !== img.height) {
        canvas.width = img.width;
        canvas.height = img.height;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, img.width, img.height);
    };
    img.src = 'data:image/jpeg;base64,' + scrapeJob.screencastFrame;
  }, [scrapeJob.screencastFrame]);

  // Pass mouse clicks directly to Chromium
  const handleCanvasClick = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();

    const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const drawnWidth = canvas.width * scale;
    const drawnHeight = canvas.height * scale;

    const offsetX = (rect.width - drawnWidth) / 2;
    const offsetY = (rect.height - drawnHeight) / 2;

    const x = (e.clientX - rect.left - offsetX) / scale;
    const y = (e.clientY - rect.top - offsetY) / scale;

    if (x < 0 || x > canvas.width || y < 0 || y > canvas.height) return;

    try {
      await invoke('send_click', { x, y });
    } catch (err) {
      console.error('Failed to send click:', err);
    }
  };

  const handleStart = async () => {
    const queries = queriesInput
      .split('\n')
      .map((q) => q.trim())
      .filter((q) => q.length > 0);

    if (queries.length === 0) {
      addToast({ type: 'warning', title: 'Input Error', message: 'Please enter at least one target query' });
      return;
    }

    const excludedDomains = excludeDomainsInput
      .split('\n')
      .map((d) => d.trim().toLowerCase())
      .filter((d) => d.length > 0);

    clearScraperLogs();
    setScreencastFrame(null);
    setCaptchaDetected(false);
    setCurrentQueries(queries);
    setExcludedDomains(excludedDomains);
    setScrapePhase('scraping');
    setScrapeStatus('running');

    try {
      await invoke('start_scraper', {
        queries,
        headless,
        proxy: proxyRotation ? 'auto' : null,
        excludedDomains,
      });
    } catch (err: any) {
      console.error('Start scraper error:', err);
      setScrapeStatus('idle');
      addToast({ type: 'error', title: 'Scraper Error', message: typeof err === 'string' ? err : 'Failed to launch scraper' });
    }
  };

  const handlePause = async () => {
    try {
      await invoke('pause_scraper');
      setScrapeStatus('paused');
    } catch (err) {
      console.error('Pause error:', err);
    }
  };

  const handleResume = async () => {
    try {
      await invoke('resume_scraper');
      setScrapeStatus('running');
    } catch (err) {
      console.error('Resume error:', err);
    }
  };

  const handleAbortClick = () => {
    setIsAbortModalOpen(true);
  };

  const confirmAbort = async () => {
    setIsAbortModalOpen(false);
    try {
      if (scrapeJob.phase === 'finding_emails') {
        await invoke('stop_email_finder');
      } else {
        await invoke('stop_scraper');
      }
      setScrapeStatus('stopped');
      setScreencastFrame(null);
      setCaptchaDetected(false);
    } catch (err) {
      console.error('Abort error:', err);
    }
  };

  return (
    <div className="flex flex-col h-full space-y-3 overflow-hidden">
      {/* Top Query & Controls Section */}
      <div className="rounded-xl border border-border bg-white p-4 shadow-sm space-y-3 shrink-0">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-navy-dim font-mono">
                Target Business Searches (1 Search Per Line)
              </label>
              <span className="rounded-full bg-gold/20 px-2 py-0.5 font-mono text-[10px] font-bold text-gold-deep border border-gold/30">
                {queriesInput.split('\n').filter((q) => q.trim()).length} SEARCHES LOADED
              </span>
            </div>

            <button
              onClick={() => setQueriesInput('')}
              disabled={isActive || !queriesInput}
              className="text-[11px] font-semibold text-navy-faint hover:text-warn transition-colors disabled:opacity-30"
            >
              Clear All
            </button>
          </div>

          <textarea
            rows={3}
            value={queriesInput}
            onChange={(e) => setQueriesInput(e.target.value)}
            disabled={isActive}
            placeholder="e.g. SEO agency New York 'contact us'&#10;Dental clinic London 'info@'&#10;Real Estate Miami '@gmail.com'"
            className="w-full rounded-lg border border-border bg-cream/30 p-2.5 font-mono text-xs text-navy placeholder:text-navy-faint focus:border-gold focus:outline-none disabled:opacity-50"
          />

          {/* Preset Suggestion Chips */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-navy-faint font-mono mr-1">
              SEARCH PRESETS:
            </span>
            <button
              type="button"
              disabled={isActive}
              onClick={() =>
                setQueriesInput(
                  'SEO agency New York "contact us" "info"\nDigital marketing firm Miami "email"\nWeb design agency Chicago "get in touch"'
                )
              }
              className="rounded-full border border-border bg-cream/60 px-2.5 py-0.5 text-[11px] font-medium text-navy hover:bg-gold hover:border-gold-deep transition-colors disabled:opacity-50"
            >
              🚀 SEO Agencies (US)
            </button>
            <button
              type="button"
              disabled={isActive}
              onClick={() =>
                setQueriesInput(
                  'Dental clinic London site:.co.uk "About Us" "info"\nPrivate Dentist Manchester "contact us" "@co.uk"\nOrthodontist Birmingham "email us"'
                )
              }
              className="rounded-full border border-border bg-cream/60 px-2.5 py-0.5 text-[11px] font-medium text-navy hover:bg-gold hover:border-gold-deep transition-colors disabled:opacity-50"
            >
              🇬🇧 Dental Clinics (UK)
            </button>
            <button
              type="button"
              disabled={isActive}
              onClick={() =>
                setQueriesInput(
                  'Real estate brokers Miami "contact" "@gmail.com"\nConstruction contractors Texas "info@"\nCommercial brokers California "email us"'
                )
              }
              className="rounded-full border border-border bg-cream/60 px-2.5 py-0.5 text-[11px] font-medium text-navy hover:bg-gold hover:border-gold-deep transition-colors disabled:opacity-50"
            >
              🏢 Real Estate (US)
            </button>
            <button
              type="button"
              disabled={isActive}
              onClick={() =>
                setQueriesInput(
                  'IT Services "New York" inurl:contact "@gmail.com" -org -edu\nRoofing London "email"@"*.co.uk"\nAccounting Firms "Austin" "info @" site:linkedin.com'
                )
              }
              className="rounded-full border border-border bg-cream/60 px-2.5 py-0.5 text-[11px] font-medium text-navy hover:bg-gold hover:border-gold-deep transition-colors disabled:opacity-50"
            >
              🔍 Direct Email Search
            </button>
          </div>
        </div>

        {/* Progressive Disclosure: Advanced Accordion */}
        <div className="border-t border-border pt-2">
          <button
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center gap-1.5 text-xs font-semibold text-navy-dim hover:text-navy transition-colors"
          >
            {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            <span>Advanced Search Preferences</span>
          </button>

          {showAdvanced && (
            <div className="mt-2 rounded-lg bg-cream/40 p-3.5 text-xs text-navy border border-border space-y-3.5">
              <label className="flex items-center gap-2 cursor-pointer w-full">
                <input
                  type="checkbox"
                  checked={proxyRotation}
                  onChange={(e) => setProxyRotation(e.target.checked)}
                  disabled={isActive}
                  className="rounded border-border text-gold focus:ring-gold"
                />
                <span className="font-medium">Auto-Rotate IP Addresses (Prevents Blocks)</span>
              </label>

              <div className="border-t border-border/60 pt-3">
                <label className="block text-xs font-bold uppercase tracking-wider text-navy-dim font-mono mb-1">
                  ⛔ Excluded Domains (One Domain Per Line)
                </label>
                <textarea
                  rows={3}
                  value={excludeDomainsInput}
                  onChange={(e) => setExcludeDomainsInput(e.target.value)}
                  disabled={isActive}
                  placeholder="e.g. facebook.com&#10;linkedin.com&#10;yelp.com"
                  className="w-full rounded-lg border border-border bg-cream/30 p-2.5 font-mono text-xs text-navy placeholder:text-navy-faint focus:border-gold focus:outline-none disabled:opacity-50"
                />
                <p className="mt-1 text-[11px] text-navy-faint leading-relaxed">
                  Any scraped result matching or containing these domains will be skipped. Useful for omitting directories, social platforms, or specific domains.
                </p>
                
                {/* Exclude domain suggestion buttons */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-navy-faint font-mono mr-1">
                    SUGGESTED FILTERS:
                  </span>
                  {['facebook.com', 'linkedin.com', 'instagram.com', 'twitter.com', 'youtube.com', 'yelp.com', 'pinterest.com', 'tiktok.com'].map((domain) => {
                    const isExcluded = excludeDomainsInput
                      .split('\n')
                      .map((d) => d.trim().toLowerCase())
                      .filter((d) => d.length > 0)
                      .includes(domain);
                    return (
                      <button
                        key={domain}
                        type="button"
                        disabled={isActive}
                        onClick={() => handleToggleExcludeDomain(domain)}
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-all ${
                          isExcluded
                            ? 'border-gold-deep bg-gold text-navy font-semibold'
                            : 'border-border bg-cream/60 text-navy hover:bg-gold/20 hover:border-gold transition-colors disabled:opacity-50'
                        }`}
                      >
                        {isExcluded ? `✓ ${domain}` : `+ ${domain}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center justify-between border-t border-border pt-2">
          <div className="flex items-center gap-3 font-mono text-xs text-navy-dim">
            {scrapeJob.phase === 'scraping' ? (
              <>
                <span>Search Progress: {scrapeJob.currentQuery}/{scrapeJob.totalQueries}</span>
                <span>•</span>
                <span className="font-bold text-live">Leads Found: {scrapeJob.leadsFound}</span>
              </>
            ) : (
              <>
                <span className="text-gold-deep font-bold">Phase 2: Deep Scan</span>
                <span>•</span>
                <span>Progress: {scrapeJob.currentQuery}/{scrapeJob.totalQueries}</span>
                <span>•</span>
                <span className="font-bold text-live">
                  {scrapeJob.emailsFound} EMAIL{scrapeJob.emailsFound !== 1 ? 'S' : ''} & {scrapeJob.phonesFound} PHONE{scrapeJob.phonesFound !== 1 ? 'S' : ''} FOUND
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleStart}
              disabled={isActive || !queriesInput.trim()}
              className="flex items-center gap-2 rounded-lg bg-gold px-5 py-2 text-xs font-bold text-navy shadow-md transition-all hover:bg-gold-deep active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="h-4 w-4 fill-navy" />
              <span>Start Finding Leads</span>
            </button>

            {scrapeJob.leadsFound > 0 && scrapeJob.phase === 'scraping' && (
              <button
                onClick={async () => {
                  setScrapePhase('finding_emails');
                  setScrapeStatus('running');
                  try {
                    await invoke('start_email_finder', {
                      queries: scrapeJob.currentQueries,
                      excludedDomains: scrapeJob.excludedDomains,
                    });
                  } catch (err) {
                    console.error(err);
                    setScrapeStatus('completed');
                  }
                }}
                disabled={isActive}
                className="flex items-center gap-2 rounded-lg bg-live px-5 py-2 text-xs font-bold text-white shadow-md transition-all hover:bg-live/90 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="h-4 w-4 fill-white" />
                <span>Run Deep Scan (Phase 2)</span>
              </button>
            )}

            {isActive && (
              <>
                {isPaused ? (
                  <button
                    onClick={handleResume}
                    className="flex items-center gap-2 rounded-lg bg-live px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-live/90 transition-all"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>Resume</span>
                  </button>
                ) : (
                  <button
                    onClick={handlePause}
                    className="flex items-center gap-2 rounded-lg bg-gold/20 text-gold-deep border border-gold/40 px-4 py-2 text-xs font-bold hover:bg-gold/30 transition-all"
                  >
                    <Pause className="h-4 w-4 fill-gold-deep" />
                    <span>Pause</span>
                  </button>
                )}

                <button
                  onClick={handleAbortClick}
                  className="flex items-center gap-2 rounded-lg bg-warn px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-warn/90 transition-all"
                >
                  <Square className="h-4 w-4 fill-white" />
                  <span>Abort</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Split Panel Monitoring Area */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 flex-1 min-h-0">
        {/* Terminal Log Panel */}
        <div className="relative flex flex-col rounded-xl border border-border bg-dark p-3.5 shadow-md h-full overflow-hidden">
          <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2 text-cream">
            <div className="flex items-center gap-2 text-xs font-mono font-bold">
              <Terminal className="h-4 w-4 text-gold" />
              <span>LIVE ACTIVITY LOG</span>
            </div>
            <span className="font-mono text-[10px] text-navy-faint">
              {scrapeJob.logs.length} events logged
            </span>
          </div>

          <div
            ref={logWindowRef}
            onScroll={handleLogScroll}
            className="flex-1 overflow-y-auto space-y-1 font-mono text-[12px] leading-relaxed pr-2 select-text"
          >
            {scrapeJob.logs.length === 0 ? (
              <div className="flex h-full items-center justify-center text-navy-faint italic">
                Ready to search. Click "Start Finding Leads" to watch live activity...
              </div>
            ) : (
              scrapeJob.logs.map((log) => {
                const colors = {
                  info: 'text-slate-200',
                  success: 'text-emerald-400 font-semibold',
                  warn: 'text-amber-300 font-semibold',
                  error: 'text-rose-400 font-semibold',
                };
                return (
                  <div key={log.id} className={colors[log.level] || 'text-slate-200'}>
                    <span className="text-slate-400 mr-2 font-mono text-[11px]">[{log.timestamp}]</span>
                    <span>{log.message}</span>
                  </div>
                );
              })
            )}
          </div>

          {/* Jump to Live Button if user scrolled up */}
          {userScrolledUp && (
            <button
              onClick={scrollToBottom}
              className="absolute bottom-4 right-4 flex items-center gap-1.5 rounded-full bg-gold px-3 py-1.5 text-[11px] font-bold text-navy shadow-lg transition-transform hover:scale-105"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              <span>Jump to Live</span>
            </button>
          )}
        </div>

        {/* Live Screencast Panel */}
        <div className="relative flex flex-col rounded-xl border border-border bg-dark p-3.5 shadow-md h-full overflow-hidden">
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2 text-cream">
            <div className="flex items-center gap-2 text-xs font-mono font-bold">
              <Monitor className="h-4 w-4 text-live" />
              <span>LIVE BROWSER PREVIEW</span>
            </div>
            {scrapeJob.isCaptchaDetected && (
              <div className="flex items-center gap-1 font-mono text-[10px] text-warn font-bold animate-bounce">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>SECURITY CHECK DETECTED — CLICK PREVIEW TO SOLVE</span>
              </div>
            )}
          </div>

          <div className="relative flex flex-1 items-center justify-center bg-black/60 rounded-lg overflow-hidden border border-white/5">
            {!scrapeJob.screencastFrame ? (
              <div className="text-center text-navy-faint font-mono text-xs">
                Browser preview inactive. Start finding leads to watch live web searching.
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                className="max-h-full max-w-full cursor-crosshair object-contain"
                title="Click anywhere to solve security challenges directly"
              />
            )}
          </div>
        </div>
      </div>

      {/* Abort Confirmation Modal */}
      {isAbortModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 backdrop-blur-sm transition-opacity">
          <div className="w-[400px] overflow-hidden rounded-xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-warn/10 p-6 flex flex-col items-center text-center border-b border-warn/20">
              <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-4 text-warn">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-navy mb-2">Abort Current Process?</h3>
              <p className="text-sm text-navy-dim leading-relaxed">
                Are you sure you want to abort the current {scrapeJob.phase === 'scraping' ? 'Scraping' : 'Deep Scan'} process? This will immediately halt all background workers and network requests. Data already saved will be kept.
              </p>
            </div>
            <div className="flex gap-3 p-5 bg-cream/30">
              <button
                onClick={() => setIsAbortModalOpen(false)}
                className="flex-1 rounded-lg border border-border bg-white py-2.5 text-sm font-semibold text-navy hover:bg-cream-2 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmAbort}
                className="flex-1 rounded-lg bg-warn py-2.5 text-sm font-bold text-white shadow-md hover:bg-warn/90 transition-colors"
              >
                Yes, Abort
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
