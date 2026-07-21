import React from 'react';
import { MetricStrip } from '@/components/layout/MetricStrip';
import { useAppStore } from '@/store/useAppStore';
import { Database, Zap, Settings, ArrowRight, ShieldCheck } from 'lucide-react';

export const HomeView: React.FC = () => {
  const { setActiveView, warehouse, scrapeJob } = useAppStore();

  return (
    <div className="space-y-6">
      {/* Hero Welcome Banner */}
      <div className="rounded-2xl border border-border bg-gradient-to-br from-navy via-navy to-dark p-6 text-cream shadow-md">
        <div className="flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-3 py-1 text-xs font-semibold text-gold border border-gold/30">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>PRO LEAD FINDER</span>
            </div>
            <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-white">
              Crawlr Business Lead Finder
            </h2>
            <p className="mt-1 text-sm text-navy-faint max-w-xl">
              Find verified business emails, contacts, and company details in seconds. Search target industries and export directly to Excel.
            </p>
          </div>

          <button
            onClick={() => setActiveView('scraper')}
            className="flex items-center gap-2 rounded-xl bg-gold px-5 py-3 font-bold text-navy shadow-lg transition-all hover:bg-gold-deep active:scale-95 shrink-0"
          >
            <Zap className="h-4 w-4 fill-navy" />
            <span>Find Leads Now</span>
          </button>
        </div>
      </div>

      {/* KPI Metric Strip */}
      <MetricStrip />

      {/* Quick Action Navigation Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div
          onClick={() => setActiveView('warehouse')}
          className="group cursor-pointer rounded-xl border border-border bg-white p-5 shadow-sm transition-all hover:border-gold hover:shadow-md"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy group-hover:bg-gold group-hover:text-navy transition-colors">
            <Database className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-base font-bold text-navy flex items-center justify-between">
            Saved Leads
            <ArrowRight className="h-4 w-4 text-navy-faint group-hover:translate-x-1 transition-transform" />
          </h3>
          <p className="mt-1 text-xs text-navy-dim">
            View, search, and download your {warehouse.stats.totalLeads.toLocaleString()} saved business leads.
          </p>
        </div>

        <div
          onClick={() => setActiveView('scraper')}
          className="group cursor-pointer rounded-xl border border-border bg-white p-5 shadow-sm transition-all hover:border-gold hover:shadow-md"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy group-hover:bg-gold group-hover:text-navy transition-colors">
            <Zap className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-base font-bold text-navy flex items-center justify-between">
            Lead Finder
            <ArrowRight className="h-4 w-4 text-navy-faint group-hover:translate-x-1 transition-transform" />
          </h3>
          <p className="mt-1 text-xs text-navy-dim">
            Run searches across targeted locations and industries to collect verified contacts.
          </p>
        </div>

        <div
          onClick={() => setActiveView('settings')}
          className="group cursor-pointer rounded-xl border border-border bg-white p-5 shadow-sm transition-all hover:border-gold hover:shadow-md"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy group-hover:bg-gold group-hover:text-navy transition-colors">
            <Settings className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-base font-bold text-navy flex items-center justify-between">
            App Settings
            <ArrowRight className="h-4 w-4 text-navy-faint group-hover:translate-x-1 transition-transform" />
          </h3>
          <p className="mt-1 text-xs text-navy-dim">
            Configure search preferences, download formats, and account options.
          </p>
        </div>
      </div>
    </div>
  );
};
