import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';

export interface LeadItem {
  id: number;
  website: string;
  name?: string;
  email?: string;
  company_name?: string;
  contact?: string;
  industry?: string;
  country?: string;
  source_query?: string;
  submitted_by_user?: string;
  date_collected: string;
  created_at?: string;
  _isNew?: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

export interface WarehouseStats {
  totalLeads: number;
  newToday: number;
  emailPercentage: number;
  industriesCovered: number;
}

export interface WarehouseFilters {
  date: 'all' | 'today' | 'week';
  industry: string;
  search: string;
  sourceQuery: string;
}

interface AppState {
  // Navigation & Layout
  activeView: 'home' | 'warehouse' | 'scraper' | 'settings';
  setActiveView: (view: 'home' | 'warehouse' | 'scraper' | 'settings') => void;
  isSidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;

  // Session State
  sessionToken: string | null;
  userId: string | null;
  displayName: string | null;
  isLoggedIn: boolean;
  isSetupDone: boolean;
  setSession: (session: { token: string | null; userId: string | null; displayName: string | null }) => void;
  setSetupDone: (done: boolean) => void;
  logout: () => void;

  // Scraper Engine State (Global for Zeigarnik effect sidebar indicator)
  scrapeJob: {
    status: 'idle' | 'running' | 'paused' | 'stopped' | 'completed';
    phase: 'scraping' | 'finding_emails';
    currentQuery: number;
    totalQueries: number;
    leadsFound: number;
    emailsFound: number;
    phonesFound: number;
    currentQueries: string[];
    excludedDomains: string[];
    logs: LogEntry[];
    screencastFrame: string | null;
    isCaptchaDetected: boolean;
  };
  setScrapeStatus: (status: 'idle' | 'running' | 'paused' | 'stopped' | 'completed') => void;
  setScrapePhase: (phase: 'scraping' | 'finding_emails') => void;
  setCurrentQueries: (queries: string[]) => void;
  setExcludedDomains: (domains: string[]) => void;
  updateScrapeProgress: (current: number, total: number, found: number) => void;
  updateEmailFinderProgress: (current: number, total: number, emails: number, phones: number) => void;
  addScraperLog: (message: string, level?: LogEntry['level']) => void;
  clearScraperLogs: () => void;
  setScreencastFrame: (frameBase64: string | null, width?: number, height?: number) => void;
  setCaptchaDetected: (detected: boolean) => void;

  // Warehouse State
  warehouse: {
    leads: LeadItem[];
    stats: WarehouseStats;
    industries: string[];
    sourceQueries: string[];
    filters: WarehouseFilters;
    selectedIds: number[];
    isLoading: boolean;
  };
  setWarehouseLeads: (leads: LeadItem[]) => void;
  setWarehouseStats: (stats: WarehouseStats) => void;
  setWarehouseIndustries: (industries: string[]) => void;
  setWarehouseSourceQueries: (queries: string[]) => void;
  setWarehouseFilters: (filters: Partial<WarehouseFilters>) => void;
  setSelectedIds: (ids: number[]) => void;
  setWarehouseLoading: (loading: boolean) => void;
  syncWarehouseData: (options?: { showToast?: boolean }) => Promise<void>;
  clearWarehouseLeads: (olderThan?: string) => Promise<void>;
  deleteSingleLead: (leadId: number) => Promise<void>;

