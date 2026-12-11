import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  CalendarDays,
  Cloud,
  CloudOff,
  FileSpreadsheet,
  Moon,
  ScanBarcode,
  Settings as SettingsIcon,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  ActiveTab,
  AppSettings,
  CalendarRelease,
  CollectionItem,
  MaayaFeedPayload,
  MaayaRelease,
  ReleaseStatus,
  SyncStatusState,
} from './types/models';
import { fetchCalendarReleases } from './services/calendarService';
import {
  fetchJpyToUsdRate,
  getCachedJpyToUsdRate,
  type FxRateInfo,
} from './services/fxService';
import {
  fetchMaayaFeed,
  fireMaayaBrowserNotification,
  loadCachedMaayaFeed,
  loadSeenMaayaSkus,
  saveSeenMaayaSkus,
} from './services/maayaService';
import {
  getActiveCollection,
  loadCollection,
  loadSettings,
  saveCollection,
  saveSettings,
} from './services/storage';
import {
  requestGoogleAccessToken,
  syncWithGoogleSheets,
} from './services/googleSheetsSync';
import { barcodesMatch } from './utils/barcode';
import { cleanCatalogCode, normalizeBaseTitle } from './utils/normalize';
import { CalendarView } from './components/CalendarView';
import { MaayaView } from './components/MaayaView';
import { CollectionView } from './components/CollectionView';
import { BarcodeScannerView } from './components/BarcodeScannerView';
import { ImporterView } from './components/ImporterView';
import { SettingsView } from './components/SettingsView';
import {
  CollectionFormModal,
  type CollectionFormInitial,
} from './components/CollectionFormModal';

