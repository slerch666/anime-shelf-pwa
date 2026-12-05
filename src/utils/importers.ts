import type {
  CalendarRelease,
  CollectionItem,
  RegionCode,
  ReleaseFormat,
  ReleaseStatus,
} from '../types/models';
import { canonicalBarcodeKeys, classifyBarcode, cleanBarcode } from './barcode';
import { normalizeBaseTitle, normalizeFormat, normalizeRegion, normalizeTitle } from './normalize';

export type ImportFormatPreset =
  | 'auto'
  | 'mymovies_xml'
  | 'mymovies_csv'
  | 'bluray_com_csv'
  | 'clz_csv'
  | 'generic_csv'
  | 'json';

export interface ParsedSourceData {
  detectedFormat: Exclude<ImportFormatPreset, 'auto'>;
  headers: string[];
  rows: Array<Record<string, string>>;
}

export type TargetFieldKey =
  | 'title'
  | 'upc'
  | 'catalog'
  | 'format'
  | 'edition'
  | 'region'
  | 'distributor'
  | 'genres'
  | 'status'
  | 'purchaseDate'
  | 'pricePaid'
  | 'currency'
  | 'purchaseStore'
  | 'releaseDate'
  | 'notes';

export type ColumnMapping = Partial<Record<TargetFieldKey, string>>;

export interface ImportDefaults {
  status: ReleaseStatus;
  format: ReleaseFormat;
  region: RegionCode;
  currency: string;
}

export type DuplicateReason = 'none' | 'barcode_existing' | 'barcode_batch' | 'title_existing' | 'title_batch';

export type DuplicateStrategy = 'skip' | 'merge' | 'overwrite';

export interface ImportPreviewRow {
  rowIndex: number;
  selected: boolean;
  item: CollectionItem;
  genres: string;
  likelyAnime: boolean;
  animeReasons: string[];
  duplicateReason: DuplicateReason;
  matchedExistingId?: string;
  matchedExistingTitle?: string;
  matchedCalendarId?: string;
  matchedCalendarTitle?: string;
}

export const TARGET_FIELDS: Array<{ key: TargetFieldKey; label: string; required?: boolean }> = [
  { key: 'title', label: 'Title', required: true },
  { key: 'upc', label: 'UPC / EAN / JAN Barcode' },
  { key: 'catalog', label: 'Catalog Number' },
  { key: 'format', label: 'Format (4K UHD / Blu-ray / DVD)' },
  { key: 'edition', label: 'Edition (SteelBook / LE / etc.)' },
  { key: 'region', label: 'Region (US / JP / UK / Free)' },
  { key: 'distributor', label: 'Distributor / Studio' },
  { key: 'genres', label: 'Genres / Categories (Anime filter)' },
  { key: 'status', label: 'Status (Owned / Pre-ordered / Wishlist)' },
  { key: 'purchaseDate', label: 'Purchase Date' },
  { key: 'pricePaid', label: 'Price Paid' },
  { key: 'currency', label: 'Currency' },
  { key: 'purchaseStore', label: 'Store / Retailer' },
  { key: 'releaseDate', label: 'Release Date' },
  { key: 'notes', label: 'Notes' },
];

const FIELD_ALIASES: Record<TargetFieldKey, string[]> = {
  title: ['title', 'localtitle', 'local title', 'name', 'movietitle', 'movie title', 'series', 'originaltitle', 'original title'],
  upc: ['upc', 'ean', 'jan', 'barcode', 'eanupc', 'ean/upc', 'upc/jan', 'upcean', 'gtin', 'isbn'],
  catalog: ['catalog', 'catalogno', 'catalog no', 'catalog number', 'catno', 'sku', 'productcode'],
  format: ['format', 'type', 'mediatype', 'media type', 'disctype', 'disc type'],
  edition: ['edition', 'editionname', 'edition name', 'variant', 'packaging', 'boxset', 'box set'],
  region: ['region', 'country', 'regioncode', 'region code', 'territory', 'market'],
  distributor: ['distributor', 'studio', 'studios', 'publisher', 'label', 'brand'],
  genres: ['genres', 'genre', 'categories', 'category', 'tags', 'tag'],
  status: ['status', 'collectionstatus', 'collection status', 'group', 'owned'],
  purchaseDate: ['purchasedate', 'purchase date', 'dateadded', 'date added', 'boughtdate', 'bought date', 'acquired'],
  pricePaid: ['purchaseprice', 'purchase price', 'pricepaid', 'price paid', 'price', 'cost', 'paid'],
  currency: ['currency', 'curr'],
  purchaseStore: ['purchasestore', 'purchase store', 'purchaseplace', 'purchase place', 'store', 'retailer', 'shop', 'vendor'],
  releaseDate: ['releasedate', 'release date', 'streetdate', 'street date', 'productionyear', 'year'],
  notes: ['notes', 'note', 'comment', 'comments', 'description', 'memo'],
};