  // Toast System (Peak-End rule)
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
}

export const useAppStore = create<AppState>((set) => ({
  // Navigation & Layout
  activeView: 'home',
  setActiveView: (view) => set({ activeView: view }),
  isSidebarCollapsed: false,
  toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ isSidebarCollapsed: collapsed }),

  // Session
  sessionToken: null,
  userId: null,
  displayName: null,
  isLoggedIn: false,
  isSetupDone: true,
  setSession: ({ token, userId, displayName }) =>
    set({
      sessionToken: token,
      userId,
      displayName,
      isLoggedIn: !!token,
    }),
  setSetupDone: (done) => set({ isSetupDone: done }),
  logout: () =>
    set({
      sessionToken: null,
      userId: null,
      displayName: null,
      isLoggedIn: false,
      activeView: 'home',
    }),

  // Scraper Engine
  scrapeJob: {
    status: 'idle',
    phase: 'scraping',
    currentQuery: 0,
    totalQueries: 0,
    leadsFound: 0,
    emailsFound: 0,
    phonesFound: 0,
    currentQueries: [],
    excludedDomains: [],
    logs: [],
    screencastFrame: null,
    isCaptchaDetected: false,
  },
  setScrapeStatus: (status) =>
    set((state) => ({
      scrapeJob: { ...state.scrapeJob, status },
    })),
  setScrapePhase: (phase) =>
    set((state) => ({
      scrapeJob: { ...state.scrapeJob, phase },
    })),
  setCurrentQueries: (queries) =>
    set((state) => ({
      scrapeJob: { ...state.scrapeJob, currentQueries: queries },
    })),
  setExcludedDomains: (domains) =>
    set((state) => ({
      scrapeJob: { ...state.scrapeJob, excludedDomains: domains },
    })),
  updateScrapeProgress: (currentQuery, totalQueries, leadsFound) =>
    set((state) => ({
      scrapeJob: {
        ...state.scrapeJob,
        currentQuery,
        totalQueries,
        leadsFound,
      },
    })),
  updateEmailFinderProgress: (currentQuery, totalQueries, emailsFound, phonesFound) =>
    set((state) => ({
      scrapeJob: {
        ...state.scrapeJob,
        currentQuery,
        totalQueries,
        emailsFound,
        phonesFound,
      },
    })),
  addScraperLog: (message, level = 'info') =>
    set((state) => {
      const newEntry: LogEntry = {
        id: Math.random().toString(36).substring(2, 9),
        timestamp: new Date().toLocaleTimeString([], { hour12: false }),
        message,
        level,
      };
      // Keep visible buffer capped at 500 lines to prevent memory bloat
      const updatedLogs = [...state.scrapeJob.logs, newEntry].slice(-500);
      return {
        scrapeJob: { ...state.scrapeJob, logs: updatedLogs },
      };
    }),
  clearScraperLogs: () =>
    set((state) => ({
      scrapeJob: { ...state.scrapeJob, logs: [] },
    })),
  setScreencastFrame: (frameBase64: string | null, width = 1024, height = 768) =>
    set((state) => ({
      scrapeJob: {
        ...state.scrapeJob,
        screencastFrame: frameBase64,
        screencastDim: { width, height },
      },
    })),
  setCaptchaDetected: (detected) =>
    set((state) => ({
      scrapeJob: { ...state.scrapeJob, isCaptchaDetected: detected },
    })),

  // Warehouse
  warehouse: {
    leads: [],
    stats: {
      totalLeads: 0,
      newToday: 0,
      emailPercentage: 0,
      industriesCovered: 0,
    },
    industries: [],
    sourceQueries: [],
    filters: {
      date: 'all',
      industry: '',
      search: '',
      sourceQuery: '',
    },
    selectedIds: [],
    isLoading: false,
  },
  setWarehouseLeads: (leads) =>
    set((state) => ({
      warehouse: { ...state.warehouse, leads },
    })),
  setWarehouseStats: (stats) =>
    set((state) => ({
      warehouse: { ...state.warehouse, stats },
    })),
  setWarehouseIndustries: (industries) =>
    set((state) => ({
      warehouse: { ...state.warehouse, industries },
    })),
  setWarehouseSourceQueries: (sourceQueries) =>
    set((state) => ({
      warehouse: { ...state.warehouse, sourceQueries },
    })),
  setWarehouseFilters: (newFilters) =>
    set((state) => ({
      warehouse: {
        ...state.warehouse,
        filters: { ...state.warehouse.filters, ...newFilters },
      },
    })),
  setSelectedIds: (ids) =>
    set((state) => ({
      warehouse: { ...state.warehouse, selectedIds: ids },
    })),
  setWarehouseLoading: (loading) =>
    set((state) => ({
      warehouse: { ...state.warehouse, isLoading: loading },
    })),
  syncWarehouseData: async (options = { showToast: false }) => {
    const { warehouse, setWarehouseStats, setWarehouseIndustries, setWarehouseSourceQueries, setWarehouseLeads, setWarehouseLoading, addToast } = useAppStore.getState();
    setWarehouseLoading(true);
    try {
      const [statsRes, indRes, queriesRes, leadsRes] = await Promise.all([
        invoke('get_stats') as Promise<any>,
        invoke('get_industries') as Promise<any>,
        invoke('get_source_queries') as Promise<any>,
        invoke('get_leads', {
          filter: warehouse.filters.date,
          industry: warehouse.filters.industry || null,
          search: warehouse.filters.search || null,
          sourceQuery: warehouse.filters.sourceQuery || null,
        }) as Promise<any>,
      ]);

      setWarehouseStats({
        totalLeads: statsRes.total_leads || 0,
        newToday: statsRes.new_today || 0,
        emailPercentage: statsRes.email_percentage || 0,
        industriesCovered: statsRes.industries_covered || 0,
      });
      setWarehouseIndustries(indRes.industries || []);
      setWarehouseSourceQueries(queriesRes.queries || []);
      setWarehouseLeads(leadsRes.leads || []);

      if (options?.showToast) {
        addToast({
          type: 'success',
          title: 'Warehouse Synced',
          message: `Updated ${leadsRes.leads?.length || 0} leads from database`,
        });
      }
    } catch (err: any) {
      console.error('Failed to sync warehouse data:', err);
      addToast({
        type: 'error',
        title: 'Sync Failed',
        message: 'Could not fetch leads from Central API',
      });
    } finally {
      setWarehouseLoading(false);
    }
  },
  clearWarehouseLeads: async (olderThan = 'all') => {
    const { addToast, syncWarehouseData } = useAppStore.getState();
    try {
      const res = (await invoke('clear_leads', { olderThan })) as any;
      addToast({
        type: 'success',
        title: 'Leads Cleared',
        message: res.message || 'Leads permanently deleted',
      });
      await syncWarehouseData();
    } catch (err: any) {
      console.error('Failed to clear leads:', err);
      addToast({
        type: 'error',
        title: 'Clear Failed',
        message: typeof err === 'string' ? err : 'Could not clear leads',
      });
    }
  },
  deleteSingleLead: async (leadId: number) => {
    const { addToast, syncWarehouseData } = useAppStore.getState();
    try {
      await invoke('delete_lead', { leadId });
      addToast({
        type: 'info',
        title: 'Lead Deleted',
        message: 'Lead permanently removed from database',
      });
      await syncWarehouseData();
    } catch (err: any) {
      console.error('Failed to delete lead:', err);
      addToast({
        type: 'error',
        title: 'Delete Failed',
        message: typeof err === 'string' ? err : 'Could not delete lead',
      });
    }
  },
  toasts: [],
  addToast: (toast) =>
    set((state) => {
      const id = Math.random().toString(36).substring(2, 9);
      return { toasts: [...state.toasts, { ...toast, id }] };
    }),
  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));
