import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Copy,
  ExternalLink,
  Pencil,
  RefreshCw,
  Rss,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  CollectionItem,
  MaayaFeedPayload,
  MaayaRelease,
  ReleaseFormat,
  ReleaseStatus,
} from '../types/models';
import { formatJpyWithUsd } from '../services/fxService';
import {
  findMaayaCollectionMatch,
  getMaayaNotifyEnabled,
  setMaayaNotifyEnabled,
} from '../services/maayaService';

interface MaayaViewProps {
  feed: MaayaFeedPayload | null;
  collection: CollectionItem[];
  loading: boolean;
  error?: string;
  fromCache: boolean;
  jpyToUsd: number | null;
  unseenSkus: Set<string>;
  onRefresh: () => void;
  onMarkAllSeen: () => void;
  onSetStatus: (release: MaayaRelease, status: ReleaseStatus) => void;
  onEditItem: (item: CollectionItem) => void;
}

const MAAYA_FORMATS: ReleaseFormat[] = ['Blu-ray', '4K UHD', 'DVD', 'CD', 'Vinyl', 'Book'];

const MONTH_SHORT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  timeZone: 'UTC',
});

function getDateParts(dateStr: string): { month: string; day: string; year: string } {
  if (!dateStr) return { month: 'TBD', day: '—', year: 'New' };
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m) return { month: 'TBD', day: '—', year: 'New' };
  const dt = new Date(Date.UTC(y, m - 1, d || 1));
  return {
    month: MONTH_SHORT.format(dt),
    day: String(d || 1).padStart(2, '0'),
    year: String(y),
  };
}

