import type { CollectionItem } from '../types/models';
import { barcodesMatch } from '../utils/barcode';
import { normalizeBaseTitle, normalizeFormat, normalizeRegion } from '../utils/normalize';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const TRACKER_SPREADSHEET_TITLE = 'Anime Shelf Collection';
export const TRACKER_SHEET_TAB = 'Collection';

export const SHEET_COLUMNS = [
  'id',
  'status',
  'source',
  'calendarId',
  'seriesKey',
  'title',
  'normalizedTitle',
  'distributor',
  'format',
  'edition',
  'region',
  'upc',
  'catalog',
  'releaseDate',
  'storeUrl',
  'purchaseDate',
  'pricePaid',
  'currency',
  'purchaseStore',
  'notes',
  'isLiveAction',
  'createdAt',
  'updatedAt',
  'deleted',
] as const;

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (error: { type: string; message?: string }) => void;
          }) => GoogleTokenClient;
        };
      };
    };
  }
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Identity Services requires a browser environment.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services script.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    const timeout = window.setTimeout(() => {
      gisLoadPromise = null;
      reject(new Error('Timed out loading Google Identity Services. Check network connection.'));
    }, 15000);

    script.onload = () => {
      window.clearTimeout(timeout);
      if (window.google?.accounts?.oauth2) {
        resolve();
      } else {
        gisLoadPromise = null;
        reject(new Error('Google Identity Services loaded but oauth2 API was unavailable.'));
      }
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services (offline or blocked).'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestGoogleAccessToken(
  clientId: string,
  prompt: '' | 'consent' | 'select_account' = ''
): Promise<{ accessToken: string; expiresIn: number }> {
  const cleanClientId = clientId.trim();
  if (!cleanClientId) {
    throw new Error('Please enter your Google OAuth Client ID in Settings first.');
  }

  await loadGoogleIdentityServices();

  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google OAuth client is unavailable.'));
      return;
    }

    const client = oauth2.initTokenClient({
      client_id: cleanClientId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google sign-in did not return an access token.'));
          return;
        }
        resolve({
          accessToken: resp.access_token,
          expiresIn: Number(resp.expires_in || 3600),
        });
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Google sign-in popup was closed or blocked.'));
      },
    });

    client.requestAccessToken({ prompt });
  });
}

export function serializeItemToRow(item: CollectionItem): string[] {
  return [
    item.id,
    item.status,
    item.source,
    item.calendarId || '',
    item.seriesKey || '',
    item.title,
    item.normalizedTitle || normalizeBaseTitle(item.title),
    item.distributor || '',
    item.format,
    item.edition || '',
    item.region,
    item.upc || '',
    item.catalog || '',
    item.releaseDate || '',
    item.storeUrl || '',
    item.purchaseDate || '',
    item.pricePaid || '',
    item.currency || 'USD',
    item.purchaseStore || '',
    item.notes || '',
    item.isLiveAction ? 'true' : 'false',
    item.createdAt,
    item.updatedAt,
    item.deleted ? 'true' : 'false',
  ];
}

export function deserializeRowToItem(row: string[]): CollectionItem | null {
  const get = (idx: number) => (row[idx] ?? '').trim();
  const id = get(0);
  const title = get(5);
  if (!id || !title) return null;

  const statusRaw = get(1);
  const status =
    statusRaw === 'owned' || statusRaw === 'preordered' || statusRaw === 'wishlist' || statusRaw === 'skip'
      ? statusRaw
      : 'owned';

  const sourceRaw = get(2);
  const source =
    sourceRaw === 'calendar' || sourceRaw === 'manual' || sourceRaw === 'scan' || sourceRaw === 'import'
      ? sourceRaw
      : 'manual';

  const now = new Date().toISOString();
  return {
    id,
    status,
    source,
    calendarId: get(3) || undefined,
    seriesKey: get(4) || undefined,
    title,
    normalizedTitle: get(6) || normalizeBaseTitle(title),
    distributor: get(7),
    format: normalizeFormat(get(8)),
    edition: get(9),
    region: normalizeRegion(get(10)),
    upc: get(11),
    catalog: get(12),
    releaseDate: get(13),
    storeUrl: get(14),
    purchaseDate: get(15),
    pricePaid: get(16),
    currency: get(17) || 'USD',
    purchaseStore: get(18),
    notes: get(19),
    isLiveAction: get(20).toLowerCase() === 'true',
    createdAt: get(21) || now,
    updatedAt: get(22) || now,
    deleted: get(23).toLowerCase() === 'true',
  };
}

function parseTimestamp(iso: string | undefined): number {
  const ms = Date.parse(iso || '');
  return Number.isNaN(ms) ? 0 : ms;
}

