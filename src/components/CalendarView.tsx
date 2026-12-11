import React, { useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Layers,
  Pencil,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AppSettings,
  CalendarRelease,
  CollectionItem,
  RegionCode,
  ReleaseFormat,
  ReleaseStatus,
} from '../types/models';
import {
  findExactCollectionMatch,
  findOtherOwnedEditions,
} from '../services/calendarService';
import { formatJpyWithUsd } from '../services/fxService';

interface CalendarViewProps {
  releases: CalendarRelease[];
  collection: CollectionItem[];
  loading: boolean;
  error?: string;
  fromCache: boolean;
  fetchedAt: string;
  settings: AppSettings;
  jpyToUsd: number | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefresh: () => void;
  onSetStatus: (release: CalendarRelease, status: ReleaseStatus) => void;
  onEditItem: (item: CollectionItem) => void;
}

type DateWindow = 'upcoming' | 'all_dated' | 'undated' | 'all';

const ALL_FORMATS: ReleaseFormat[] = ['4K UHD', 'Blu-ray', 'DVD', 'Multi'];
const ALL_REGIONS: RegionCode[] = ['US', 'JP', 'UK', 'Free'];
const PAGE_CHUNK = 60;

const MONTH_LABEL = new Intl.DateTimeFormat(undefined, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const MONTH_SHORT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  timeZone: 'UTC',
});

function formatMonthGroup(dateStr: string): string {
  if (!dateStr || dateStr === '0001-01-01') return 'Undated / Back-Catalog';
  const [y, m] = dateStr.split('-').map(Number);
  if (!y || !m) return 'Undated / Back-Catalog';
  return MONTH_LABEL.format(new Date(Date.UTC(y, m - 1, 1)));
}

