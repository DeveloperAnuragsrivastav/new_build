import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from './useAppStore';

describe('useAppStore', () => {
  beforeEach(() => {
    useAppStore.setState({
      activeView: 'home',
      sessionToken: null,
      userId: null,
      displayName: null,
      isLoggedIn: false,
      scrapeJob: {
        status: 'idle',
        currentQuery: 0,
        totalQueries: 0,
        leadsFound: 0,
        queries: [],
        headless: false,
        proxyRotation: false,
        logs: [],
        screencastFrame: null,
        screencastDim: { width: 1024, height: 768 },
        isCaptchaDetected: false,
      },
      toasts: [],
    });
  });

  it('handles user session login and logout', () => {
    const { setSession, logout } = useAppStore.getState();

    setSession({ token: 'test-token', userId: 'admin', displayName: 'Admin User' });
    expect(useAppStore.getState().isLoggedIn).toBe(true);
    expect(useAppStore.getState().sessionToken).toBe('test-token');

    logout();
    expect(useAppStore.getState().isLoggedIn).toBe(false);
    expect(useAppStore.getState().sessionToken).toBeNull();
  });

  it('caps scraper log buffer at 500 lines', () => {
    const { addScraperLog } = useAppStore.getState();

    for (let i = 0; i < 600; i++) {
      addScraperLog(`Log message ${i}`);
    }

    const logs = useAppStore.getState().scrapeJob.logs;
    expect(logs.length).toBe(500);
    expect(logs[499].message).toBe('Log message 599');
  });

  it('manages toasts correctly', () => {
    const { addToast, removeToast } = useAppStore.getState();

    addToast({ type: 'success', title: 'Export Complete', message: 'Saved to Downloads' });
    let toasts = useAppStore.getState().toasts;
    expect(toasts.length).toBe(1);
    expect(toasts[0].title).toBe('Export Complete');

    removeToast(toasts[0].id);
    toasts = useAppStore.getState().toasts;
    expect(toasts.length).toBe(0);
  });
});
