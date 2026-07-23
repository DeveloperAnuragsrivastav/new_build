import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Database, Zap, LogOut, Activity, Home, HelpCircle, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export const Sidebar: React.FC = () => {
  const { activeView, setActiveView, scrapeJob, userId, displayName, logout, isSidebarCollapsed } = useAppStore();
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const navItems = [
    { id: 'home', label: 'Dashboard', icon: Home },
    { id: 'warehouse', label: 'Saved Leads', icon: Database },
    { id: 'scraper', label: 'Lead Finder', icon: Zap },
  ] as const;

  const openHelp = () => {
    setIsHelpOpen(true);
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data === 'closeHelpModal') {
        setIsHelpOpen(false);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const isScraperActive = scrapeJob.status === 'running' || scrapeJob.status === 'paused';

  return (
    <motion.aside
      initial={false}
      animate={{ width: isSidebarCollapsed ? 68 : 260 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28 }}
      className="flex h-screen flex-col justify-between border-r border-border bg-cream p-3 select-none shrink-0 overflow-hidden"
    >
      <div>
        {/* Logo Branding */}
        <div className={`flex items-center ${isSidebarCollapsed ? 'justify-center' : 'gap-3 px-2'} py-4`}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy text-gold shadow-sm">
            <Zap className="h-5 w-5 fill-gold" />
          </div>
          {!isSidebarCollapsed && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="truncate"
            >
              <h1 className="font-bold text-lg leading-tight tracking-tight text-navy">Crawlr</h1>
              <span className="font-mono text-[10px] uppercase tracking-widest text-navy-dim">LEAD FINDER PRO</span>
            </motion.div>
          )}
        </div>

        {/* Navigation List */}
        <nav className="mt-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;

            return (
              <button
                key={item.id}
                onClick={() => setActiveView(item.id)}
                title={isSidebarCollapsed ? item.label : undefined}
                className={`group relative flex w-full items-center ${
                  isSidebarCollapsed ? 'justify-center px-0 py-3' : 'gap-3 px-3 py-2.5'
                } rounded-md text-sm font-medium transition-colors ${
                  isActive ? 'bg-cream-2 text-navy' : 'text-navy-dim hover:bg-cream-2/50 hover:text-navy'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="sidebar-active-indicator"
                    className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r-full bg-gold"
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                  />
                )}
                <Icon className={`h-4 w-4 shrink-0 transition-colors ${isActive ? 'text-gold-deep' : 'text-navy-dim group-hover:text-navy'}`} />
                {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}

          {/* Help Button */}
          <button
            onClick={openHelp}
            title={isSidebarCollapsed ? 'Help & Guide' : undefined}
            className={`group relative flex w-full items-center ${
              isSidebarCollapsed ? 'justify-center px-0 py-3' : 'gap-3 px-3 py-2.5'
            } rounded-md text-sm font-medium transition-colors text-navy-dim hover:bg-cream-2/50 hover:text-navy mt-4`}
          >
            <HelpCircle className="h-4 w-4 shrink-0 transition-colors text-navy-dim group-hover:text-navy" />
            {!isSidebarCollapsed && <span className="truncate">Help & Guide</span>}
          </button>
        </nav>
      </div>

      <div>
        {/* Zeigarnik Effect Anchor: Live Scrape Chip */}
        {isScraperActive && (
          <div
            onClick={() => setActiveView('scraper')}
            title="Lead Search Active"
            className={`mb-3 flex cursor-pointer items-center ${
              isSidebarCollapsed ? 'justify-center p-2.5' : 'justify-between p-3'
            } rounded-lg border border-live/30 bg-live/10 transition-transform hover:scale-[1.02]`}
          >
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-live opacity-75"></span>
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-live"></span>
              </span>
              {!isSidebarCollapsed && (
                <div className="truncate">
                  <p className="text-xs font-semibold text-navy">Finding Leads...</p>
                  <p className="font-mono text-[10px] text-navy-dim truncate">
                    {scrapeJob.leadsFound} leads found
                  </p>
                </div>
              )}
            </div>
            {!isSidebarCollapsed && <Activity className="h-4 w-4 text-live animate-pulse shrink-0" />}
          </div>
        )}

        {/* User Footer Profile */}
        <div
          className={`flex items-center ${
            isSidebarCollapsed ? 'justify-center p-2' : 'justify-between p-3'
          } rounded-lg border border-border bg-white shadow-sm`}
        >
          <div className="flex items-center gap-3 overflow-hidden">
            <div
              title={displayName || userId || 'Admin User'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-cream"
            >
              {(displayName || userId || 'U').charAt(0).toUpperCase()}
            </div>
            {!isSidebarCollapsed && (
              <div className="truncate">
                <p className="truncate text-xs font-semibold text-navy">{displayName || userId || 'Admin User'}</p>
                <p className="font-mono text-[10px] text-navy-dim truncate">{userId || 'admin'}</p>
              </div>
            )}
          </div>
          {!isSidebarCollapsed && (
            <button
              onClick={logout}
              title="Logout"
              className="rounded p-1 text-navy-faint hover:bg-cream hover:text-warn transition-colors shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Help Modal Overlay */}
      {isHelpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/80 p-4 backdrop-blur-sm transition-opacity">
          <div className="relative h-[90vh] w-[95vw] max-w-6xl overflow-hidden rounded-2xl bg-cream shadow-2xl animate-in fade-in zoom-in-95 duration-200 flex flex-col">
            <div className="flex items-center justify-between bg-navy px-4 py-3 text-white shrink-0">
              <div className="flex items-center gap-2 font-bold">
                <HelpCircle className="h-5 w-5 text-gold" />
                <span>Crawlr Guide</span>
              </div>
              <button
                onClick={() => setIsHelpOpen(false)}
                className="rounded-full bg-white/10 p-1.5 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden bg-white">
              <iframe
                src="/help.html"
                className="h-full w-full border-none"
                title="Help Guide"
              />
            </div>
          </div>
        </div>
      )}
    </motion.aside>
  );
};