function resolveTheme(pref: AppSettings['theme']): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('calendar');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [collection, setCollection] = useState<CollectionItem[]>(() => loadCollection());

  const [releases, setReleases] = useState<CalendarRelease[]>([]);
  const [calLoading, setCalLoading] = useState(true);
  const [calError, setCalError] = useState<string | undefined>(undefined);
  const [fromCache, setFromCache] = useState(false);
  const [fetchedAt, setFetchedAt] = useState('');
  const [fxRate, setFxRate] = useState<FxRateInfo | null>(() => getCachedJpyToUsdRate());

  const [maayaFeed, setMaayaFeed] = useState<MaayaFeedPayload | null>(() => loadCachedMaayaFeed());
  const [maayaLoading, setMaayaLoading] = useState(false);
  const [maayaError, setMaayaError] = useState<string | undefined>(undefined);
  const [maayaFromCache, setMaayaFromCache] = useState(false);
  const [unseenMaayaSkus, setUnseenMaayaSkus] = useState<Set<string>>(() => new Set());

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncStatusState>({ state: 'idle' });

  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    mode: 'add' | 'edit';
    initial: CollectionFormInitial;
  }>({ isOpen: false, mode: 'add', initial: {} });

  const autoSyncTimer = useRef<number | null>(null);

  // Sync theme to document root
  useEffect(() => {
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(settings.theme);
    };
    apply();
    if (settings.theme === 'system' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.addEventListener('change', apply);
      return () => mql.removeEventListener('change', apply);
    }
    return undefined;
  }, [settings.theme]);

  // Fetch live JPY -> USD exchange rate (cached 12h in localStorage)
  useEffect(() => {
    let active = true;
    fetchJpyToUsdRate().then((info) => {
      if (active && info) setFxRate(info);
    });
    return () => {
      active = false;
    };
  }, []);

  // Monitor network online/offline status
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadFeed = useCallback(
    async (urlOverride?: string, forceRefresh = false) => {
      const targetUrl = urlOverride || settings.dataUrl;
      setCalLoading(true);
      const res = await fetchCalendarReleases(targetUrl, { forceRefresh });
      setReleases(res.releases);
      setFetchedAt(res.fetchedAt);
      setFromCache(res.fromCache);
      setCalError(res.error);
      setCalLoading(false);
    },
    [settings.dataUrl]
  );

  useEffect(() => {
    loadFeed(settings.dataUrl, false);
  }, [loadFeed, settings.dataUrl]);

  const loadMaaya = useCallback(
    async (urlOverride?: string, forceRefresh = false) => {
      const targetUrl = urlOverride || settings.dataUrl;
      setMaayaLoading(true);
      const res = await fetchMaayaFeed(targetUrl, forceRefresh);
      if (res.payload) {
        setMaayaFeed(res.payload);
        const priorSeen = loadSeenMaayaSkus();
        if (priorSeen === null) {
          // First visit: mark back-catalog as seen so only genuinely new releases alert later
          saveSeenMaayaSkus(res.payload.items.map((it) => it.sku));
          setUnseenMaayaSkus(new Set());
        } else {
          const newItems = res.payload.items.filter((it) => !priorSeen.has(it.sku));
          setUnseenMaayaSkus(new Set(newItems.map((it) => it.sku)));
          if (newItems.length > 0) {
            fireMaayaBrowserNotification(newItems);
          }
        }
      }
      setMaayaFromCache(res.fromCache);
      setMaayaError(res.error);
      setMaayaLoading(false);
    },
    [settings.dataUrl]
  );

  useEffect(() => {
    loadMaaya(settings.dataUrl, false);
  }, [loadMaaya, settings.dataUrl]);

  const handleMarkMaayaSeen = useCallback(() => {
    if (!maayaFeed) return;
    const prior = loadSeenMaayaSkus() || new Set<string>();
    maayaFeed.items.forEach((it) => prior.add(it.sku));
    saveSeenMaayaSkus(prior);
    setUnseenMaayaSkus(new Set());
  }, [maayaFeed]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const commitCollection = useCallback(
    (updater: CollectionItem[] | ((prev: CollectionItem[]) => CollectionItem[])) => {
      setCollection((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        saveCollection(next);
        return next;
      });
    },
    []
  );

  const handleGoogleSignIn = useCallback(async (): Promise<string | null> => {
    try {
      setSyncState({ state: 'syncing', message: 'Signing in with Google...' });
      const { accessToken } = await requestGoogleAccessToken(settings.googleClientId, '');
      setGoogleToken(accessToken);
      setSyncState({ state: 'idle', message: 'Signed in to Google.' });
      return accessToken;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncState({ state: 'error', message: msg });
      return null;
    }
  }, [settings.googleClientId]);

  const handleGoogleSignOut = useCallback(() => {
    setGoogleToken(null);
    setSyncState({ state: 'idle', message: 'Disconnected Google session.' });
  }, []);

  const runSyncNow = useCallback(
    async (overrideSheetId?: string, overrideToken?: string) => {
      const sheetId = (overrideSheetId ?? settings.spreadsheetId).trim();
      if (!sheetId) {
        setSyncState({ state: 'error', message: 'No Google Spreadsheet ID configured.' });
        return;
      }

      setSyncState({ state: 'syncing', message: 'Syncing with Google Sheets...' });
      try {
        let token = overrideToken || googleToken;
        if (!token) {
          const auth = await requestGoogleAccessToken(settings.googleClientId, '');
          token = auth.accessToken;
          setGoogleToken(token);
        }

        const result = await syncWithGoogleSheets(token, sheetId, collection);
        commitCollection(result.mergedItems);
        const nowIso = new Date().toISOString();
        updateSettings({ lastSyncedAt: nowIso });
        setSyncState({
          state: 'synced',
          lastStats: result.stats,
          message: `Synced ${result.stats.total} items (${result.stats.pulled} pulled, ${result.stats.pushed} pushed)`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('401')) {
          setGoogleToken(null);
        }
        setSyncState({ state: 'error', message: msg });
      }
    },
    [
      settings.spreadsheetId,
      settings.googleClientId,
      googleToken,
      collection,
      commitCollection,
      updateSettings,
    ]
  );

  // Debounced auto-sync when token is active & autoSync enabled
  useEffect(() => {
    if (!settings.autoSync || !googleToken || !settings.spreadsheetId.trim() || !isOnline) {
      return undefined;
    }
    if (autoSyncTimer.current) {
      window.clearTimeout(autoSyncTimer.current);
    }
    autoSyncTimer.current = window.setTimeout(() => {
      runSyncNow();
    }, 2200);
    return () => {
      if (autoSyncTimer.current) window.clearTimeout(autoSyncTimer.current);
    };
  }, [collection, settings.autoSync, settings.spreadsheetId, googleToken, isOnline, runSyncNow]);

  // 1-tap status toggle for a calendar release
  const handleSetCalendarStatus = useCallback(
    (release: CalendarRelease, status: ReleaseStatus) => {
      commitCollection((prev) => {
        const now = new Date().toISOString();
        const existing = prev.find(
          (it) =>
            (it.calendarId && it.calendarId === release.id) ||
            (release.upc && it.upc && barcodesMatch(release.upc, it.upc))
        );

        // Clicking an already-active status removes it cleanly via tombstone (or unsets)
        if (existing && !existing.deleted && existing.status === status) {
          return prev.map((it) =>
            it.id === existing.id ? { ...it, deleted: true, updatedAt: now } : it
          );
        }

        if (existing) {
          return prev.map((it) =>
            it.id === existing.id
              ? {
                  ...it,
                  status,
                  deleted: false,
                  purchaseDate:
                    status === 'owned' && !it.purchaseDate ? now.slice(0, 10) : it.purchaseDate,
                  updatedAt: now,
                }
              : it
          );
        }

        const newItem: CollectionItem = {
          id: `cal-${release.id}`,
          status,
          source: 'calendar',
          calendarId: release.id,
          seriesKey: release.seriesKey,
          title: release.title,
          normalizedTitle: normalizeBaseTitle(release.title || release.seriesTitle),
          distributor: release.distributor,
          format: release.format,
          edition: release.edition,
          region: release.region,
          upc: release.upc,
          catalog: release.catalog,
          releaseDate: release.isUndated ? '' : release.date,
          storeUrl: release.altLink || release.link,
          purchaseDate: status === 'owned' ? now.slice(0, 10) : '',
          pricePaid: '',
          currency: release.region === 'UK' ? 'GBP' : release.region === 'JP' ? 'JPY' : 'USD',
          purchaseStore: '',
          notes: '',
          isLiveAction: release.isLiveAction,
          createdAt: now,
          updatedAt: now,
        };

        return [newItem, ...prev];
      });
    },
    [commitCollection]
  );

  const handleSaveModalItem = useCallback(
    (item: CollectionItem) => {
      commitCollection((prev) => {
        const idx = prev.findIndex((x) => x.id === item.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...item, deleted: false };
          return copy;
        }
        return [item, ...prev];
      });
      setModalState({ isOpen: false, mode: 'add', initial: {} });
    },
    [commitCollection]
  );

  const handleDeleteItem = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      commitCollection((prev) =>
        prev.map((it) => (it.id === id ? { ...it, deleted: true, updatedAt: now } : it))
      );
      setModalState((prev) => (prev.isOpen && prev.initial.id === id ? { ...prev, isOpen: false } : prev));
    },
    [commitCollection]
  );

  const handleQuickStatusChange = useCallback(
    (item: CollectionItem, status: ReleaseStatus) => {
      const now = new Date().toISOString();
      commitCollection((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, status, updatedAt: now } : it))
      );
    },
    [commitCollection]
  );

  const handleSetMaayaStatus = useCallback(
    (release: MaayaRelease, status: ReleaseStatus) => {
      commitCollection((prev) => {
        const now = new Date().toISOString();
        const calKey = `maaya:${release.id}`;
        const cleanCat = cleanCatalogCode(release.catalog);
        const existing = prev.find(
          (it) =>
            it.calendarId === calKey ||
            (cleanCat && it.catalog && cleanCatalogCode(it.catalog) === cleanCat)
        );

        if (existing && !existing.deleted && existing.status === status) {
          return prev.map((it) =>
            it.id === existing.id ? { ...it, deleted: true, updatedAt: now } : it
          );
        }

        if (existing) {
          return prev.map((it) =>
            it.id === existing.id
              ? {
                  ...it,
                  status,
                  deleted: false,
                  purchaseDate:
                    status === 'owned' && !it.purchaseDate ? now.slice(0, 10) : it.purchaseDate,
                  updatedAt: now,
                }
              : it
          );
        }

        const newItem: CollectionItem = {
          id: `maaya-${release.id}`,
          status,
          source: 'calendar',
          calendarId: calKey,
          seriesKey: 'maayasakamoto',
          title: release.title,
          normalizedTitle: normalizeBaseTitle(release.title),
          distributor: release.label || 'Flying Dog',
          format: release.format,
          edition: release.edition,
          region: 'JP',
          upc: '',
          catalog: release.catalog,
          releaseDate: release.date,
          storeUrl: release.cdjapanUrl || release.hmvUrl,
          purchaseDate: status === 'owned' ? now.slice(0, 10) : '',
          pricePaid: '',
          currency: 'JPY',
          purchaseStore: '',
          notes: '坂本真綾 / Maaya Sakamoto',
          isLiveAction: false,
          createdAt: now,
          updatedAt: now,
        };

        return [newItem, ...prev];
      });
    },
    [commitCollection]
  );

  const activeOwnedCount = useMemo(
    () => getActiveCollection(collection).filter((it) => it.status === 'owned').length,
    [collection]
  );

  const effectiveTheme = resolveTheme(settings.theme);

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'calendar', label: 'Calendar', icon: <CalendarDays size={17} /> },
    {
      id: 'maaya',
      label: 'Maaya',
      icon: <Sparkles size={17} />,
      badge: unseenMaayaSkus.size || undefined,
    },
    {
      id: 'collection',
      label: 'Collection',
      icon: <BookmarkCheck size={17} />,
      badge: activeOwnedCount || undefined,
    },
    { id: 'scan', label: 'Scan', icon: <ScanBarcode size={17} /> },
    { id: 'import', label: 'Import', icon: <FileSpreadsheet size={17} /> },
    { id: 'settings', label: 'Settings', icon: <SettingsIcon size={17} /> },
  ];

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand">
            <img src="./favicon.svg" alt="" className="brand-mark" />
            <div>
              <span className="brand-title">Anime Shelf</span>
              <span className="brand-subtitle">Releases &amp; Physical Collection</span>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Main navigation">
            {navItems.map((nav) => (
              <button
                key={nav.id}
                type="button"
                className={`nav-tab ${activeTab === nav.id ? 'active' : ''}`}
                onClick={() => setActiveTab(nav.id)}
              >
                {nav.icon}
                <span>{nav.label}</span>
                {nav.badge !== undefined && <span className="nav-badge">{nav.badge}</span>}
              </button>
            ))}
          </nav>

          <div className="top-actions">
            {!isOnline ? (
              <span className="sync-pill" title="Offline mode active">
                <CloudOff size={14} />
                Offline
              </span>
            ) : settings.spreadsheetId ? (
              <button
                type="button"
                className={`sync-pill ${syncState.state === 'synced' ? 'synced' : syncState.state === 'error' ? 'error' : ''}`}
                onClick={() => (googleToken ? runSyncNow() : setActiveTab('settings'))}
                title={syncState.message || 'Google Sheets Sync'}
              >
                <Cloud size={14} />
                {syncState.state === 'syncing'
                  ? 'Syncing...'
                  : syncState.state === 'synced'
                    ? 'Synced'
                    : syncState.state === 'error'
                      ? 'Sync Error'
                      : googleToken
                        ? 'Sync'
                        : 'Sheets'}
              </button>
            ) : null}

            <button
              type="button"
              className="btn btn-icon"
              aria-label="Toggle light or dark theme"
              onClick={() =>
                updateSettings({
                  theme: effectiveTheme === 'dark' ? 'light' : 'dark',
                })
              }
            >
              {effectiveTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {activeTab === 'calendar' && (
          <CalendarView
            releases={releases}
            collection={collection}
            loading={calLoading}
            error={calError}
            fromCache={fromCache}
            fetchedAt={fetchedAt}
            settings={settings}
            jpyToUsd={fxRate?.rate ?? null}
            onUpdateSettings={updateSettings}
            onRefresh={() => {
              loadFeed(settings.dataUrl, true);
              fetchJpyToUsdRate(true).then((info) => {
                if (info) setFxRate(info);
              });
            }}
            onSetStatus={handleSetCalendarStatus}
            onEditItem={(item) =>
              setModalState({ isOpen: true, mode: 'edit', initial: item })
            }
          />
        )}

        {activeTab === 'maaya' && (
          <MaayaView
            feed={maayaFeed}
            collection={collection}
            loading={maayaLoading}
            error={maayaError}
            fromCache={maayaFromCache}
            jpyToUsd={fxRate?.rate ?? null}
            unseenSkus={unseenMaayaSkus}
            onRefresh={() => {
              loadMaaya(settings.dataUrl, true);
              fetchJpyToUsdRate(true).then((info) => {
                if (info) setFxRate(info);
              });
            }}
            onMarkAllSeen={handleMarkMaayaSeen}
            onSetStatus={handleSetMaayaStatus}
            onEditItem={(item) =>
              setModalState({ isOpen: true, mode: 'edit', initial: item })
            }
          />
        )}

        {activeTab === 'collection' && (
          <CollectionView
            items={collection}
            jpyToUsd={fxRate?.rate ?? null}
            onAddCustom={() =>
              setModalState({
                isOpen: true,
                mode: 'add',
                initial: { source: 'manual', status: 'owned', format: 'Blu-ray', region: 'US' },
              })
            }
            onEditItem={(item) =>
              setModalState({ isOpen: true, mode: 'edit', initial: item })
            }
            onDeleteItem={handleDeleteItem}
            onQuickStatusChange={handleQuickStatusChange}
          />
        )}

        {activeTab === 'scan' && (
          <BarcodeScannerView
            releases={releases}
            collection={collection}
            onSetCalendarStatus={handleSetCalendarStatus}
            onOpenCustomModal={(initial) =>
              setModalState({ isOpen: true, mode: 'add', initial })
            }
            onEditItem={(item) =>
              setModalState({ isOpen: true, mode: 'edit', initial: item })
            }
          />
        )}

        {activeTab === 'import' && (
          <ImporterView
            releases={releases}
            collection={collection}
            onCommitImport={(nextItems) => commitCollection(nextItems)}
            onGoToCollection={() => setActiveTab('collection')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            collection={collection}
            releaseCount={releases.length}
            fetchedAt={fetchedAt}
            googleToken={googleToken}
            syncBusy={syncState.state === 'syncing'}
            syncFeedback={syncState.message || ''}
            onUpdateSettings={updateSettings}
            onRefreshCalendar={(overrideUrl) => loadFeed(overrideUrl, true)}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onSyncNow={runSyncNow}
            onReplaceCollection={(items) => commitCollection(items)}
          />
        )}
      </main>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {navItems.map((nav) => (
          <button
            key={nav.id}
            type="button"
            className={`mobile-nav-btn ${activeTab === nav.id ? 'active' : ''}`}
            onClick={() => setActiveTab(nav.id)}
          >
            {nav.icon}
            <span>{nav.label}</span>
          </button>
        ))}
      </nav>

      {modalState.isOpen && (
        <CollectionFormModal
          key={modalState.initial.id || modalState.initial.upc || 'new'}
          isOpen={modalState.isOpen}
          mode={modalState.mode}
          initial={modalState.initial}
          onClose={() => setModalState({ isOpen: false, mode: 'add', initial: {} })}
          onSave={handleSaveModalItem}
          onDelete={handleDeleteItem}
        />
      )}
    </div>
  );
};

export default App;