export function detectDelimiter(text: string): string {
  const firstLine = (text.split(/\r?\n/)[0] || '').trim();
  const tabs = (firstLine.match(/\t/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

export function parseDelimitedText(input: string, forcedDelimiter?: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = forcedDelimiter || detectDelimiter(text);
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) records.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) records.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) records.push(row);
  }

  if (records.length === 0) return { headers: [], rows: [] };

  const headers = records[0].map((h, idx) => h || `Column_${idx + 1}`);
  const rows = records.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });

  return { headers, rows };
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  if (!m) return '';
  // Strip any inner nested tags if a parent tag was accidentally matched
  const inner = m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return decodeXmlEntities(inner);
}

function getDirectElementText(parent: Element, tagNames: string[]): string {
  for (const tag of tagNames) {
    // Prefer direct child element first, then deep descendant
    for (const child of Array.from(parent.children)) {
      if (child.tagName.toLowerCase() === tag.toLowerCase()) {
        const val = (child.textContent || '').trim();
        if (val) return val;
      }
    }
    const found = parent.getElementsByTagName(tag);
    if (found.length > 0) {
      const val = (found[0].textContent || '').trim();
      if (val) return val;
    }
  }
  return '';
}

function extractXmlList(block: string, itemTag: string): string[] {
  const re = new RegExp(`<${itemTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${itemTag}>`, 'gi');
  const values: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    const val = decodeXmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (val) values.push(val);
  }
  return values;
}

function getJoinedTagTexts(parent: Element, itemTagNames: string[]): string {
  const values: string[] = [];
  for (const tag of itemTagNames) {
    const els = parent.getElementsByTagName(tag);
    for (const el of Array.from(els)) {
      const val = (el.textContent || '').trim();
      if (val && !values.includes(val)) values.push(val);
    }
  }
  return values.join(', ');
}

