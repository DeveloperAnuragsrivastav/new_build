import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useAppStore } from '@/store/useAppStore';
import { Download, Loader2, CheckCircle, ShieldCheck } from 'lucide-react';

export const SetupView: React.FC = () => {
  const [downloading, setDownloading] = useState(false);
  const [progressStatus, setProgressStatus] = useState<string>(
    'To start collecting business leads, Crawlr requires a one-time search engine component download.'
  );
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  const { setSetupDone } = useAppStore();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    async function setupListener() {
      unlisten = await listen('download_progress', (event: any) => {
        if (event.payload?.status) {
          setProgressStatus(event.payload.status);
        }
        if (typeof event.payload?.percent === 'number') {
          setProgressPercent(event.payload.percent);
        }
      });
    }
    setupListener();
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleStartSetup = async () => {
    setDownloading(true);
    setError(null);
    setProgressPercent(0);
    setProgressStatus('Initializing engine download...');

    try {
      await invoke('download_chromium');
      setProgressPercent(100);
      setSetupDone(true);
    } catch (err: any) {
      console.error('Download engine error:', err);
      setError(typeof err === 'string' ? err : err.message || 'Download failed. Please check internet connection.');
      setDownloading(false);
    }
  };

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-cream p-6 select-none">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-navy text-gold shadow-md">
          <ShieldCheck className="h-8 w-8 text-gold" />
        </div>

        <h2 className="text-2xl font-extrabold text-navy">Welcome to Crawlr</h2>
        <p className="mt-1 font-mono text-xs font-semibold uppercase tracking-wider text-gold-deep">
          ONE-TIME APP SETUP
        </p>

        <p className="mt-3 text-sm text-navy-dim leading-relaxed">{progressStatus}</p>

        {downloading && (
          <div className="mt-6 space-y-3">
            <div className="h-3 w-full overflow-hidden rounded-full bg-cream-2 border border-border relative">
              <div
                className="h-full bg-gold transition-all duration-300 rounded-full"
                style={{ width: `${Math.min(100, Math.max(progressPercent, 4))}%` }}
              />
            </div>
            <p className="font-mono text-xs text-navy font-bold">
              {progressPercent > 0 ? `${Math.round(progressPercent)}% Completed` : 'Starting download...'}
            </p>
          </div>
        )}

        {error && (
          <div className="mt-6 rounded-lg border border-warn/30 bg-warn/10 p-3 text-xs text-warn font-medium">
            {error}
          </div>
        )}

        <button
          onClick={handleStartSetup}
          disabled={downloading}
          className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gold py-3.5 text-sm font-bold text-navy shadow-md transition-all hover:bg-gold-deep active:scale-95 disabled:opacity-50"
        >
          {downloading ? (
            <>
              <Loader2 className="h-4.5 w-4.5 animate-spin text-navy" />
              <span>Downloading Search Engine...</span>
            </>
          ) : (
            <>
              <CheckCircle className="h-4.5 w-4.5" />
              <span>Complete Setup & Download Engine</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
