/**
 * Lightweight JPY -> USD exchange rate service with localStorage caching.
 * Primary: Frankfurter (ECB daily rates, CORS *, no key).
 * Fallback: open.er-api.com (CORS *, no key).
 */

const FX_CACHE_KEY = 'anime_shelf_fx_jpy_usd_v1';
const FX_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface FxRateInfo {
  rate: number;      // 1 JPY in USD (e.g. 0.00621)
  date: string;      // YYYY-MM-DD
  fetchedAt: string; // ISO timestamp
  source: 'frankfurter' | 'er-api';
}

export function getCachedJpyToUsdRate(): FxRateInfo | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(FX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FxRateInfo>;
    if (typeof parsed.rate === 'number' && parsed.rate > 0 && typeof parsed.fetchedAt === 'string') {
      return {
        rate: parsed.rate,
        date: parsed.date || '',
        fetchedAt: parsed.fetchedAt,
        source: parsed.source === 'er-api' ? 'er-api' : 'frankfurter',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedRate(info: FxRateInfo): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(FX_CACHE_KEY, JSON.stringify(info));
  } catch {
    // ignore storage errors
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJpyToUsdRate(forceRefresh = false): Promise<FxRateInfo | null> {
  const cached = getCachedJpyToUsdRate();
  if (!forceRefresh && cached) {
    const age = Date.now() - Date.parse(cached.fetchedAt);
    if (Number.isFinite(age) && age < FX_TTL_MS) {
      return cached;
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return cached;
  }

  try {
    const data = (await fetchJsonWithTimeout(
      'https://api.frankfurter.dev/v1/latest?base=JPY&symbols=USD'
    )) as { date?: string; rates?: { USD?: number } };
    const rate = data?.rates?.USD;
    if (typeof rate === 'number' && rate > 0) {
      const info: FxRateInfo = {
        rate,
        date: data.date || new Date().toISOString().slice(0, 10),
        fetchedAt: new Date().toISOString(),
        source: 'frankfurter',
      };
      saveCachedRate(info);
      return info;
    }
  } catch {
    // fall through to secondary provider
  }

  try {
    const data = (await fetchJsonWithTimeout(
      'https://open.er-api.com/v6/latest/JPY'
    )) as { time_last_update_utc?: string; rates?: { USD?: number } };
    const rate = data?.rates?.USD;
    if (typeof rate === 'number' && rate > 0) {
      const info: FxRateInfo = {
        rate,
        date: new Date().toISOString().slice(0, 10),
        fetchedAt: new Date().toISOString(),
        source: 'er-api',
      };
      saveCachedRate(info);
      return info;
    }
  } catch {
    // ignore network failure and return stale cache if available
  }

  return cached;
}

export function formatJpyWithUsd(jpyAmount: number, jpyToUsd?: number | null): string {
  const yen = `¥${Math.round(jpyAmount).toLocaleString('en-US')}`;
  if (typeof jpyToUsd === 'number' && jpyToUsd > 0) {
    const usd = jpyAmount * jpyToUsd;
    return `${yen} (~$${usd.toFixed(2)})`;
  }
  return yen;
}
