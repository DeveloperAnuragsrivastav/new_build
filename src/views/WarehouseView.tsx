import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useAppStore, LeadItem } from '@/store/useAppStore';
import { LeadsTabulatorTable } from '@/components/warehouse/LeadsTabulatorTable';
import { ExportModal, ExportOptions } from '@/components/warehouse/ExportModal';
import { Download, Search, Filter, RefreshCw, CheckCircle2, FileSpreadsheet, Trash2, AlertTriangle, HelpCircle } from 'lucide-react';

export const WarehouseView: React.FC = () => {
  const { warehouse, setWarehouseFilters, syncWarehouseData, clearWarehouseLeads, deleteSingleLead, addToast } = useAppStore();
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [clearScope, setClearScope] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    syncWarehouseData();
  }, [warehouse.filters.date, warehouse.filters.industry, warehouse.filters.sourceQuery]);

  // Debounced search trigger
  useEffect(() => {
    const timer = setTimeout(() => {
      syncWarehouseData();
    }, 300);
    return () => clearTimeout(timer);
  }, [warehouse.filters.search]);

  // Custom Export Handler from Modal
  const handleConfirmCustomExport = async (options: ExportOptions) => {
    setExporting(true);
    setIsExportModalOpen(false);

    try {
      const selectedIds = options.exportOnlySelected ? warehouse.selectedIds : null;

      const filePath = (await invoke('export_leads', {
        filter: options.dateFilter,
        industry: options.industryFilter || null,
        search: warehouse.filters.search || null,
        sourceQuery: warehouse.filters.sourceQuery || null,
        emailFilter: options.emailFilter || null,
        categorizeBy: options.categorizeBy,
        columns: options.selectedColumns,
        selectedIds: selectedIds && selectedIds.length > 0 ? selectedIds : null,
      })) as string;

      setExportSuccess(true);
      addToast({
        type: 'success',
        title: 'Custom Excel Export Complete 🎉',
        message: `Saved customized Excel file to Downloads!`,
      });

      setTimeout(() => setExportSuccess(false), 3000);
    } catch (err: any) {
      console.error('Export error:', err);
      addToast({
        type: 'error',
        title: 'Export Failed',
        message: typeof err === 'string' ? err : 'Failed to generate Excel file',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmClear = async () => {
    setIsClearing(true);
    try {
      await clearWarehouseLeads(clearScope);
      setIsClearModalOpen(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="flex flex-col h-full space-y-3 overflow-hidden">
      {/* Filter Bar & Export CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-3 sm:p-3.5 shadow-sm shrink-0">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Free text search */}
          <div className="relative w-56">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-navy-faint" />
            <input
              type="text"
              placeholder="Search company, email..."
              value={warehouse.filters.search}
              onChange={(e) => setWarehouseFilters({ search: e.target.value })}
              className="w-full rounded-lg border border-border bg-cream/30 pl-9 pr-3 py-2 text-xs text-navy placeholder:text-navy-faint focus:border-gold focus:outline-none"
            />
          </div>

          {/* Date range filter */}
          <select
            value={warehouse.filters.date}
            onChange={(e) => setWarehouseFilters({ date: e.target.value as any })}
            className="rounded-lg border border-border bg-cream/30 px-3 py-2 text-xs font-medium text-navy focus:border-gold focus:outline-none"
          >
            <option value="all">📅 All Dates</option>
            <option value="today">Collected Today</option>
            <option value="week">Past 7 Days</option>
          </select>

          {/* Industry dropdown */}
          <select
            value={warehouse.filters.industry}
            onChange={(e) => setWarehouseFilters({ industry: e.target.value })}
            className="rounded-lg border border-border bg-cream/30 px-3 py-2 text-xs font-medium text-navy focus:border-gold focus:outline-none max-w-[160px] truncate"
          >
            <option value="">🏢 All Industries</option>
            {warehouse.industries.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </select>

          {/* Source Query dropdown (Target Filter feature) */}
          <select
            value={warehouse.filters.sourceQuery}
            onChange={(e) => setWarehouseFilters({ sourceQuery: e.target.value })}
            className="rounded-lg border border-border bg-cream/30 px-3 py-2 text-xs font-medium text-navy focus:border-gold focus:outline-none max-w-[180px] truncate"
          >
            <option value="">🔍 All Search Queries</option>
            {warehouse.sourceQueries.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>

          {/* Refresh button */}
          <button
            onClick={() => syncWarehouseData({ showToast: true })}
            title="Reload leads"
            className="rounded-lg border border-border bg-cream/30 p-2 text-navy-dim hover:bg-cream hover:text-navy transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${warehouse.isLoading ? 'animate-spin text-gold-deep' : ''}`} />
          </button>
        </div>

        {/* Export CTA & Clear Data CTA */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsClearModalOpen(true)}
            disabled={warehouse.leads.length === 0}
            title="Permanently clear saved data"
            className="flex h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-600 shadow-xs transition-all hover:bg-red-100 disabled:opacity-30"
          >
            <Trash2 className="h-4 w-4" />
            <span className="hidden sm:inline">Clear Data</span>
          </button>

          <button
            onClick={() => setIsExportModalOpen(true)}
            disabled={exporting || warehouse.leads.length === 0}
            className="flex h-10 items-center gap-2 rounded-xl bg-gold px-5 text-xs font-bold text-navy shadow-md transition-all hover:bg-gold-deep active:scale-95 disabled:opacity-50"
          >
            {exportSuccess ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-navy" />
                <span>Exported Successfully!</span>
              </>
            ) : exporting ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin text-navy" />
                <span>Generating Excel...</span>
              </>
            ) : (
              <>
                <FileSpreadsheet className="h-4 w-4" />
                <span>Export Custom Excel ({warehouse.leads.length})</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Selected Rows Action Bar */}
      {warehouse.selectedIds.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-gold/30 bg-gold-light p-3 text-xs font-medium text-navy shadow-sm animate-fade-in shrink-0">
          <span>
            <strong className="font-mono">{warehouse.selectedIds.length}</strong> leads selected
          </span>
          <button
            onClick={() => setIsExportModalOpen(true)}
            className="flex items-center gap-1.5 rounded-md bg-navy px-3 py-1.5 font-bold text-cream hover:bg-dark"
          >
            <Download className="h-3.5 w-3.5 text-gold" />
            <span>Export Selected ({warehouse.selectedIds.length})</span>
          </button>
        </div>
      )}

      {/* Tabulator.js Data Grid Container */}
      <div className="flex-1 min-h-0 w-full">
        <LeadsTabulatorTable
          leads={warehouse.leads}
          onExportSelected={() => setIsExportModalOpen(true)}
          onDeleteLead={(leadId) => deleteSingleLead(leadId)}
        />
      </div>

      {/* Customized Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        onConfirmExport={handleConfirmCustomExport}
        totalLeadsCount={warehouse.leads.length}
        selectedLeadsCount={warehouse.selectedIds.length}
        industries={warehouse.industries}
        currentDateFilter={warehouse.filters.date}
        currentIndustryFilter={warehouse.filters.industry}
        isExporting={exporting}
      />

      {/* Instant Clear Data Modal */}
      {isClearModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-red-50 border-b border-red-100 p-5 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center text-red-600 mb-3">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <h3 className="text-base font-bold text-navy">Clear Saved Lead Data</h3>
              <p className="text-xs text-navy-dim mt-1">
                This will <strong className="text-red-600">permanently and instantly delete</strong> your saved leads from the database. This action cannot be undone.
              </p>
            </div>

            <div className="p-5 space-y-4">
              <label className="block text-xs font-bold uppercase tracking-wider text-navy-dim font-mono">
                Select Scope to Delete:
              </label>

              <div className="space-y-2">
                {[
                  { id: 'all', label: '🗑️ Delete ALL My Leads', desc: 'Wipe your entire private lead workspace' },
                  { id: 'today', label: '📅 Delete Today\'s Leads Only', desc: 'Remove leads collected today' },
                  { id: '7d', label: '⏳ Delete Leads Older Than 7 Days', desc: 'Clean up older historical data' },
                  { id: '30d', label: '🗓️ Delete Leads Older Than 30 Days', desc: 'Clean up data older than 1 month' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setClearScope(item.id as any)}
                    className={`w-full flex flex-col text-left rounded-xl border p-3 transition-all ${
                      clearScope === item.id
                        ? 'border-red-500 bg-red-50/70 text-navy font-bold shadow-xs'
                        : 'border-border bg-cream/20 text-navy-dim hover:bg-cream/50'
                    }`}
                  >
                    <span className="text-xs font-bold text-navy">{item.label}</span>
                    <span className="text-[10px] text-navy-dim mt-0.5">{item.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border bg-cream/40 px-5 py-4">
              <button
                type="button"
                onClick={() => setIsClearModalOpen(false)}
                disabled={isClearing}
                className="rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold text-navy hover:bg-cream"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClear}
                disabled={isClearing}
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-red-700 active:scale-95 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{isClearing ? 'Deleting...' : 'Yes, Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