function getDateParts(dateStr: string): { month: string; day: string; year: string } {
  if (!dateStr || dateStr === '0001-01-01') {
    return { month: 'TBD', day: '—', year: 'Catalog' };
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return {
    month: MONTH_SHORT.format(dt),
    day: String(d || 1).padStart(2, '0'),
    year: String(y),
  };
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  releases,
  collection,
  loading,
  error,
  fromCache,
  fetchedAt,
  settings,
  jpyToUsd,
  onUpdateSettings,
  onRefresh,
  onSetStatus,
  onEditItem,
}) => {
  const [search, setSearch] = useState('');
  const [dateWindow, setDateWindow] = useState<DateWindow>('upcoming');
  const [distributor, setDistributor] = useState<string>('ALL');
  const [editionFilter, setEditionFilter] = useState<string>('ALL');
  const [selectedFormats, setSelectedFormats] = useState<ReleaseFormat[]>([]);
  const [selectedRegions, setSelectedRegions] = useState<RegionCode[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_CHUNK);
  const [expandedEditions, setExpandedEditions] = useState<Record<string, boolean>>({});

  const distributors = useMemo(() => {
    const set = new Set<string>();
    releases.forEach((r) => set.add(r.distributor));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [releases]);

  const upcomingThreshold = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().slice(0, 10);
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();

    const list = releases.filter((rel) => {
      if (settings.hideLiveAction && rel.isLiveAction) return false;
      if (settings.onlyEngSubs && rel.region === 'JP' && rel.subs !== 'eng') return false;

      if (dateWindow === 'upcoming') {
        if (rel.isUndated || rel.date < upcomingThreshold) return false;
      } else if (dateWindow === 'all_dated') {
        if (rel.isUndated) return false;
      } else if (dateWindow === 'undated') {
        if (!rel.isUndated) return false;
      }

      if (distributor !== 'ALL' && rel.distributor !== distributor) return false;
      if (selectedFormats.length > 0 && !selectedFormats.includes(rel.format)) return false;
      if (selectedRegions.length > 0 && !selectedRegions.includes(rel.region)) return false;

      if (editionFilter === 'LE' && rel.edition !== 'LE') return false;
      if (editionFilter === 'SteelBook' && rel.edition !== 'SteelBook') return false;
      if (editionFilter === 'Standard' && rel.edition !== '') return false;

      const exact = findExactCollectionMatch(rel, collection);
      if (settings.hideOwned && exact?.status === 'owned') return false;
      if (settings.hidePreordered && exact?.status === 'preordered') return false;
      if (settings.hideSkipped && exact?.status === 'skip') return false;

      if (q) {
        const hay = `${rel.title} ${rel.seriesTitle} ${rel.englishSeriesTitle} ${rel.englishTitle} ${rel.titleMT} ${rel.distributor} ${rel.upc} ${rel.catalog} ${rel.edition}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (a.isUndated && !b.isUndated) return 1;
      if (!a.isUndated && b.isUndated) return -1;
      if (a.date !== b.date) {
        return dateWindow === 'all_dated'
          ? b.date.localeCompare(a.date)
          : a.date.localeCompare(b.date);
      }
      return a.title.localeCompare(b.title);
    });

    return list;
  }, [
    releases,
    collection,
    search,
    dateWindow,
    distributor,
    editionFilter,
    selectedFormats,
    selectedRegions,
    settings.hideLiveAction,
    settings.hideOwned,
    settings.hidePreordered,
    settings.hideSkipped,
    settings.onlyEngSubs,
    upcomingThreshold,
  ]);

  const visibleReleases = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const groupedByMonth = useMemo(() => {
    const groups: Array<{ label: string; items: CalendarRelease[] }> = [];
    const byLabel = new Map<string, CalendarRelease[]>();

    for (const rel of visibleReleases) {
      const label = formatMonthGroup(rel.date);
      let bucket = byLabel.get(label);
      if (!bucket) {
        bucket = [];
        byLabel.set(label, bucket);
        groups.push({ label, items: bucket });
      }
      bucket.push(rel);
    }
    return groups;
  }, [visibleReleases]);

  const toggleFormat = (fmt: ReleaseFormat) => {
    setVisibleCount(PAGE_CHUNK);
    setSelectedFormats((prev) =>
      prev.includes(fmt) ? prev.filter((x) => x !== fmt) : [...prev, fmt]
    );
  };

  const toggleRegion = (reg: RegionCode) => {
    setVisibleCount(PAGE_CHUNK);
    setSelectedRegions((prev) =>
      prev.includes(reg) ? prev.filter((x) => x !== reg) : [...prev, reg]
    );
  };

  const clearFilters = () => {
    setSearch('');
    setDateWindow('upcoming');
    setDistributor('ALL');
    setEditionFilter('ALL');
    setSelectedFormats([]);
    setSelectedRegions([]);
    setVisibleCount(PAGE_CHUNK);
  };

  const activeFilterCount =
    (search ? 1 : 0) +
    (distributor !== 'ALL' ? 1 : 0) +
    (editionFilter !== 'ALL' ? 1 : 0) +
    selectedFormats.length +
    selectedRegions.length;

  return (
    <section aria-labelledby="calendar-heading">
      <div className="page-header">
        <div>
          <h1 id="calendar-heading">Anime Release Calendar</h1>
          <p className="page-subtitle">
            {releases.length.toLocaleString()} releases loaded
            {fetchedAt ? ` · Updated ${new Date(fetchedAt).toLocaleDateString()}` : ''}
            {fromCache ? ' (offline cache)' : ''}
          </p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          {loading ? 'Refreshing...' : 'Refresh Feed'}
        </button>
      </div>

      {error && (
        <div className="banner warn">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={onRefresh}>
            Retry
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
              placeholder="Search title, distributor, UPC, or catalog..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_CHUNK);
              }}
              aria-label="Search releases"
            />
          </div>

          <select
            className="select filter-select"
            aria-label="Date window"
            value={dateWindow}
            onChange={(e) => {
              setDateWindow(e.target.value as DateWindow);
              setVisibleCount(PAGE_CHUNK);
            }}
          >
            <option value="upcoming">Upcoming &amp; Recent</option>
            <option value="all_dated">All Dated (Newest first)</option>
            <option value="undated">Undated / Back-Catalog</option>
            <option value="all">All Releases</option>
          </select>

          <select
            className="select filter-select"
            aria-label="Filter by distributor"
            value={distributor}
            onChange={(e) => {
              setDistributor(e.target.value);
              setVisibleCount(PAGE_CHUNK);
            }}
          >
            <option value="ALL">All Distributors</option>
            {distributors.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            className="select filter-select"
            aria-label="Filter by edition"
            value={editionFilter}
            onChange={(e) => {
              setEditionFilter(e.target.value);
              setVisibleCount(PAGE_CHUNK);
            }}
          >
            <option value="ALL">All Editions</option>
            <option value="Standard">Standard Only</option>
            <option value="LE">Limited / Collector&apos;s</option>
            <option value="SteelBook">SteelBook</option>
          </select>
        </div>

        <div className="filter-row" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
            <div className="chip-group">
              <span className="chip-group-label">Format</span>
              {ALL_FORMATS.map((fmt) => (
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

            <div className="chip-group">
              <span className="chip-group-label">Region</span>
              {ALL_REGIONS.map((reg) => (
                <button
                  key={reg}
                  type="button"
                  className={`chip ${selectedRegions.includes(reg) ? 'active' : ''}`}
                  onClick={() => toggleRegion(reg)}
                >
                  {reg}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hideLiveAction}
                onChange={(e) => onUpdateSettings({ hideLiveAction: e.target.checked })}
              />
              Hide Live-Action
            </label>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hideOwned}
                onChange={(e) => onUpdateSettings({ hideOwned: e.target.checked })}
              />
              Hide Owned
            </label>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hidePreordered}
                onChange={(e) => onUpdateSettings({ hidePreordered: e.target.checked })}
              />
              Hide Pre-ordered
            </label>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hideSkipped}
                onChange={(e) => onUpdateSettings({ hideSkipped: e.target.checked })}
              />
              Hide Skipped
            </label>
            <label className="toggle-label" title="Filter Japanese releases to discs confirmed to have English subtitles">
              <input
                type="checkbox"
                checked={settings.onlyEngSubs}
                onChange={(e) => onUpdateSettings({ onlyEngSubs: e.target.checked })}
              />
              JP Eng Subs Only
            </label>
          </div>
        </div>

        <div className="filter-row" style={{ justifyContent: 'space-between', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          <span>
            <SlidersHorizontal size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            Showing <strong>{visibleReleases.length}</strong> of <strong>{filtered.length}</strong> matching releases
          </span>
          {activeFilterCount > 0 && (
            <button type="button" className="btn btn-sm" onClick={clearFilters}>
              Clear filters ({activeFilterCount})
            </button>
          )}
        </div>
      </div>

      {loading && releases.length === 0 ? (
        <div className="empty-state">
          <h3>Loading anime release feed...</h3>
          <p>Fetching physical release metadata and caching offline.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <h3>No matching releases found</h3>
          <p>Try widening your date window, clearing search terms, or adjusting format/region filters.</p>
          {activeFilterCount > 0 && (
            <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={clearFilters}>
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <>
          {groupedByMonth.map((group) => (
            <div key={group.label} className="month-group">
              <div className="month-heading">
                <h2>{group.label}</h2>
                <span className="month-count">{group.items.length} shown</span>
              </div>

              <div className="release-list">
                {group.items.map((rel) => {
                  const exactMatch = findExactCollectionMatch(rel, collection);
                  const otherOwned = findOtherOwnedEditions(rel, collection);
                  const dateParts = getDateParts(rel.date);
                  const isPreorder = !rel.isUndated && rel.date >= upcomingThreshold;
                  const showOtherDetails = Boolean(expandedEditions[rel.id]);

                  return (
                    <article
                      key={rel.id}
                      className={`release-card ${exactMatch ? `status-${exactMatch.status}` : ''}`}
                    >
                      <div className="date-box" aria-label={`Release date ${rel.date}`}>
                        <span className="date-month">{dateParts.month}</span>
                        <span className="date-day">{dateParts.day}</span>
                        <span className="date-year">{dateParts.year}</span>
                      </div>

                      <div className="release-body">
                        <div className="release-title">{rel.title}</div>
                        {rel.englishTitle || rel.titleMT ? (
                          <div className="release-subtitle-en">
                            {rel.englishTitle || rel.titleMT}
                            {!rel.englishTitle && (
                              <span className="tag-mt" title="Machine translated">MT</span>
                            )}
                          </div>
                        ) : (
                          rel.englishSeriesTitle &&
                          rel.englishSeriesTitle.toLowerCase() !== rel.title.toLowerCase() && (
                            <div className="release-subtitle-en">{rel.englishSeriesTitle}</div>
                          )
                        )}

                        <div className="release-meta">
                          <span>{rel.distributor}</span>
                          {rel.price != null && rel.currency === 'JPY' && (
                            <span className="release-price">
                              {formatJpyWithUsd(rel.price, jpyToUsd)}
                            </span>
                          )}
                          {rel.upc && (
                            <span className="mono">
                              {rel.region === 'JP' ? 'JAN' : 'UPC'} {rel.upc}
                            </span>
                          )}
                          {rel.catalog && <span className="mono">{rel.catalog}</span>}
                        </div>

                        <div className="tags-row">
                          <span className={`tag ${rel.format === '4K UHD' ? 'tag-uhd' : ''}`}>
                            {rel.format}
                          </span>
                          <span className="tag tag-region">
                            Region {rel.region}
                            {rel.discRegion ? ` · ${rel.discRegion}` : ''}
                          </span>
                          {rel.edition && <span className="tag tag-edition">{rel.edition}</span>}
                          {rel.subs === 'eng' && (
                            <span className="tag tag-subs">eng-subs</span>
                          )}
                          {rel.region === 'JP' && rel.subs === 'none' && (
                            <span className="tag tag-nosubs">No Eng Subs</span>
                          )}
                          {rel.isLiveAction && <span className="tag tag-live">Live-Action</span>}
                          {rel.category && rel.category !== 'TV' && !rel.isLiveAction && (
                            <span className="tag">{rel.category}</span>
                          )}
                        </div>

                        {otherOwned.length > 0 && (
                          <div>
                            <button
                              type="button"
                              className="other-edition-callout"
                              style={{ border: 'none' }}
                              onClick={() =>
                                setExpandedEditions((prev) => ({
                                  ...prev,
                                  [rel.id]: !prev[rel.id],
                                }))
                              }
                            >
                              <Layers size={14} />
                              <span>
                                You own another edition ({otherOwned.length})
                              </span>
                            </button>
                            {showOtherDetails && (
                              <div
                                style={{
                                  marginTop: 6,
                                  fontSize: '0.8rem',
                                  color: 'var(--text-secondary)',
                                  paddingLeft: 8,
                                  borderLeft: '2px solid var(--status-owned)',
                                }}
                              >
                                {otherOwned.map((o) => (
                                  <div key={o.id}>
                                    {o.title} · {o.format} ({o.region}
                                    {o.edition ? `, ${o.edition}` : ''})
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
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
                            const active = exactMatch?.status === statusKey;
                            return (
                              <button
                                key={statusKey}
                                type="button"
                                className={`status-btn ${active ? `active-${statusKey}` : ''}`}
                                onClick={() => onSetStatus(rel, statusKey)}
                                aria-pressed={active}
                              >
                                {active && <Check size={12} style={{ verticalAlign: 'middle', marginRight: 3 }} />}
                                {label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="store-row">
                          {exactMatch && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => onEditItem(exactMatch)}
                              title="Edit purchase date, price, or notes"
                            >
                              <Pencil size={13} />
                              Details
                            </button>
                          )}
                          {rel.altLink && (
                            <a
                              href={rel.altLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                              title="Order internationally on CDJapan"
                            >
                              CDJapan
                              <ExternalLink size={13} />
                            </a>
                          )}
                          {rel.link && (
                            <a
                              href={rel.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                            >
                              {rel.altLink
                                ? /hmv\.co\.jp/i.test(rel.link)
                                  ? 'HMV'
                                  : 'Rakuten'
                                : isPreorder
                                  ? 'Pre-order'
                                  : 'Buy'}
                              <ExternalLink size={13} />
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}

          {visibleCount < filtered.length && (
            <div style={{ textAlign: 'center', marginTop: 20 }}>
              <button
                type="button"
                className="btn"
                onClick={() => setVisibleCount((c) => c + PAGE_CHUNK)}
              >
                Load {Math.min(PAGE_CHUNK, filtered.length - visibleCount)} more releases (
                {filtered.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
