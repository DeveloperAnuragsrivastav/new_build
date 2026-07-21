import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useAppStore, LeadItem } from '@/store/useAppStore';
import { LeadsTabulatorTable } from '@/components/warehouse/LeadsTabulatorTable';
import { ExportModal, ExportOptions } from '@/components/warehouse/ExportModal';
import { Download, Search, Filter, RefreshCw, CheckCircle2, FileSpreadsheet } from 'lucide-react';

export const WarehouseView: React.FC = () => {
  const { warehouse, setWarehouseFilters, syncWarehouseData, addToast } = useAppStore();
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  useEffect(() => {
    syncWarehouseData();
  }, [warehouse.filters.date, warehouse.filters.industry]);

  // Debounced search trigger
  useEffect(() => {
    const timer = setTimeout(() => {
      syncWarehouseData();
    }, 300);
    return () => clearTimeout(timer);
  }, [warehouse.filters.search, warehouse.filters.sourceQuery]);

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

  return (
    <div className="flex flex-col h-full space-y-3 overflow-hidden">
      {/* Filter Bar & Export CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-3 sm:p-3.5 shadow-sm shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Free text search */}
          <div className="relative w-64">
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
            <option value="all">All Dates</option>
            <option value="today">Collected Today</option>
            <option value="week">Past 7 Days</option>
          </select>

          {/* Industry dropdown */}
          <select
            value={warehouse.filters.industry}
            onChange={(e) => setWarehouseFilters({ industry: e.target.value })}
            className="rounded-lg border border-border bg-cream/30 px-3 py-2 text-xs font-medium text-navy focus:border-gold focus:outline-none"
          >
            <option value="">All Industries</option>
            {warehouse.industries.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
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

        {/* Export CTA -> Triggers Custom Export Modal */}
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
    </div>
  );
};
