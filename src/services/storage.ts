import type { AppSettings, CollectionItem } from '../types/models';
import { normalizeBaseTitle } from '../utils/normalize';

export const DEFAULT_DATA_URL =
  'https://slerch666.github.io/animerelease.github.io/data.json';
export const UPSTREAM_DATA_URL = 'https://animerelease.github.io/data.json';

const SETTINGS_KEY = 'anime_shelf_settings_v1';
const COLLECTION_KEY = 'anime_shelf_collection_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  dataUrl: DEFAULT_DATA_URL,
  theme: 'system',
  hideLiveAction: false,
  hideOwned: false,
  hidePreordered: true,
  hideSkipped: true,
  onlyEngSubs: false,
  googleClientId: '',
  spreadsheetId: '',
  autoSync: false,
  lastSyncedAt: '',
};

function safeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const probe = '__anime_shelf_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): AppSettings {
  const storage = safeStorage();
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      dataUrl: (parsed.dataUrl || DEFAULT_DATA_URL).trim(),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function loadCollection(): CollectionItem[] {
  const storage = safeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(COLLECTION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CollectionItem => Boolean(item && typeof item.id === 'string' && typeof item.title === 'string'))
      .map((item) => ({
        ...item,
        normalizedTitle: item.normalizedTitle || normalizeBaseTitle(item.title),
      }));
  } catch {
    return [];
  }
}

export function saveCollection(items: CollectionItem[]): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(COLLECTION_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function getActiveCollection(items: CollectionItem[]): CollectionItem[] {
  return items.filter((item) => !item.deleted);
}

export interface BackupPayload {
  app: 'anime-shelf-pwa';
  version: 1;
  exportedAt: string;
  settings: Partial<AppSettings>;
  items: CollectionItem[];
}

export function createBackupPayload(
  items: CollectionItem[],
  settings: AppSettings
): BackupPayload {
  return {
    app: 'anime-shelf-pwa',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      dataUrl: settings.dataUrl,
      theme: settings.theme,
      hideLiveAction: settings.hideLiveAction,
      hideOwned: settings.hideOwned,
      hidePreordered: settings.hidePreordered,
      hideSkipped: settings.hideSkipped,
      onlyEngSubs: settings.onlyEngSubs,
    },
    items,
  };
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCollectionToCsv(items: CollectionItem[]): string {
  const active = getActiveCollection(items);
  const headers = [
    'Title',
    'Status',
    'Format',
    'Edition',
    'Region',
    'Distributor',
    'UPC/JAN',
    'Catalog',
    'Release Date',
    'Purchase Date',
    'Price Paid',
    'Currency',
    'Store',
    'Store URL',
    'Notes',
  ];
  const rows = active.map((item) => [
    item.title,
    item.status,
    item.format,
    item.edition,
    item.region,
    item.distributor,
    item.upc,
    item.catalog,
    item.releaseDate,
    item.purchaseDate,
    item.pricePaid,
    item.currency,
    item.purchaseStore,
    item.storeUrl,
    item.notes,
  ]);
  return [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
