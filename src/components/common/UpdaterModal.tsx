import React, { useEffect, useState } from 'react';
import { check, Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { DownloadCloud, Info, X } from 'lucide-react';

export const UpdaterModal: React.FC = () => {
  const [update, setUpdate] = useState<Update | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [progress, setProgress] = useState<{ downloaded: number; contentLength?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    async function checkForUpdates() {
      try {
        const _update = await check();
        if (_update?.available) {
          setUpdate(_update);
        }
      } catch (err) {
        console.error('Update check failed', err);
      }
    }
    
    // Check for updates 5 seconds after startup
    const timer = setTimeout(checkForUpdates, 5000);
    return () => clearTimeout(timer);
  }, []);

  const handleUpdate = async () => {
    if (!update) return;
    
    setIsUpdating(true);
    setError(null);
    setProgress({ downloaded: 0 });

    try {
      let downloadedBytes = 0;
      await update.downloadAndInstall((event) => {
        switch (event.event) {
          case 'Started':
            setProgress({ downloaded: 0, contentLength: event.data.contentLength });
            break;
          case 'Progress':
            downloadedBytes += event.data.chunkLength;
            setProgress(p => p ? { ...p, downloaded: downloadedBytes } : p);
            break;
          case 'Finished':
            break;
        }
      });
      
      // Once finished, restart the app
      await relaunch();
    } catch (err: any) {
      console.error('Failed to install update', err);
      setError(err.toString());
      setIsUpdating(false);
    }
  };

  if (!update || dismissed) return null;

  const percent = progress && progress.contentLength 
    ? Math.round((progress.downloaded / progress.contentLength) * 100) 
    : 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-navy/10 bg-white shadow-2xl">
        <div className="relative border-b border-navy/10 bg-cream/50 p-6 pb-5 text-center">
          <button 
            onClick={() => setDismissed(true)}
            className="absolute top-4 right-4 text-navy-dim hover:text-navy"
            disabled={isUpdating}
          >
            <X size={20} />
          </button>
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-500">
            <DownloadCloud size={28} />
          </div>
          <h2 className="text-xl font-bold text-navy">Update Available!</h2>
          <p className="mt-1 text-sm text-navy-dim">
            Version {update.version} is now available.
          </p>
        </div>

        <div className="p-6">
          {update.body && (
            <div className="mb-6 rounded-lg bg-cream/30 p-4 text-sm text-navy-dim max-h-32 overflow-y-auto">
              <div className="flex items-center gap-2 mb-2 font-medium text-navy">
                <Info size={16} /> Release Notes
              </div>
              <div className="whitespace-pre-wrap font-mono text-xs leading-relaxed">
                {update.body}
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {isUpdating ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-navy">Downloading update...</span>
                <span className="text-navy-dim">{percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-navy/5">
                <div 
                  className="h-full rounded-full bg-blue-500 transition-all duration-300"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="text-center text-xs text-navy-dim">
                Please do not close the application. It will restart automatically.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <button
                onClick={handleUpdate}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white transition-colors hover:bg-blue-700 active:bg-blue-800"
              >
                Install Update & Restart
              </button>
              <button
                onClick={() => setDismissed(true)}
                className="w-full rounded-lg px-4 py-2 text-sm font-medium text-navy-dim transition-colors hover:bg-navy/5 hover:text-navy"
              >
                Remind Me Later
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
