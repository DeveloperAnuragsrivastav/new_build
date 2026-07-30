import React, { useEffect, useRef } from 'react';
import { TabulatorFull as Tabulator, ColumnDefinition } from 'tabulator-tables';
import { LeadItem, useAppStore } from '@/store/useAppStore';
import { MoreVertical, ExternalLink, Mail, Copy, Trash2 } from 'lucide-react';
import '@/styles/tabulator-theme.css';

interface Props {
  leads: LeadItem[];
  onExportSelected?: (selectedLeads: LeadItem[]) => void;
  onDeleteLead?: (leadId: number) => void;
}

export const LeadsTabulatorTable: React.FC<Props> = ({
  leads,
  onExportSelected,
  onDeleteLead,
}) => {
  const tableRef = useRef<HTMLDivElement>(null);
  const tabulatorInstance = useRef<Tabulator | null>(null);
  const { setSelectedIds, addToast } = useAppStore();

  useEffect(() => {
    if (!tableRef.current) return;

    const columns: ColumnDefinition[] = [
      {
        title: '',
        formatter: 'rowSelection',
        titleFormatter: 'rowSelection',
        hozAlign: 'center',
        headerSort: false,
        width: 40,
        frozen: true,
      },
      {
        title: 'Company',
        field: 'company_name',
        frozen: true,
        minWidth: 220,
        headerFilter: 'input',
        headerFilterPlaceholder: 'Filter company...',
        formatter: (cell) => {
          const row = cell.getRow().getData() as LeadItem;
          const website = row.website || '#';
          const name = row.company_name || row.website || 'Unknown Company';
          const domain = row.website ? row.website.replace(/^https?:\/\//, '').split('/')[0] : '';
          const faviconUrl = domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=32` : '';

          return `
            <div class="flex items-center gap-2.5 overflow-hidden">
              ${faviconUrl ? `<img src="${faviconUrl}" class="h-4 w-4 rounded shrink-0" alt="" onerror="this.style.display='none'" />` : ''}
              <a href="${website}" target="_blank" class="truncate font-semibold text-navy hover:text-gold-deep hover:underline flex items-center gap-1">
                ${name}
              </a>
            </div>
          `;
        },
      },
      {
        title: 'Contact',
        field: 'contact',
        minWidth: 150,
        headerFilter: 'input',
        headerFilterPlaceholder: 'Filter contact...',
        formatter: (cell) => {
          const val = cell.getValue();
          return val ? `<span class="font-mono text-xs text-navy">${val}</span>` : `<span class="text-navy-faint">-</span>`;
        },
      },
      {
        title: 'Status',
        field: 'status',
        hozAlign: 'center',
        width: 130,
        headerFilter: 'list',
        headerFilterParams: {
          values: {
            '': 'All Statuses',
            'VERIFIED': 'VERIFIED',
            'PHONE ONLY': 'PHONE ONLY',
            'PENDING': 'PENDING',
          },
        },
        mutatorData: (_val, data) => {
          const hasEmail = !!(data.email && data.email.trim() && data.email !== '-');
          const hasPhone = !!(data.contact && data.contact.trim() && data.contact !== '-');
          if (hasEmail) return 'VERIFIED';
          if (hasPhone) return 'PHONE ONLY';
          return 'PENDING';
        },
        formatter: (cell) => {
          const val = cell.getValue() || 'PENDING';
          let badgeClass = 'bg-gold/15 text-gold-deep border-gold/30';
          if (val === 'VERIFIED') {
            badgeClass = 'bg-live/10 text-live border-live/20';
          } else if (val === 'PHONE ONLY') {
            badgeClass = 'bg-blue-500/10 text-blue-600 border-blue-500/20';
          }
          return `<span class="inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold ${badgeClass}">${val}</span>`;
        },
      },
      {
        title: 'Industry',
        field: 'industry',
        minWidth: 160,
        headerFilter: 'input',
        formatter: (cell) => {
          const val = cell.getValue();
          return val ? `<span class="truncate text-xs text-navy-dim">${val}</span>` : `<span class="text-navy-faint">-</span>`;
        },
      },
      {
        title: 'Country',
        field: 'country',
        width: 120,
        headerFilter: 'input',
        formatter: (cell) => {
          const val = cell.getValue();
          return val ? `<span class="truncate text-xs text-navy-dim">${val}</span>` : `<span class="text-navy-faint">-</span>`;
        },
      },
      {
        title: 'Email',
        field: 'email',
        minWidth: 200,
        headerFilter: 'input',
        headerFilterPlaceholder: 'Filter email (e.g. gmail)...',
        formatter: (cell) => {
          const val = cell.getValue();
          return val
            ? `<a href="mailto:${val}" class="font-mono text-xs text-navy hover:text-gold-deep hover:underline truncate">${val}</a>`
            : `<span class="text-navy-faint">-</span>`;
        },
      },
      {
        title: 'Scraped Date',
        field: 'date_collected',
        width: 130,
        formatter: (cell) => {
          const val = cell.getValue();
          if (!val) return '<span class="text-navy-faint">-</span>';
          const d = new Date(val);
          return `<span class="font-mono text-xs text-navy-dim">${d.toLocaleDateString()}</span>`;
        },
      },
      {
        title: '',
        field: 'actions',
        width: 50,
        headerSort: false,
        hozAlign: 'center',
        formatter: () => {
          return `<button class="kebab-btn p-1 rounded hover:bg-cream-2 text-navy-faint hover:text-navy" aria-label="Row actions">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
          </button>`;
        },
        cellClick: (e, cell) => {
          e.stopPropagation();
          const rowData = cell.getRow().getData() as LeadItem;
          if (navigator.clipboard && rowData.email) {
            navigator.clipboard.writeText(rowData.email);
            addToast({ type: 'info', title: 'Email Copied', message: rowData.email });
          }
        },
      },
    ];

    tabulatorInstance.current = new Tabulator(tableRef.current, {
      data: leads,
      layout: 'fitDataFill', // Refinement #2: Predictable frozen column behavior
      height: '100%',
      placeholder: `
        <div class="flex flex-col items-center justify-center p-12 text-center text-navy-dim">
          <svg class="h-12 w-12 text-navy-faint mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <h3 class="font-mono text-sm font-bold text-navy">DATABASE_EMPTY</h3>
          <p class="mt-1 text-xs max-w-sm">No leads found in warehouse. Switch to Scraper Engine to extract fresh target data.</p>
        </div>
      `,
      columns: columns,
      pagination: true,
      paginationSize: 50,
      paginationSizeSelector: [25, 50, 100, 250],
      movableColumns: true,
      headerFilterLiveFilterDelay: 300, // Doherty threshold
      selectableRows: true,
      rowFormatter: (row) => {
        const data = row.getData() as LeadItem;
        if (data._isNew) {
          const el = row.getElement();
          el.style.transition = 'background-color 800ms ease';
          el.style.backgroundColor = 'var(--gold-light)';
          setTimeout(() => {
            el.style.backgroundColor = '';
          }, 800);
        }
      },
      rowContextMenu: [
        {
          label: '📋 Copy Website URL',
          action: (_, row) => {
            const data = row.getData() as LeadItem;
            if (data.website) {
              navigator.clipboard.writeText(data.website);
              addToast({ type: 'info', title: 'URL Copied', message: data.website });
            }
          },
        },
        {
          label: '✉️ Copy Email Address',
          action: (_, row) => {
            const data = row.getData() as LeadItem;
            if (data.email) {
              navigator.clipboard.writeText(data.email);
              addToast({ type: 'info', title: 'Email Copied', message: data.email });
            }
          },
        },
        {
          label: '📥 Export Selected Rows',
          action: () => {
            if (tabulatorInstance.current && onExportSelected) {
              const selected = tabulatorInstance.current.getSelectedData() as LeadItem[];
              onExportSelected(selected);
            }
          },
        },
        {
          label: '🗑️ Delete Lead Permanently',
          action: (_, row) => {
            const data = row.getData() as LeadItem;
            if (data.id && onDeleteLead) {
              onDeleteLead(data.id);
            }
          },
        },
      ],
    });

    tabulatorInstance.current.on('rowSelectionChanged', (data: LeadItem[]) => {
      setSelectedIds(data.map((d) => d.id));
    });

    return () => {
      if (tabulatorInstance.current) {
        tabulatorInstance.current.destroy();
        tabulatorInstance.current = null;
      }
    };
  }, []);

  // Sync data updates reactively
  useEffect(() => {
    if (tabulatorInstance.current) {
      tabulatorInstance.current.replaceData(leads);
    }
  }, [leads]);

  return <div ref={tableRef} className="w-full h-full" />;
};
