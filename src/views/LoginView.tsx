import React, { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useAppStore } from '@/store/useAppStore';
import { Zap, ShieldCheck, ArrowRight, Loader2 } from 'lucide-react';

export const LoginView: React.FC = () => {
  const [userIdInput, setUserIdInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { setSession, addToast } = useAppStore();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userIdInput.trim()) return;

    setLoading(true);
    setError(null);

    try {
      const res = (await invoke('login', { userId: userIdInput.trim() })) as any;

      if (res.valid) {
        setSession({
          token: res.session_token,
          userId: res.user_id,
          displayName: res.display_name,
        });
        addToast({
          type: 'success',
          title: 'Welcome Back',
          message: `Authenticated as ${res.display_name || res.user_id}`,
        });
      } else {
        throw new Error(res.error || 'Invalid User ID');
      }
    } catch (err: any) {
      console.error('Login error:', err);
      const msg = typeof err === 'string' ? err : err.message || 'Cannot connect to Central API';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-cream p-6 select-none">
      <div className="w-full max-w-md rounded-2xl border border-border bg-white p-8 shadow-lg">
        {/* Header */}
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-navy text-gold shadow-md">
            <Zap className="h-7 w-7 fill-gold" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-navy">Crawlr Premium</h1>
          <p className="mt-1 text-sm text-navy-dim">Enter your assigned User ID to access the dashboard</p>
        </div>

        {/* Form */}
        <form onSubmit={handleLogin} className="mt-8 space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-navy-dim mb-1.5 font-mono">
              User ID Access Key
            </label>
            <div className="relative">
              <input
                type="text"
                value={userIdInput}
                onChange={(e) => setUserIdInput(e.target.value)}
                placeholder="Enter your assigned User ID"
                disabled={loading}
                className="w-full rounded-lg border border-border bg-cream/30 px-4 py-3 text-sm font-medium text-navy placeholder:text-navy-faint focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20"
                autoFocus
              />
              <ShieldCheck className="absolute right-3.5 top-3.5 h-4 w-4 text-navy-faint" />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-warn/30 bg-warn/10 p-3 text-xs font-medium text-warn">
              {error}
            </div>
          )}

          {/* Von Restorff Gold Action Button */}
          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gold py-3 text-sm font-bold text-navy shadow-md transition-all hover:bg-gold-deep active:scale-[0.98] disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-navy" />
                <span>Authenticating...</span>
              </>
            ) : (
              <>
                <span>Access Dashboard</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-8 text-center text-[11px] text-navy-faint">
          Crawlr Engine v0.1.0 • Tauri 2.x • Central MySQL Backend
        </div>
      </div>
    </div>
  );
};
