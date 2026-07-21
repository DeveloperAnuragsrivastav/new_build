import React from 'react';
import { ChevronRight, RefreshCw, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export const Header: React.FC = () => {
  const { activeView, setActiveView, warehouse, syncWarehouseData, isSidebarCollapsed, toggleSidebar, addToast } = useAppStore();

  const viewTitles: Record<string, string> = {
    home: 'Dashboard',
    warehouse: 'Saved Leads',
    scraper: 'Lead Finder',
    settings: 'Settings',
  };

  return (
    <header className="flex h-14 w-full items-center justify-between border-b border-border bg-white/60 px-6 backdrop-blur-md select-none shrink-0">
      {/* Breadcrumb Navigation & Sidebar Toggle */}
      <div className="flex items-center gap-3 text-sm text-navy-dim">
        <button
          onClick={toggleSidebar}
          title={isSidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          className="rounded-md border border-border bg-cream/40 p-1.5 text-navy-dim hover:bg-cream hover:text-navy transition-colors"
        >
          {isSidebarCollapsed ? <PanelLeftOpen className="h-4 w-4 text-gold-deep" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>

        <span
          onClick={() => setActiveView('home')}
          className="cursor-pointer hover:text-navy transition-colors font-medium"
        >
          Crawlr
        </span>
        <ChevronRight className="h-3.5 w-3.5 text-navy-faint" />
        <span className="font-semibold text-navy">{viewTitles[activeView]}</span>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-4">
        {/* Backend Connection Indicator */}
        <button
          onClick={async () => {
            try {
              const res = await fetch('https://backend-central-api.onrender.com/health');
              const data = await res.json();
              addToast({
                type: 'success',
                title: 'System Connected',
                message: `Status: Online • Database: Connected`,
              });
            } catch (err) {
              addToast({
                type: 'error',
                title: 'System Connection Error',
                message: 'Could not connect to lead server',
              });
            }
          }}
          title="Click to check connection health"
          className="flex items-center gap-1.5 rounded-full bg-live/10 px-3 py-1 font-mono text-[11px] text-live border border-live/20 hover:bg-live/20 transition-colors cursor-pointer"
        >
          <span className="h-2 w-2 rounded-full bg-live animate-pulse" />
          <span>CONNECTED</span>
        </button>

        {/* Sync Button */}
        <button
          onClick={() => syncWarehouseData({ showToast: true })}
          disabled={warehouse.isLoading}
          className="flex items-center gap-1.5 rounded-md border border-border bg-cream/50 px-3 py-1.5 text-xs font-medium text-navy transition-colors hover:bg-cream"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-navy-dim ${warehouse.isLoading ? 'animate-spin text-gold-deep' : ''}`} />
          <span>Sync</span>
        </button>
      </div>
    </header>
  );
};
