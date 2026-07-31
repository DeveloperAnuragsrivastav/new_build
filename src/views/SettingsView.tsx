import React, { useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { Settings, Server, Shield, CheckCircle2, RefreshCw } from 'lucide-react';

export const SettingsView: React.FC = () => {
  const [apiUrl, setApiUrl] = useState<string>('https://backend-central-api.onrender.com');
  const [testing, setTesting] = useState<boolean>(false);
  const [healthStatus, setHealthStatus] = useState<{ status: string; database: string } | null>(null);

  const { addToast } = useAppStore();

  const handleTestHealth = async () => {
    setTesting(true);
    try {
      const res = await fetch(`${apiUrl}/health`);
      const data = await res.json();
      setHealthStatus(data);
      addToast({
        type: 'success',
        title: 'Central API Healthy',
        message: `Database: ${data.database}`,
      });
    } catch (err) {
      console.error('Health test failed:', err);
      setHealthStatus({ status: 'unreachable', database: 'disconnected' });
      addToast({
        type: 'error',
        title: 'Connection Failed',
        message: `Cannot reach API at ${apiUrl}`,
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      {/* Central API Configuration */}
      <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2 text-base font-bold text-navy">
          <Server className="h-5 w-5 text-gold-deep" />
          <span>Server & Connection Settings</span>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-navy-dim mb-1 font-mono">
              Server Address
            </label>
            <input
              type="text"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              className="w-full max-w-md rounded-lg border border-border bg-cream/30 p-2.5 font-mono text-xs text-navy focus:border-gold focus:outline-none"
            />
          </div>

          <button
            onClick={handleTestHealth}
            disabled={testing}
            className="flex items-center gap-2 rounded-lg bg-navy px-4 py-2 text-xs font-bold text-cream hover:bg-dark disabled:opacity-50"
          >
            {testing ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-gold" /> : <CheckCircle2 className="h-3.5 w-3.5 text-gold" />}
            <span>Check Connection Status</span>
          </button>

          {healthStatus && (
            <div className="mt-2 rounded-md bg-cream/40 p-3 font-mono text-xs border border-border">
              <p>Status: <strong className="text-live uppercase">{healthStatus.status}</strong></p>
              <p>Database: <strong className="text-navy uppercase">{healthStatus.database}</strong></p>
            </div>
          )}
        </div>
      </div>

      {/* Anti-Detect Evasion Info */}
      <div className="rounded-xl border border-border bg-white p-6 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-base font-bold text-navy">
          <Shield className="h-5 w-5 text-live" />
          <span>Smart Block Prevention</span>
        </div>
        <p className="text-xs text-navy-dim leading-relaxed">
          Crawlr includes built-in smart evasion technology. It automatically protects your connection, rotates search patterns, and prevents IP blocks while collecting business leads.
        </p>
        <div className="rounded-md bg-dark p-3 font-mono text-xs text-cream">
          Proxy list file: <span className="text-gold">proxies.txt</span> (format: IP:Port:Username:Password)
        </div>
      </div>
    </div>
  );
};