export const MaayaView: React.FC<MaayaViewProps> = ({
  feed,
  collection,
  loading,
  error,
  fromCache,
  jpyToUsd,
  unseenSkus,
  onRefresh,
  onMarkAllSeen,
  onSetStatus,
  onEditItem,
}) => {
  const [search, setSearch] = useState('');
  const [selectedFormats, setSelectedFormats] = useState<ReleaseFormat[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'tracked' | ReleaseStatus>('ALL');
  const [hideSkipped, setHideSkipped] = useState(true);
  const [copiedRss, setCopiedRss] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(() => getMaayaNotifyEnabled());
  const [notifyHint, setNotifyHint] = useState('');

  const items = feed?.items || [];

  const stats = useMemo(() => {
    let owned = 0;
    let preordered = 0;
    let wishlist = 0;
    for (const item of items) {
      const m = findMaayaCollectionMatch(item, collection);
      if (m?.status === 'owned') owned += 1;
      else if (m?.status === 'preordered') preordered += 1;
      else if (m?.status === 'wishlist') wishlist += 1;
    }
    return { owned, preordered, wishlist };
  }, [items, collection]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((rel) => {
      if (selectedFormats.length > 0 && !selectedFormats.includes(rel.format)) return false;
      const match = findMaayaCollectionMatch(rel, collection);
      if (hideSkipped && match?.status === 'skip' && statusFilter !== 'skip') return false;
      if (statusFilter === 'tracked' && (!match || match.status === 'skip')) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'tracked' &&
        match?.status !== statusFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${rel.title} ${rel.titleEn} ${rel.format} ${rel.catalog} ${rel.label} ${rel.edition}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, collection, search, selectedFormats, statusFilter, hideSkipped]);

  const toggleFormat = (fmt: ReleaseFormat) => {
    setSelectedFormats((prev) =>
      prev.includes(fmt) ? prev.filter((x) => x !== fmt) : [...prev, fmt]
    );
  };

  const handleToggleNotify = async () => {
    setNotifyHint('');
    if (notifyEnabled) {
      setMaayaNotifyEnabled(false);
      setNotifyEnabled(false);
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifyHint('Browser notifications are not supported on this device — use the RSS feed instead.');
      return;
    }
    if (Notification.permission === 'granted') {
      setMaayaNotifyEnabled(true);
      setNotifyEnabled(true);
      return;
    }
    if (Notification.permission === 'denied') {
      setNotifyHint('Notifications are blocked in browser settings. Enable them for this site or subscribe via RSS.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setMaayaNotifyEnabled(true);
      setNotifyEnabled(true);
      try {
        new Notification('Maaya Sakamoto Alerts Enabled', {
          body: 'You will be notified here whenever a new 坂本真綾 release is detected.',
        });
      } catch {
        // ignore
      }
    } else {
      setNotifyHint('Notification permission was not granted.');
    }
  };

  const handleCopyRss = async () => {
    if (!feed?.rssUrl) return;
    try {
      await navigator.clipboard.writeText(feed.rssUrl);
      setCopiedRss(true);
      setTimeout(() => setCopiedRss(false), 2500);
    } catch {
      setNotifyHint(`RSS URL: ${feed.rssUrl}`);
    }
  };

  const unseenCount = items.filter((it) => unseenSkus.has(it.sku)).length;

  return (
    <section aria-labelledby="maaya-heading">
      <div className="page-header">
        <div>
          <h1 id="maaya-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={20} style={{ color: 'var(--accent)' }} />
            Maaya Sakamoto (坂本真綾)
          </h1>
          <p className="page-subtitle">
            {items.length} releases tracked · {stats.owned} owned · {stats.preordered} pre-ordered ·{' '}
            {stats.wishlist} wishlist
            {feed?.updatedAt ? ` · Updated ${new Date(feed.updatedAt).toLocaleDateString()}` : ''}
            {fromCache ? ' (offline cache)' : ''}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className={`btn btn-sm ${notifyEnabled ? 'btn-primary' : ''}`}
            onClick={handleToggleNotify}
            title="Show browser notifications when new Maaya Sakamoto releases appear"
          >
            {notifyEnabled ? <Bell size={14} /> : <BellOff size={14} />}
            {notifyEnabled ? 'Alerts On' : 'Enable Alerts'}
          </button>

          {feed?.rssUrl && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleCopyRss}
              title="Copy RSS 2.0 feed URL for phone/desktop RSS notifications"
            >
              {copiedRss ? <Check size={14} /> : <Rss size={14} />}
              {copiedRss ? 'RSS Copied!' : 'Copy RSS Feed'}
              {!copiedRss && <Copy size={12} />}
            </button>
          )}

          <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {notifyHint && (
        <div className="banner info">
          <span>{notifyHint}</span>
        </div>
      )}

      {error && (
        <div className="banner warn">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={onRefresh}>
            Retry
          </button>
        </div>
      )}

      {unseenCount > 0 && (
        <div className="banner info">
          <span>
            <strong>
              {unseenCount} new Maaya Sakamoto {unseenCount === 1 ? 'release' : 'releases'}
            </strong>{' '}
            detected since your last visit!
          </span>
          <button type="button" className="btn btn-sm btn-primary" onClick={onMarkAllSeen}>
            Mark all as seen
          </button>
        </div>
      )}

      <div className="panel filter-bar">
        <div className="filter-row">
          <div className="search-wrap">
            <Search size={16} />
            <input
              type="search"
              className="input search-input"
              placeholder="Search Maaya releases, catalog (VTXL, VTCL...), or format..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search Maaya Sakamoto releases"
            />
          </div>

          <select
            className="select filter-select"
            aria-label="Filter by tracking status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'tracked' | ReleaseStatus)}
          >
            <option value="ALL">All Releases</option>
            <option value="tracked">My Tracked (Owned / Pre-ordered / Wishlist)</option>
            <option value="preordered">Pre-ordered Only</option>
            <option value="owned">Owned Only</option>
            <option value="wishlist">Wishlist Only</option>
            <option value="skip">Skipped Only</option>
          </select>
        </div>

        <div className="filter-row" style={{ justifyContent: 'space-between' }}>
          <div className="chip-group">
            <span className="chip-group-label">Format</span>
            {MAAYA_FORMATS.map((fmt) => (
              <button
                key={fmt}
                type="button"
                className={`chip ${selectedFormats.includes(fmt) ? 'active' : ''}`}
                onClick={() => toggleFormat(fmt)}
              >
                {fmt}
              </button>
            ))}
          </div>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={hideSkipped}
              onChange={(e) => setHideSkipped(e.target.checked)}
            />
            Hide Skipped
          </label>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="empty-state">
          <h3>Loading Maaya Sakamoto releases...</h3>
          <p>Fetching all CD, Blu-ray, DVD, Vinyl, and Book listings.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <h3>No matching Maaya Sakamoto releases</h3>
          <p>Try clearing your search or format filters.</p>
        </div>
      ) : (
        <div className="release-list">
          {filtered.map((rel) => {
            const match = findMaayaCollectionMatch(rel, collection);
            const isNew = unseenSkus.has(rel.sku);
            const dateParts = getDateParts(rel.date);

            return (
              <article
                key={rel.id}
                className={`release-card ${match ? `status-${match.status}` : ''}`}
              >
                <div className="date-box" aria-label={`Release date ${rel.date || 'TBD'}`}>
                  <span className="date-month">{dateParts.month}</span>
                  <span className="date-day">{dateParts.day}</span>
                  <span className="date-year">{dateParts.year}</span>
                </div>

                <div className="release-body">
                  <div className="release-title">
                    {isNew && (
                      <span
                        className="tag tag-subs"
                        style={{ marginRight: 6, verticalAlign: 'middle' }}
                      >
                        NEW
                      </span>
                    )}
                    {rel.title}
                  </div>
                  {rel.titleEn && (
                    <div className="release-subtitle-en">
                      {rel.titleEn}
                      {rel.titleEnMT && <span className="tag-mt" title="Machine translated">MT</span>}
                    </div>
                  )}

                  <div className="release-meta">
                    <span>{rel.label}</span>
                    {rel.price != null && (
                      <span className="release-price">
                        {formatJpyWithUsd(rel.price, jpyToUsd)}
                      </span>
                    )}
                    {rel.catalog && <span className="mono">{rel.catalog}</span>}
                  </div>

                  <div className="tags-row">
                    <span className={`tag ${rel.format === '4K UHD' ? 'tag-uhd' : ''}`}>
                      {rel.format}
                    </span>
                    <span className="tag tag-region">Region JP</span>
                    {rel.edition && <span className="tag tag-edition">{rel.edition}</span>}
                  </div>
                </div>

                <div className="release-actions">
                  <div className="status-pills" role="group" aria-label={`Status for ${rel.title}`}>
                    {(
                      [
                        ['wishlist', 'Wishlist'],
                        ['preordered', 'Pre-ordered'],
                        ['owned', 'Owned'],
                        ['skip', 'Skip'],
                      ] as Array<[ReleaseStatus, string]>
                    ).map(([statusKey, label]) => {
                      const active = match?.status === statusKey;
                      return (
                        <button
                          key={statusKey}
                          type="button"
                          className={`status-btn ${active ? `active-${statusKey}` : ''}`}
                          onClick={() => onSetStatus(rel, statusKey)}
                          aria-pressed={active}
                        >
                          {active && (
                            <Check size={12} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                          )}
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="store-row">
                    {match && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onEditItem(match)}
                        title="Edit purchase date, price, store, or notes"
                      >
                        <Pencil size={13} />
                        Details
                      </button>
                    )}
                    {rel.cdjapanUrl && (
                      <a
                        href={rel.cdjapanUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm"
                      >
                        CDJapan
                        <ExternalLink size={13} />
                      </a>
                    )}
                    {rel.hmvUrl && (
                      <a
                        href={rel.hmvUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm"
                      >
                        HMV
                        <ExternalLink size={13} />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
