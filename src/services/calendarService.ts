import type {
  CalendarRelease,
  CollectionItem,
  RawAnimeReleaseData,
  ReleaseFormat,
} from '../types/models';
import { barcodesMatch, cleanBarcode } from '../utils/barcode';
import {
  cleanCatalogCode,
  normalizeBaseTitle,
  normalizeRegion,
  normalizeTitle,
} from '../utils/normalize';
import { getCachedCalendarData, setCachedCalendarData } from './db';

const FORMAT_BY_INDEX: Record<number, ReleaseFormat> = {
  0: 'Other',
  1: '4K UHD',
  2: 'Blu-ray',
  3: 'DVD',
  4: 'Multi',
};

export const EPOCH_DATE = '0001-01-01';

export function parseCalendarData(raw: RawAnimeReleaseData): CalendarRelease[] {
  if (!raw || !Array.isArray(raw.series) || !Array.isArray(raw.publishers) || !Array.isArray(raw.data)) {
    throw new Error('Invalid data.json format: expected series, publishers, and data arrays.');
  }

  const seenIds = new Map<string, number>();
  const releases: CalendarRelease[] = [];

  for (const row of raw.data) {
    const seriesIdx = row[0];
    const link = row[1] || '';
    const pubIdx = row[2];
    const title = row[3] || '';
    const volume = row[4] || '';
    const formatIdx = row[5];
    const code = (row[6] || '').trim();
    const date = row[7] || EPOCH_DATE;
    const rawCatalog = (row[8] || '').trim();
    const rawRegion = (row[9] || '').trim();
    const edition = (row[10] || '').trim();
    const rawPrice = row[11];
    const price = typeof rawPrice === 'number' && Number.isFinite(rawPrice) ? rawPrice : null;
    const currency = (row[12] || '').trim();
    const rawSubs = (row[13] || '').trim().toLowerCase();
    const subs = rawSubs === 'eng' || rawSubs === 'none' ? rawSubs : '';
    const englishTitle = (row[14] || '').trim();
    const discRegion = (row[15] || '').trim();
    const altLink = (row[16] || '').trim();
    const titleMT = (row[17] || '').trim();

    const seriesEntry = raw.series[seriesIdx] || ['', title, 'JP', 'TV'];
    const seriesKey = seriesEntry[0] || normalizeTitle(title);
    const seriesTitle = seriesEntry[1] || title;
    const origin = seriesEntry[2] || 'JP';
    const category = seriesEntry[3] || 'TV';
    const englishSeriesTitle = (seriesEntry[4] || '').trim();
    const distributor = raw.publishers[pubIdx] || 'Unknown';
    const format = FORMAT_BY_INDEX[formatIdx] || 'Other';

    const cleanCodeDigits = cleanBarcode(code);
    const isBarcode = /^\d{12,13}$/.test(code) || (cleanCodeDigits.length >= 12 && code === cleanCodeDigits);
    const upc = isBarcode ? cleanCodeDigits : '';
    const catalog = rawCatalog || (!isBarcode ? code : '');
    const region = normalizeRegion(rawRegion, link);

    let baseId: string;
    if (upc) {
      baseId = `upc:${upc}`;
    } else if (catalog) {
      baseId = `cat:${normalizeTitle(distributor)}:${cleanCatalogCode(catalog)}:${region}:${format}`;
    } else {
      baseId = `key:${seriesKey}:${format}:${region}:${edition || 'std'}:${normalizeTitle(title)}`;
    }

    const seenCount = seenIds.get(baseId) || 0;
    seenIds.set(baseId, seenCount + 1);
    const id = seenCount === 0 ? baseId : `${baseId}#${seenCount + 1}`;

    releases.push({
      id,
      seriesKey,
      seriesTitle,
      englishSeriesTitle,
      englishTitle,
      titleMT,
      title,
      volume,
      distributor,
      format,
      upc,
      catalog,
      region,
      rawRegion,
      discRegion,
      edition,
      date,
      isUndated: date === EPOCH_DATE || !date,
      link,
      altLink,
      price,
      currency,
      subs,
      origin,
      category,
      isLiveAction:
        category.toLowerCase() === 'live-action' ||
        /\blive\s+on\s+stage\b|\blive[- ]action\b/i.test(title),
      normalizedBaseTitle: normalizeBaseTitle(title || seriesTitle),
    });
  }

  return releases;
}

export interface CalendarLoadResult {
  releases: CalendarRelease[];
  fetchedAt: string;
  fromCache: boolean;
  error?: string;
}

export async function fetchCalendarReleases(
  dataUrl: string,
  options: { forceRefresh?: boolean } = {}
): Promise<CalendarLoadResult> {
  const cached = await getCachedCalendarData();

  if (typeof navigator !== 'undefined' && navigator.onLine === false && cached) {
    return {
      releases: parseCalendarData(cached.payload),
      fetchedAt: cached.fetchedAt,
      fromCache: true,
    };
  }

  // Serve cached data immediately if URL matches and not forcing refresh, while still preferring network when stale
  const cacheAgeMs = cached ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
  if (!options.forceRefresh && cached && cached.dataUrl === dataUrl && cacheAgeMs < 15 * 60 * 1000) {
    return {
      releases: parseCalendarData(cached.payload),
      fetchedAt: cached.fetchedAt,
      fromCache: true,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(dataUrl, {
      cache: options.forceRefresh ? 'reload' : 'no-cache',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${dataUrl}`);
    }

    const raw = (await response.json()) as RawAnimeReleaseData;
    const releases = parseCalendarData(raw);
    const fetchedAt = await setCachedCalendarData(dataUrl, raw);
    return {
      releases,
      fetchedAt,
      fromCache: false,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (cached) {
      return {
        releases: parseCalendarData(cached.payload),
        fetchedAt: cached.fetchedAt,
        fromCache: true,
        error: `Showing cached calendar (${message})`,
      };
    }
    return {
      releases: [],
      fetchedAt: '',
      fromCache: false,
      error: message,
    };
  }
}

/**
 * Finds owned items in the user's collection that represent a different
 * edition/release of the same anime title (Standard vs SteelBook vs 4K vs JP Import).
 */
export function findOtherOwnedEditions(
  release: CalendarRelease,
  collection: CollectionItem[]
): CollectionItem[] {
  const releaseEngBase = release.englishSeriesTitle
    ? normalizeBaseTitle(release.englishSeriesTitle)
    : release.englishTitle
      ? normalizeBaseTitle(release.englishTitle)
      : '';

  return collection.filter((item) => {
    if (item.deleted || item.status !== 'owned') return false;
    if (item.calendarId && item.calendarId === release.id) return false;
    if (release.upc && item.upc && barcodesMatch(release.upc, item.upc)) return false;

    if (release.seriesKey && item.seriesKey && item.seriesKey === release.seriesKey) {
      return true;
    }

    const itemBase = item.normalizedTitle || normalizeBaseTitle(item.title);
    if (itemBase && release.normalizedBaseTitle && itemBase === release.normalizedBaseTitle) {
      return true;
    }

    if (itemBase && releaseEngBase && itemBase === releaseEngBase) {
      return true;
    }

    return normalizeBaseTitle(item.title) === release.normalizedBaseTitle;
  });
}

export function findExactCollectionMatch(
  release: CalendarRelease,
  collection: CollectionItem[]
): CollectionItem | undefined {
  return collection.find((item) => {
    if (item.deleted) return false;
    if (item.calendarId && item.calendarId === release.id) return true;
    if (release.upc && item.upc && barcodesMatch(release.upc, item.upc)) return true;
    return false;
  });
}
