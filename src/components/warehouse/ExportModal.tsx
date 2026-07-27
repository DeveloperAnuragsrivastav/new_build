import React, { useState } from 'react';
import { FileSpreadsheet, X, Check, Filter, Layers, Calendar, Columns, CheckSquare, Square, Mail } from 'lucide-react';

export interface ExportOptions {
  dateFilter: 'all' | 'today' | 'week';
  industryFilter: string;
  emailFilter: 'all' | 'with_email' | 'without_email';
  categorizeBy: 'none' | 'industry' | 'date';
  selectedColumns: string[];
  exportOnlySelected: boolean;
}

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmExport: (options: ExportOptions) => void;
  totalLeadsCount: number;
  selectedLeadsCount: number;
  industries: string[];
  currentDateFilter: 'all' | 'today' | 'week';
  currentIndustryFilter: string;
  isExporting: boolean;
}

const ALL_COLUMNS = [
  { id: 'email', label: 'Email Address ⭐' },
  { id: 'company_name', label: 'Company Name' },
  { id: 'name', label: 'Contact Name' },
  { id: 'contact', label: 'Phone / Contact' },
  { id: 'website', label: 'Website URL' },
  { id: 'industry', label: 'Industry Sector' },
  { id: 'source_query', label: 'Source Search Query' },
  { id: 'date_collected', label: 'Date Collected' },
  { id: 'submitted_by_user', label: 'Submitted By' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  onConfirmExport,
  totalLeadsCount,
  selectedLeadsCount,
  industries,
  currentDateFilter,
  currentIndustryFilter,
  isExporting,
}) => {
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week'>(currentDateFilter || 'all');
  const [industryFilter, setIndustryFilter] = useState<string>(currentIndustryFilter || '');
  const [emailFilter, setEmailFilter] = useState<'all' | 'with_email' | 'without_email'>('with_email');
  const [categorizeBy, setCategorizeBy] = useState<'none' | 'industry' | 'date'>('none');
  const [exportOnlySelected, setExportOnlySelected] = useState<boolean>(selectedLeadsCount > 0);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([
    'email',
    'company_name',
    'name',
    'contact',
    'website',
    'industry',
    'date_collected',
  ]);

  if (!isOpen) return null;

  const toggleColumn = (colId: string) => {
    if (selectedColumns.includes(colId)) {
      if (selectedColumns.length > 1) {
        setSelectedColumns(selectedColumns.filter((c) => c !== colId));
      }
    } else {
      setSelectedColumns([...selectedColumns, colId]);
    }
  };

  const selectAllColumns = () => {
    setSelectedColumns(ALL_COLUMNS.map((c) => c.id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirmExport({
      dateFilter,
      industryFilter,
      emailFilter,
      categorizeBy,
      selectedColumns,
      exportOnlySelected,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 backdrop-blur-sm p-4 animate-fade-in select-none">
      <div className="w-full max-w-xl rounded-2xl border border-border bg-white shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-cream/50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy text-gold shadow-sm">
              <FileSpreadsheet className="h-5 w-5 text-gold" />
            </div>
            <div>
              <h3 className="text-base font-bold text-navy">Export Leads to Excel</h3>
              <p className="text-xs text-navy-dim">Customize date range, grouping tabs, and data columns</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isExporting}
            className="rounded-lg p-1.5 text-navy-faint hover:bg-cream hover:text-navy transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Form Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Section 1: Email Filter (Primary Target) */}
          <div className="space-y-2 rounded-xl border border-live/30 bg-live/5 p-3">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-live font-mono">
              <Mail className="h-4 w-4 text-live" />
              <span>1. Target Filter — Email Status ⭐</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'with_email', label: '✉️ Email Found Only', desc: 'Verified contacts only' },
                { id: 'all', label: '🌐 All Leads', desc: 'With or without email' },
                { id: 'without_email', label: '🔍 Needs Email', desc: 'No email found yet' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setEmailFilter(item.id as any)}
                  className={`flex flex-col text-left rounded-lg border p-2.5 transition-all ${
                    emailFilter === item.id
                      ? 'border-live bg-live/15 text-navy font-bold shadow-xs'
                      : 'border-border bg-white text-navy-dim hover:bg-cream/50'
                  }`}
                >
                  <span className="text-xs font-bold text-navy">{item.label}</span>
                  <span className="text-[10px] text-navy-dim mt-0.5">{item.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Section 2: Date Range Scope */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy-dim font-mono">
              <Calendar className="h-3.5 w-3.5 text-gold-deep" />
              <span>2. Select Date Range</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'today', label: 'Collected Today' },
                { id: 'week', label: 'Past 7 Days' },
                { id: 'all', label: 'All Time Leads' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDateFilter(item.id as any)}
                  className={`rounded-lg border p-2.5 text-xs font-semibold transition-all ${
                    dateFilter === item.id
                      ? 'border-gold bg-gold/10 text-navy font-bold shadow-xs'
                      : 'border-border bg-cream/20 text-navy-dim hover:bg-cream/50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Section 3: Industry Filter */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy-dim font-mono">
              <Filter className="h-3.5 w-3.5 text-gold-deep" />
              <span>3. Filter by Industry</span>
            </label>
            <select
              value={industryFilter}
              onChange={(e) => setIndustryFilter(e.target.value)}
              className="w-full rounded-lg border border-border bg-cream/30 p-2.5 text-xs font-medium text-navy focus:border-gold focus:outline-none"
            >
              <option value="">All Industries (Entire Database)</option>
              {industries.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>
          </div>

          {/* Section 4: Excel Tab Categorization / Classification */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy-dim font-mono">
              <Layers className="h-3.5 w-3.5 text-gold-deep" />
              <span>4. Categorize into Excel Worksheets (Tabs)</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { id: 'none', label: 'Single Sheet', desc: 'All in 1 worksheet' },
                { id: 'industry', label: 'By Industry', desc: 'Separate tab per industry' },
                { id: 'date', label: 'By Date', desc: 'Separate tab per date' },
              ].map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setCategorizeBy(mode.id as any)}
                  className={`flex flex-col text-left rounded-lg border p-3 transition-all ${
                    categorizeBy === mode.id
                      ? 'border-navy bg-navy/5 text-navy font-bold shadow-xs'
                      : 'border-border bg-cream/20 text-navy-dim hover:bg-cream/50'
                  }`}
                >
                  <span className="text-xs font-bold text-navy">{mode.label}</span>
                  <span className="text-[10px] text-navy-dim mt-0.5">{mode.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Section 5: Column Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy-dim font-mono">
                <Columns className="h-3.5 w-3.5 text-gold-deep" />
                <span>5. Select Columns to Include</span>
              </label>
              <button
                type="button"
                onClick={selectAllColumns}
                className="text-[11px] font-semibold text-gold-deep hover:underline"
              >
                Select All
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-cream/20 p-3">
              {ALL_COLUMNS.map((col) => {
                const isSelected = selectedColumns.includes(col.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => toggleColumn(col.id)}
                    className="flex items-center gap-2 text-xs text-navy hover:text-dark text-left"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-4 w-4 text-gold-deep shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-navy-faint shrink-0" />
                    )}
                    <span className={isSelected ? 'font-semibold text-navy' : 'text-navy-dim'}>
                      {col.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 5: Selected rows only checkbox */}
          {selectedLeadsCount > 0 && (
            <div className="rounded-lg border border-gold/30 bg-gold/10 p-3">
              <label className="flex items-center gap-2 text-xs font-bold text-navy cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportOnlySelected}
                  onChange={(e) => setExportOnlySelected(e.target.checked)}
                  className="rounded border-border text-gold focus:ring-gold"
                />
                <span>Export only selected {selectedLeadsCount} leads (override scope)</span>
              </label>
            </div>
          )}
        </form>

        {/* Modal Footer Actions */}
        <div className="flex items-center justify-between border-t border-border bg-cream/40 px-6 py-4">
          <span className="text-xs text-navy-dim font-mono">
            {exportOnlySelected ? `${selectedLeadsCount} selected leads` : `${totalLeadsCount} leads in database`}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold text-navy hover:bg-cream"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isExporting || selectedColumns.length === 0}
              className="flex items-center gap-2 rounded-xl bg-gold px-5 py-2 text-xs font-bold text-navy shadow-md hover:bg-gold-deep active:scale-95 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{isExporting ? 'Exporting...' : 'Export Excel (.xlsx)'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
