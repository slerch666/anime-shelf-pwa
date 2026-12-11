import type { CollectionItem, MaayaFeedPayload, MaayaRelease, ReleaseFormat } from '../types/models';
import { cleanCatalogCode } from '../utils/normalize';

const MAAYA_CACHE_KEY = 'anime_shelf_maaya_cache_v1';
const MAAYA_SEEN_KEY = 'anime_shelf_maaya_seen_v1';
const MAAYA_NOTIFY_KEY = 'anime_shelf_maaya_notify_v1';

const VALID_FORMATS = new Set<ReleaseFormat>([
  '4K UHD',
  'Blu-ray',
  'DVD',
  'CD',
  'Vinyl',
  'Book',
  'Multi',
  'Other',
]);

export function deriveMaayaFeedUrl(dataUrl: string): string {
  const trimmed = (dataUrl || '').trim();
  if (/data\.json(\?.*)?$/i.test(trimmed)) {
    return trimmed.replace(/data\.json(\?.*)?$/i, 'maaya.json');
  }
  return 'https://slerch666.github.io/animerelease.github.io/maaya.json';
}

function normalizeMaayaItem(raw: Partial<MaayaRelease>): MaayaRelease | null {
  if (!raw || !raw.sku || !raw.title) return null;
  const fmt = VALID_FORMATS.has(raw.format as ReleaseFormat)
    ? (raw.format as ReleaseFormat)
    : 'Other';
  return {
    id: raw.id || `hmv:${raw.sku}`,
    sku: String(raw.sku),
    title: String(raw.title),
    titleEn: String(raw.titleEn || ''),
    titleEnMT: raw.titleEnMT !== false,
    format: fmt,
    edition: raw.edition || '',
    date: raw.date || '',
    price: typeof raw.price === 'number' && Number.isFinite(raw.price) ? raw.price : null,
    currency: raw.currency || (raw.price ? 'JPY' : ''),
    catalog: raw.catalog || '',
    label: raw.label || 'Flying Dog',
    hmvUrl: raw.hmvUrl || '',
    cdjapanUrl: raw.cdjapanUrl || '',
    firstSeen: raw.firstSeen || '',
  };
}

export function loadCachedMaayaFeed(): MaayaFeedPayload | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(MAAYA_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MaayaFeedPayload;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedMaayaFeed(payload: MaayaFeedPayload): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(MAAYA_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function loadSeenMaayaSkus(): Set<string> | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(MAAYA_SEEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : null;
  } catch {
    return null;
  }
}

export function saveSeenMaayaSkus(skus: Iterable<string>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(MAAYA_SEEN_KEY, JSON.stringify(Array.from(new Set(skus))));
  } catch {
    // ignore storage errors
  }
}

export function getMaayaNotifyEnabled(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(MAAYA_NOTIFY_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMaayaNotifyEnabled(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(MAAYA_NOTIFY_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export interface MaayaLoadResult {
  payload: MaayaFeedPayload | null;
  fromCache: boolean;
  error?: string;
}

export async function fetchMaayaFeed(
  dataUrl: string,
  forceRefresh = false
): Promise<MaayaLoadResult> {
  const cached = loadCachedMaayaFeed();
  if (typeof navigator !== 'undefined' && navigator.onLine === false && cached) {
    return { payload: cached, fromCache: true };
  }

  const url = deriveMaayaFeedUrl(dataUrl);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(url, {
      cache: forceRefresh ? 'reload' : 'no-cache',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    const raw = (await res.json()) as MaayaFeedPayload;
    const items = (raw.items || [])
      .map(normalizeMaayaItem)
      .filter((x): x is MaayaRelease => x !== null);
    const payload: MaayaFeedPayload = {
      artist: raw.artist || '坂本真綾',
      artistEn: raw.artistEn || 'Maaya Sakamoto',
      updatedAt: raw.updatedAt || new Date().toISOString(),
      rssUrl: raw.rssUrl || url.replace(/maaya\.json$/i, 'maaya.xml'),
      items,
    };
    saveCachedMaayaFeed(payload);
    return { payload, fromCache: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (cached) {
      return { payload: cached, fromCache: true, error: `Showing cached Maaya feed (${message})` };
    }
    return { payload: null, fromCache: false, error: message };
  }
}

export function findMaayaCollectionMatch(
  release: MaayaRelease,
  collection: CollectionItem[]
): CollectionItem | undefined {
  const calKey = `maaya:${release.id}`;
  const cleanCat = cleanCatalogCode(release.catalog);
  return collection.find((item) => {
    if (item.deleted) return false;
    if (item.calendarId === calKey) return true;
    if (cleanCat && item.catalog && cleanCatalogCode(item.catalog) === cleanCat) return true;
    return false;
  });
}

export function fireMaayaBrowserNotification(newItems: MaayaRelease[]): void {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    !getMaayaNotifyEnabled() ||
    newItems.length === 0
  ) {
    return;
  }
  const title =
    newItems.length === 1
      ? `New Maaya Sakamoto Release (${newItems[0].format})`
      : `${newItems.length} New Maaya Sakamoto Releases!`;
  const body =
    newItems.length === 1
      ? `${newItems[0].title}${newItems[0].date ? ` · ${newItems[0].date}` : ''}`
      : newItems
          .slice(0, 3)
          .map((it) => `[${it.format}] ${it.title}`)
          .join('\n');
  try {
    new Notification(title, { body });
  } catch {
    // ignore environments that disallow direct Notification constructor
  }
}