export function parseMyMoviesXml(xmlText: string): Array<Record<string, string>> {
  const cleaned = xmlText.replace(/^\uFEFF/, '').trim();
  const xmlFields = [
    'LocalTitle',
    'OriginalTitle',
    'SortTitle',
    'Barcode',
    'Type',
    'MediaType',
    'Country',
    'Edition',
    'Studio',
    'Studios',
    'PurchaseDate',
    'PurchasePrice',
    'PurchasePlace',
    'Group',
    'Notes',
    'Description',
    'ProductionYear',
    'ReleaseDate',
    'Watched',
  ];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(cleaned, 'application/xml');
    if (!doc.querySelector('parsererror')) {
      const titleEls = Array.from(doc.querySelectorAll('Titles > Title, Collection > Title, Title'));
      // Keep only top-level Title records (not nested <Title> inside another <Title> if present)
      const topTitles = titleEls.filter((el) => !el.parentElement || el.parentElement.tagName.toLowerCase() !== 'title');
      if (topTitles.length > 0) {
        return topTitles.map((el) => {
          const row: Record<string, string> = {};
          row.LocalTitle = getDirectElementText(el, ['LocalTitle', 'OriginalTitle', 'SortTitle', 'TitleName']);
          row.OriginalTitle = getDirectElementText(el, ['OriginalTitle']);
          row.Barcode = getDirectElementText(el, ['Barcode', 'UPC', 'EAN']);
          row.Type = getDirectElementText(el, ['Type', 'MediaType']);
          row.Country = getDirectElementText(el, ['Country', 'Region']);
          row.Edition = getDirectElementText(el, ['Edition']);
          row.Studio = getJoinedTagTexts(el, ['Studio']) || getDirectElementText(el, ['Studios']);
          row.Genres = getJoinedTagTexts(el, ['Genre', 'Category']) || getDirectElementText(el, ['Genres', 'Categories']);
          row.PurchaseDate = getDirectElementText(el, ['PurchaseDate']);
          row.PurchasePrice = getDirectElementText(el, ['PurchasePrice']);
          row.PurchasePlace = getDirectElementText(el, ['PurchasePlace']);
          row.Group = getDirectElementText(el, ['Group', 'CollectionStatus']);
          row.Notes = getDirectElementText(el, ['Notes', 'Description']);
          row.ReleaseDate = getDirectElementText(el, ['ReleaseDate', 'ProductionYear']);
          return row;
        }).filter((r) => Boolean(r.LocalTitle || r.OriginalTitle || r.Barcode));
      }
    }
  }

  // Regex fallback for non-DOM environments (Node / Vitest)
  const blocks = cleaned.match(/<Title(?:\s[^>]*)?>[\s\S]*?<\/Title>/gi) || [];
  const rows: Array<Record<string, string>> = [];
  for (const block of blocks) {
    const row: Record<string, string> = {};
    for (const tag of xmlFields) {
      const val = extractXmlTag(block, tag);
      if (val) row[tag] = val;
    }
    const studioList = extractXmlList(block, 'Studio');
    if (studioList.length > 0) row.Studio = studioList.join(', ');
    else if (!row.Studio && row.Studios) row.Studio = row.Studios;

    const genreList = [
      ...extractXmlList(block, 'Genre'),
      ...extractXmlList(block, 'Category'),
    ];
    if (genreList.length > 0) {
      row.Genres = Array.from(new Set(genreList)).join(', ');
    } else {
      const fallbackGenres = extractXmlTag(block, 'Genres') || extractXmlTag(block, 'Categories');
      if (fallbackGenres) row.Genres = fallbackGenres;
    }

    if (!row.LocalTitle && row.OriginalTitle) row.LocalTitle = row.OriginalTitle;
    if (!row.Type && row.MediaType) row.Type = row.MediaType;
    if (!row.Notes && row.Description) row.Notes = row.Description;
    if (!row.ReleaseDate && row.ProductionYear) row.ReleaseDate = row.ProductionYear;
    if (row.LocalTitle || row.OriginalTitle || row.Barcode) {
      rows.push(row);
    }
  }
  return rows;
}

export function detectImportFormat(filename: string, content: string): Exclude<ImportFormatPreset, 'auto'> {
  const lowerName = (filename || '').toLowerCase();
  const trimmed = content.replace(/^\uFEFF/, '').trim();

  if (lowerName.endsWith('.xml') || trimmed.startsWith('<?xml') || /<(Titles|Collection|Title)\b/i.test(trimmed.slice(0, 400))) {
    return 'mymovies_xml';
  }
  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return 'json';
  }

  const firstLine = (trimmed.split(/\r?\n/)[0] || '').toLowerCase();
  if (firstLine.includes('localtitle') || firstLine.includes('local title') || firstLine.includes('purchaseplace') || firstLine.includes('purchase place')) {
    return 'mymovies_csv';
  }
  if (firstLine.includes('ean/upc') || (firstLine.includes('date added') && firstLine.includes('retailer'))) {
    return 'bluray_com_csv';
  }
  if (firstLine.includes('box set') || firstLine.includes('collection status') || firstLine.includes('purchase store')) {
    return 'clz_csv';
  }
  return 'generic_csv';
}

export function parseImportSource(
  content: string,
  filename = '',
  preset: ImportFormatPreset = 'auto'
): ParsedSourceData {
  const detectedFormat = preset === 'auto' ? detectImportFormat(filename, content) : preset;

  if (detectedFormat === 'mymovies_xml') {
    const rows = parseMyMoviesXml(content);
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [
      'LocalTitle', 'OriginalTitle', 'Barcode', 'Type', 'Country', 'Edition',
      'Studio', 'PurchaseDate', 'PurchasePrice', 'PurchasePlace', 'Group', 'Notes', 'ReleaseDate',
    ];
    return { detectedFormat, headers, rows };
  }

  if (detectedFormat === 'json') {
    const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
    const rawArr: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.items)
        ? parsed.items
        : [];
    const headerSet = new Set<string>();
    const rows = rawArr.map((entry) => {
      const row: Record<string, string> = {};
      for (const [k, v] of Object.entries(entry || {})) {
        headerSet.add(k);
        row[k] = v === null || v === undefined ? '' : String(v);
      }
      return row;
    });
    return { detectedFormat, headers: Array.from(headerSet), rows };
  }

  const { headers, rows } = parseDelimitedText(content);
  return { detectedFormat, headers, rows };
}