function findMatchingIndex(items: CollectionItem[], candidate: CollectionItem): number {
  const byId = items.findIndex((x) => x.id === candidate.id);
  if (byId !== -1) return byId;

  if (candidate.calendarId) {
    const byCal = items.findIndex((x) => x.calendarId && x.calendarId === candidate.calendarId);
    if (byCal !== -1) return byCal;
  }

  if (candidate.upc) {
    const byUpc = items.findIndex((x) => x.upc && barcodesMatch(x.upc, candidate.upc));
    if (byUpc !== -1) return byUpc;
  }

  return -1;
}

export interface MergeResult {
  mergedItems: CollectionItem[];
  pulled: number;
  pushed: number;
}

/**
 * Deterministic Last-Write-Wins (LWW) two-way merge between local and remote
 * sheet rows, respecting `deleted` tombstones and cross-device calendarId/UPC links.
 */
export function mergeCollections(
  localItems: CollectionItem[],
  remoteItems: CollectionItem[]
): MergeResult {
  const merged = localItems.map((item) => ({ ...item }));
  let pulled = 0;
  let pushed = 0;

  const remoteMatchedIds = new Set<string>();

  for (const remote of remoteItems) {
    const idx = findMatchingIndex(merged, remote);
    if (idx === -1) {
      merged.push({ ...remote });
      remoteMatchedIds.add(remote.id);
      pulled++;
      continue;
    }

    const local = merged[idx];
    remoteMatchedIds.add(remote.id);
    const localTime = parseTimestamp(local.updatedAt);
    const remoteTime = parseTimestamp(remote.updatedAt);

    if (remoteTime > localTime) {
      merged[idx] = {
        ...remote,
        id: local.id, // preserve local primary ID stability if matched by calendarId/UPC
      };
      pulled++;
    } else if (localTime > remoteTime) {
      pushed++;
    }
  }

  for (const local of localItems) {
    const matchedRemote = remoteItems.some(
      (r) =>
        remoteMatchedIds.has(r.id) &&
        (r.id === local.id ||
          (Boolean(local.calendarId) && r.calendarId === local.calendarId) ||
          (Boolean(local.upc) && barcodesMatch(local.upc, r.upc)))
    );
    if (!matchedRemote) {
      pushed++;
    }
  }

  merged.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));

  return { mergedItems: merged, pulled, pushed };
}

async function googleFetchJson<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) detail = `${detail}: ${errBody.error.message}`;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export async function findExistingSpreadsheets(
  accessToken: string
): Promise<Array<{ id: string; name: string; modifiedTime?: string }>> {
  const q = encodeURIComponent(
    `name='${TRACKER_SPREADSHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`;
  const data = await googleFetchJson<{ files?: Array<{ id: string; name: string; modifiedTime?: string }> }>(
    url,
    accessToken
  );
  return data.files || [];
}

export async function createTrackerSpreadsheet(
  accessToken: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const created = await googleFetchJson<{ spreadsheetId: string; spreadsheetUrl: string }>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: TRACKER_SPREADSHEET_TITLE },
        sheets: [
          {
            properties: {
              title: TRACKER_SHEET_TAB,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        ],
      }),
    }
  );

  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}/values/${TRACKER_SHEET_TAB}!A1:X1?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `${TRACKER_SHEET_TAB}!A1:X1`,
        majorDimension: 'ROWS',
        values: [Array.from(SHEET_COLUMNS)],
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
  };
}

export async function syncWithGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  localItems: CollectionItem[]
): Promise<{
  mergedItems: CollectionItem[];
  stats: { pushed: number; pulled: number; total: number };
}> {
  const cleanSheetId = spreadsheetId.trim();
  if (!cleanSheetId) {
    throw new Error('Spreadsheet ID is missing. Create or enter a Spreadsheet ID first.');
  }

  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanSheetId)}/values/${TRACKER_SHEET_TAB}!A1:X`;
  const sheetData = await googleFetchJson<{ values?: string[][] }>(readUrl, accessToken);
  const allRows = sheetData.values || [];

  // Row 0 is header if present
  const remoteRows = allRows.length > 1 ? allRows.slice(1) : [];
  const remoteItems = remoteRows
    .map(deserializeRowToItem)
    .filter((item): item is CollectionItem => item !== null);

  const { mergedItems, pulled, pushed } = mergeCollections(localItems, remoteItems);

  // Clear existing sheet contents cleanly before writing canonical header + merged rows
  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanSheetId)}/values/${TRACKER_SHEET_TAB}!A1:X:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const values: string[][] = [
    Array.from(SHEET_COLUMNS),
    ...mergedItems.map(serializeItemToRow),
  ];

  const writeRange = `${TRACKER_SHEET_TAB}!A1:X${values.length}`;
  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanSheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: writeRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  return {
    mergedItems,
    stats: {
      pushed,
      pulled,
      total: mergedItems.filter((it) => !it.deleted).length,
    },
  };
}
