export type ReleaseFormat = '4K UHD' | 'Blu-ray' | 'DVD' | 'CD' | 'Vinyl' | 'Book' | 'Multi' | 'Other';

export type RegionCode = 'US' | 'JP' | 'UK' | 'Free' | 'Other';

export type ReleaseStatus = 'owned' | 'preordered' | 'wishlist' | 'skip';

export type CollectionSource = 'calendar' | 'manual' | 'scan' | 'import';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface RawAnimeReleaseData {
  series: Array<[string, string, string, string, string?]>;
  publishers: string[];
  data: Array<
    [
      number,         // 0: series index
      string,         // 1: store link
      number,         // 2: publisher index
      string,         // 3: title
      string,         // 4: volume
      number,         // 5: format enum index (0='', 1=4K UHD, 2=Blu-ray, 3=DVD, 4=Multi)
      string,         // 6: code (UPC or catalog)
      string,         // 7: YYYY-MM-DD (0001-01-01 = undated sentinel)
      string,         // 8: catalog
      string,         // 9: region
      string,         // 10: edition
      (number | null)?, // 11: price (JPY for JP releases)
      string?,        // 12: currency ('JPY')
      string?,        // 13: subs ('eng' | 'none' | '')
      string?,        // 14: englishTitle (CDJapan English product title)
      string?,        // 15: discRegion ('Free', 'A', etc.)
      string?,        // 16: altLink (CDJapan international buy link)
      string?         // 17: titleMT (machine-translated title, only when no official one)
    ]
  >;
}

export type SubtitleStatus = 'eng' | 'none' | '';

export interface CalendarRelease {
  id: string;
  seriesKey: string;
  seriesTitle: string;
  englishSeriesTitle: string;
  englishTitle: string;
  titleMT: string;
  title: string;
  volume: string;
  distributor: string;
  format: ReleaseFormat;
  upc: string;
  catalog: string;
  region: RegionCode;
  rawRegion: string;
  discRegion: string;
  edition: string;
  date: string; // YYYY-MM-DD
  isUndated: boolean;
  link: string;
  altLink: string;
  price: number | null;
  currency: string;
  subs: SubtitleStatus;
  origin: string;
  category: string;
  isLiveAction: boolean;
  normalizedBaseTitle: string;
}

export interface CollectionItem {
  id: string;
  status: ReleaseStatus;
  source: CollectionSource;
  calendarId?: string;
  seriesKey?: string;
  title: string;
  normalizedTitle: string;
  distributor: string;
  format: ReleaseFormat;
  edition: string;
  region: RegionCode;
  upc: string;
  catalog: string;
  releaseDate: string;
  storeUrl: string;
  purchaseDate: string;
  pricePaid: string;
  currency: string;
  purchaseStore: string;
  notes: string;
  isLiveAction?: boolean;
  createdAt: string;
  updatedAt: string;
  deleted?: boolean;
}

export interface AppSettings {
  dataUrl: string;
  theme: ThemePreference;
  hideLiveAction: boolean;
  hideOwned: boolean;
  hidePreordered: boolean;
  hideSkipped: boolean;
  onlyEngSubs: boolean;
  googleClientId: string;
  spreadsheetId: string;
  autoSync: boolean;
  lastSyncedAt: string;
}

export interface SyncStatusState {
  state: 'idle' | 'syncing' | 'synced' | 'error' | 'offline';
  message?: string;
  lastStats?: {
    pushed: number;
    pulled: number;
    total: number;
  };
}

export interface MaayaRelease {
  id: string;
  sku: string;
  title: string;
  titleEn: string;
  titleEnMT: boolean;
  format: ReleaseFormat;
  edition: string;
  date: string;
  price: number | null;
  currency: string;
  catalog: string;
  label: string;
  hmvUrl: string;
  cdjapanUrl: string;
  firstSeen: string;
}

export interface MaayaFeedPayload {
  artist: string;
  artistEn: string;
  updatedAt: string;
  rssUrl: string;
  items: MaayaRelease[];
}

export type ActiveTab = 'calendar' | 'maaya' | 'collection' | 'scan' | 'import' | 'settings';
