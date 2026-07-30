import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
// @ts-ignore
import alarmSound from '@/alarm.mp3';
import { listen } from '@tauri-apps/api/event';
import { useAppStore } from '@/store/useAppStore';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { ToastContainer } from '@/components/common/Toast';
import { LoginView } from '@/views/LoginView';
import { SetupView } from '@/views/SetupView';
import { HomeView } from '@/views/HomeView';
import { WarehouseView } from '@/views/WarehouseView';
import { ScraperView } from '@/views/ScraperView';
import { Loader2 } from 'lucide-react';
import { UpdaterModal } from '@/components/common/UpdaterModal';

export const App: React.FC = () => {
  const [initializing, setInitializing] = useState(true);

  const {
    isLoggedIn,
    isSetupDone,
    activeView,
    setSession,
    setSetupDone,
    addScraperLog,
    updateScrapeProgress,
    setScreencastFrame,
    setCaptchaDetected,
    setScrapeStatus,
    setScrapePhase,
  } = useAppStore();

  useEffect(() => {
    async function init() {
      try {
        // 1. Check if first run setup is complete
        const setupDone = (await invoke('is_setup_done')) as boolean;
        setSetupDone(setupDone);

        if (setupDone) {
          // 2. Check cached session with re-verification
          const session = (await invoke('get_cached_session')) as any;
          if (session && session.logged_in) {
            setSession({
              token: session.session_token,
              userId: session.user_id,
              displayName: session.display_name || session.user_id,
            });
          }
        }
      } catch (err) {
        console.error('Initialization error:', err);
      } finally {
        setInitializing(false);
      }
    }

    init();
  }, []);

  // Register Tauri Real-Time Event Listeners
  useEffect(() => {
    let unlistens: Array<() => void> = [];

    async function setupListeners() {
      const uLog = await listen('scraper_log', (event: any) => {
        const msg = event.payload.message;
        addScraperLog(msg, event.payload.level);
        if (msg.includes("Hard Block")) {
            const audio = new Audio(alarmSound);
            audio.play().catch(e => console.error("Audio block:", e));
        }
      });

      const uProgress = await listen('scraper_progress', (event: any) => {
        updateScrapeProgress(
          event.payload.current_query,
          event.payload.total_queries,
          event.payload.leads_found
        );
      });

      const uCaptcha = await listen('captcha_detected', () => {
        setCaptchaDetected(true);
      });

      const uFrame = await listen('scraper_frame', (event: any) => {
        setScreencastFrame(
          event.payload.data,
          event.payload.device_width,
          event.payload.device_height
        );
      });

      const uFinished = await listen('scraper_finished', async () => {
        setScreencastFrame(null);
        setCaptchaDetected(false);

        // Transition to Phase 2: Email Finder
        const { currentQueries, excludedDomains } = useAppStore.getState().scrapeJob;

        try {
          await invoke('start_email_finder', {
            queries: currentQueries,
            excludedDomains: excludedDomains,
          });
        } catch (err) {
          console.error('Failed to start email finder:', err);
          setScrapeStatus('completed');
        }
      });

      const uEmailLog = await listen('email_finder_log', (event: any) => {
        addScraperLog(`[Deep Scan] ${event.payload.message}`, event.payload.level);
      });

      const uEmailProgress = await listen('email_finder_progress', (event: any) => {
        useAppStore.getState().updateEmailFinderProgress(
          event.payload.current,
          event.payload.total,
          event.payload.emails_found,
          event.payload.phones_found
        );
      });

      const uEmailFinished = await listen('email_finder_completed', () => {
        setScrapeStatus('completed');
      });

      unlistens = [uLog, uProgress, uCaptcha, uFrame, uFinished, uEmailLog, uEmailProgress, uEmailFinished];
    }

    setupListeners();

    return () => {
      unlistens.forEach((unlisten) => unlisten());
    };
  }, []);

  if (initializing) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-cream">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-gold-deep" />
          <p className="font-mono text-xs text-navy-dim">Loading Crawlr Premium Engine...</p>
        </div>
      </div>
    );
  }

  if (!isSetupDone) {
    return <SetupView />;
  }

  if (!isLoggedIn) {
    return <LoginView />;
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-cream text-navy select-none">
      {/* 260px Fixed Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* 56px Top Bar */}
        <Header />

        {/* View Router */}
        <main className="flex-1 overflow-hidden p-3 sm:p-4">
          {activeView === 'home' && <HomeView />}
          {activeView === 'warehouse' && <WarehouseView />}
          {activeView === 'scraper' && <ScraperView />}
        </main>
      </div>

      {/* Floating Toast Notification Layer */}
      <ToastContainer />

      {/* Auto-Updater Modal */}
      <UpdaterModal />
    </div>
  );
};