export function autoMapColumns(headers: string[], _preset?: ImportFormatPreset): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedHeaders = headers.map((h) => ({
    original: h,
    clean: h.toLowerCase().replace(/[^a-z0-9/ ]+/g, '').trim(),
    compact: h.toLowerCase().replace(/[^a-z0-9]+/g, ''),
  }));

  for (const field of TARGET_FIELDS) {
    const aliases = FIELD_ALIASES[field.key];
    // Exact compact match first
    let found = normalizedHeaders.find(
      (h) => aliases.includes(h.clean) || aliases.includes(h.compact)
    );
    // Partial substring match second
    if (!found) {
      found = normalizedHeaders.find((h) =>
        aliases.some((alias) => alias.length >= 4 && h.compact.includes(alias.replace(/[^a-z0-9]/g, '')))
      );
    }
    if (found) {
      mapping[field.key] = found.original;
    }
  }

  return mapping;
}

function normalizeImportedStatus(raw: string | undefined, fallback: ReleaseStatus): ReleaseStatus {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return fallback;
  if (s.includes('pre') && s.includes('order')) return 'preordered';
  if (s.includes('wish') || s.includes('want')) return 'wishlist';
  if (s.includes('skip') || s.includes('ignored') || s.includes('sold')) return 'skip';
  if (s.includes('own') || s.includes('in collection') || s === 'for sale' || s === 'collection') return 'owned';
  return fallback;
}

function parsePriceAndCurrency(rawPrice: string | undefined, rawCurrency: string | undefined, defaultCurrency: string): { pricePaid: string; currency: string } {
  const text = (rawPrice || '').trim();
  let currency = (rawCurrency || '').trim().toUpperCase();
  if (!currency) {
    if (text.includes('¥') || /jpy/i.test(text)) currency = 'JPY';
    else if (text.includes('£') || /gbp/i.test(text)) currency = 'GBP';
    else if (text.includes('€') || /eur/i.test(text)) currency = 'EUR';
    else currency = defaultCurrency;
  }
  const numeric = text.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  return { pricePaid: numeric, currency };
}

function normalizeDateString(raw: string | undefined): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{4}$/.test(s)) return `${s}-01-01`;
  const mdy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (mdy) {
    let year = Number(mdy[3]);
    if (year < 100) year += 2000;
    const month = String(Number(mdy[1])).padStart(2, '0');
    const day = String(Number(mdy[2])).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return s;
}

function extractEditionHint(rawEdition: string, title: string): string {
  if (rawEdition.trim()) return rawEdition.trim();
  if (/steel\s*book/i.test(title)) return 'SteelBook';
  if (/collector['’]?s\s+edition|limited\s+edition/i.test(title)) return 'LE';
  return '';
}

function makeItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp-${crypto.randomUUID()}`;
  }
  return `imp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildImportPreview(
  rows: Array<Record<string, string>>,
  mapping: ColumnMapping,
  defaults: ImportDefaults,
  existingItems: CollectionItem[],
  calendarReleases: CalendarRelease[]
): ImportPreviewRow[] {
  const activeExisting = existingItems.filter((item) => !item.deleted);

  // Build barcode -> existing item index
  const existingByBarcode = new Map<string, CollectionItem>();
  const existingByTitleKey = new Map<string, CollectionItem>();

  for (const item of activeExisting) {
    for (const key of canonicalBarcodeKeys(item.upc)) {
      existingByBarcode.set(key, item);
    }
    const titleKey = `${normalizeBaseTitle(item.title)}|${item.format}|${item.region}`;
    existingByTitleKey.set(titleKey, item);
  }

  // Build calendar lookups
  const calendarByBarcode = new Map<string, CalendarRelease>();
  const calendarByExactTitle = new Map<string, CalendarRelease>();
  for (const rel of calendarReleases) {
    for (const key of canonicalBarcodeKeys(rel.upc)) {
      calendarByBarcode.set(key, rel);
    }
    calendarByExactTitle.set(normalizeTitle(rel.title), rel);
  }

  const batchBarcodes = new Set<string>();
  const batchTitleKeys = new Set<string>();
  const nowIso = new Date().toISOString();
  const preview: ImportPreviewRow[] = [];

  rows.forEach((rawRow, idx) => {
    const get = (field: TargetFieldKey) => (mapping[field] ? (rawRow[mapping[field]!] || '').trim() : '');

    const title = get('title');
    if (!title) return;

    const rawUpc = get('upc');
    const upcDigits = cleanBarcode(rawUpc);
    const barcodeInfo = classifyBarcode(upcDigits);

    const rawRegion = get('region');
    const region: RegionCode = rawRegion
      ? normalizeRegion(rawRegion)
      : upcDigits
        ? barcodeInfo.region
        : defaults.region;

    const rawFormat = get('format');
    const format: ReleaseFormat = rawFormat
      ? normalizeFormat(rawFormat)
      : normalizeFormat(title) !== 'Other' && /(4k|uhd|blu|dvd)/i.test(title)
        ? normalizeFormat(title)
        : defaults.format;

    const catalog = get('catalog');
    const edition = extractEditionHint(get('edition'), title);
    const distributor = get('distributor');
    const genres = get('genres');
    const status = normalizeImportedStatus(get('status'), defaults.status);
    const purchaseDate = normalizeDateString(get('purchaseDate'));
    const releaseDate = normalizeDateString(get('releaseDate'));
    const defaultCurr = upcDigits ? barcodeInfo.currency : defaults.currency;
    const { pricePaid, currency } = parsePriceAndCurrency(get('pricePaid'), get('currency'), defaultCurr);
    const purchaseStore = get('purchaseStore');
    const notes = get('notes');

    // Link with CalendarRelease if matching barcode or title
    let calMatch: CalendarRelease | undefined;
    for (const key of canonicalBarcodeKeys(upcDigits)) {
      calMatch = calendarByBarcode.get(key);
      if (calMatch) break;
    }
    if (!calMatch) {
      calMatch = calendarByExactTitle.get(normalizeTitle(title));
    }

    const baseTitle = normalizeBaseTitle(title);
    const titleKey = `${baseTitle}|${format}|${region}`;

    // Deduplication check: existing barcode -> batch barcode -> existing title+fmt+reg -> batch title+fmt+reg
    let duplicateReason: DuplicateReason = 'none';
    let matchedExisting: CollectionItem | undefined;

    for (const key of canonicalBarcodeKeys(upcDigits)) {
      if (existingByBarcode.has(key)) {
        duplicateReason = 'barcode_existing';
        matchedExisting = existingByBarcode.get(key);
        break;
      }
      if (batchBarcodes.has(key)) {
        duplicateReason = 'barcode_batch';
        break;
      }
    }

    if (duplicateReason === 'none') {
      if (existingByTitleKey.has(titleKey)) {
        duplicateReason = 'title_existing';
        matchedExisting = existingByTitleKey.get(titleKey);
      } else if (batchTitleKeys.has(titleKey)) {
        duplicateReason = 'title_batch';
      }
    }

    for (const key of canonicalBarcodeKeys(upcDigits)) {
      batchBarcodes.add(key);
    }
    batchTitleKeys.add(titleKey);

    const resolvedDistributor = distributor || calMatch?.distributor || '';
    const animeReasons = detectAnimeSignals({
      calMatch,
      genres,
      distributor: resolvedDistributor,
      barcodeType: barcodeInfo.type,
    });

    const item: CollectionItem = {
      id: makeItemId(),
      status,
      source: 'import',
      calendarId: calMatch?.id,
      seriesKey: calMatch?.seriesKey,
      title,
      normalizedTitle: baseTitle,
      distributor: resolvedDistributor,
      format,
      edition: edition || calMatch?.edition || '',
      region,
      upc: upcDigits,
      catalog: catalog || calMatch?.catalog || '',
      releaseDate: releaseDate || (calMatch && !calMatch.isUndated ? calMatch.date : ''),
      storeUrl: calMatch?.link || '',
      purchaseDate,
      pricePaid,
      currency,
      purchaseStore,
      notes,
      isLiveAction: calMatch?.isLiveAction || false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    preview.push({
      rowIndex: idx + 1,
      selected: duplicateReason === 'none',
      item,
      genres,
      likelyAnime: animeReasons.length > 0,
      animeReasons,
      duplicateReason,
      matchedExistingId: matchedExisting?.id,
      matchedExistingTitle: matchedExisting?.title,
      matchedCalendarId: calMatch?.id,
      matchedCalendarTitle: calMatch?.title,
    });
  });

  return preview;
}

const ANIME_GENRE_RE = /\banime\b|japanese\s+animation/i;
const ANIME_STUDIO_LABEL_RE =
  /\b(?:gkids|sentai(?:\s+filmworks)?|crunchyroll|funimation|discotek|aniplex|viz\s*media|anime\s+limited|alltheanime|all\s+the\s+anime|mvm|media\s+blasters|animeigo|right\s*stuf|nozomi|section23|maiden\s+japan|bandai\s+(?:visual|entertainment)|geneon|adv\s+films|manga\s+entertainment|studio\s+ghibli|kyoto\s+animation|madhouse|ufotable|mappa|wit\s+studio|bones|studio\s+trigger|production\s+i\.?g\.?|science\s+saru|studio\s+chizu|studio\s+khara|studio\s+ponoc|toei\s+animation|sunrise|cloverworks|a-1\s+pictures|shaft|gainax|p\.?a\.?\s*works|comix\s+wave|nippon\s+animation|tms\s+entertainment)\b/i;

export function detectAnimeSignals(input: {
  calMatch?: CalendarRelease;
  genres: string;
  distributor: string;
  barcodeType: string;
}): string[] {
  const reasons: string[] = [];
  if (input.calMatch && !input.calMatch.isLiveAction) {
    reasons.push('Calendar');
  }
  if (input.genres && ANIME_GENRE_RE.test(input.genres)) {
    reasons.push('Genre: Anime');
  }
  if (input.distributor && ANIME_STUDIO_LABEL_RE.test(input.distributor)) {
    reasons.push('Anime Label');
  }
  if (input.barcodeType === 'JAN (Japan)') {
    reasons.push('JP JAN');
  }
  return reasons;
}

export interface ApplyImportResult {
  items: CollectionItem[];
  added: number;
  updated: number;
  skipped: number;
}

export function applyImport(
  previewRows: ImportPreviewRow[],
  strategy: DuplicateStrategy,
  existingItems: CollectionItem[]
): ApplyImportResult {
  const next = existingItems.map((it) => ({ ...it }));
  const indexById = new Map<string, number>();
  next.forEach((it, idx) => indexById.set(it.id, idx));

  const nowIso = new Date().toISOString();
  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const row of previewRows) {
    if (!row.selected) {
      skipped++;
      continue;
    }

    if (row.duplicateReason === 'barcode_batch' || row.duplicateReason === 'title_batch') {
      if (strategy === 'skip') {
        skipped++;
        continue;
      }
    }

    if (row.matchedExistingId && indexById.has(row.matchedExistingId)) {
      if (strategy === 'skip') {
        skipped++;
        continue;
      }
      const idx = indexById.get(row.matchedExistingId)!;
      const prev = next[idx];
      if (strategy === 'merge') {
        next[idx] = {
          ...prev,
          upc: prev.upc || row.item.upc,
          catalog: prev.catalog || row.item.catalog,
          distributor: prev.distributor || row.item.distributor,
          edition: prev.edition || row.item.edition,
          releaseDate: prev.releaseDate || row.item.releaseDate,
          storeUrl: prev.storeUrl || row.item.storeUrl,
          calendarId: prev.calendarId || row.item.calendarId,
          seriesKey: prev.seriesKey || row.item.seriesKey,
          purchaseDate: prev.purchaseDate || row.item.purchaseDate,
          pricePaid: prev.pricePaid || row.item.pricePaid,
          currency: prev.currency || row.item.currency,
          purchaseStore: prev.purchaseStore || row.item.purchaseStore,
          notes: prev.notes || row.item.notes,
          updatedAt: nowIso,
        };
        updated++;
      } else if (strategy === 'overwrite') {
        next[idx] = {
          ...row.item,
          id: prev.id,
          createdAt: prev.createdAt,
          updatedAt: nowIso,
        };
        updated++;
      }
    } else {
      next.push(row.item);
      indexById.set(row.item.id, next.length - 1);
      added++;
    }
  }

  return { items: next, added, updated, skipped };
}
