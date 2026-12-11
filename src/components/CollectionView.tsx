import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  CollectionItem,
  RegionCode,
  ReleaseFormat,
  ReleaseStatus,
} from '../types/models';
import { downloadTextFile, exportCollectionToCsv } from '../services/storage';
import { formatJpyWithUsd } from '../services/fxService';

interface CollectionViewProps {
  items: CollectionItem[];
  jpyToUsd?: number | null;
  onAddCustom: () => void;
  onEditItem: (item: CollectionItem) => void;
  onDeleteItem: (id: string) => void;
  onQuickStatusChange: (item: CollectionItem, status: ReleaseStatus) => void;
}

type StatusTab = ReleaseStatus | 'all';
type SortMode = 'recent' | 'title' | 'purchase_date' | 'release_date';

export const CollectionView: React.FC<CollectionViewProps> = ({
  items,
  jpyToUsd = null,
  onAddCustom,
  onEditItem,
  onDeleteItem,
  onQuickStatusChange,
}) => {
  const [statusTab, setStatusTab] = useState<StatusTab>('owned');
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState<ReleaseFormat | 'ALL'>('ALL');
  const [regionFilter, setRegionFilter] = useState<RegionCode | 'ALL'>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'calendar' | 'custom'>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  const activeItems = useMemo(() => items.filter((it) => !it.deleted), [items]);

  const counts = useMemo(() => {
    const map: Record<StatusTab, number> = {
      owned: 0,
      preordered: 0,
      wishlist: 0,
      skip: 0,
      all: activeItems.length,
    };
    const spendByCurrency: Record<string, number> = {};

    for (const item of activeItems) {
      map[item.status]++;
      if ((item.status === 'owned' || item.status === 'preordered') && item.pricePaid) {
        const val = parseFloat(item.pricePaid);
        if (!Number.isNaN(val)) {
          const curr = item.currency || 'USD';
          spendByCurrency[curr] = (spendByCurrency[curr] || 0) + val;
        }
      }
    }

    return { map, spendByCurrency };
  }, [activeItems]);

  const spendSummary = useMemo(() => {
    const entries = Object.entries(counts.spendByCurrency);
    if (entries.length === 0) return '—';
    return entries
      .map(([curr, total]) => {
        if (curr === 'JPY') return `¥${Math.round(total).toLocaleString()}`;
        if (curr === 'GBP') return `£${total.toFixed(2)}`;
        if (curr === 'EUR') return `€${total.toFixed(2)}`;
        return `$${total.toFixed(2)} ${curr === 'USD' ? '' : curr}`.trim();
      })
      .join(' · ');
  }, [counts.spendByCurrency]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = activeItems.filter((item) => {
      if (statusTab !== 'all' && item.status !== statusTab) return false;
      if (formatFilter !== 'ALL' && item.format !== formatFilter) return false;
      if (regionFilter !== 'ALL' && item.region !== regionFilter) return false;
      if (sourceFilter === 'calendar' && item.source !== 'calendar') return false;
      if (sourceFilter === 'custom' && item.source === 'calendar') return false;
      if (q) {
        const hay = `${item.title} ${item.distributor} ${item.upc} ${item.catalog} ${item.purchaseStore} ${item.notes} ${item.edition}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'purchase_date') return (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
      if (sortMode === 'release_date') return (b.releaseDate || '').localeCompare(a.releaseDate || '');
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });

    return list;
  }, [activeItems, statusTab, formatFilter, regionFilter, sourceFilter, search, sortMode]);

  const handleExportCsv = () => {
    const csv = exportCollectionToCsv(activeItems);
    downloadTextFile(
      `anime-shelf-collection-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <section aria-labelledby="collection-heading">
      <div className="page-header">
        <div>
          <h1 id="collection-heading">My Collection</h1>
          <p className="page-subtitle">
            Track purchased discs, Japanese imports, pre-orders, and personal notes.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn"
            onClick={handleExportCsv}
            disabled={activeItems.length === 0}
          >
            <Download size={15} />
            Export CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={onAddCustom}>
            <Plus size={16} />
            Add Custom Anime
          </button>
        </div>
      </div>

      <div className="stats-strip">
        <div className="stat-card">
          <div className="stat-label">Owned</div>
          <div className="stat-value" style={{ color: 'var(--status-owned)' }}>
            {counts.map.owned}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pre-ordered</div>
          <div className="stat-value" style={{ color: 'var(--status-preordered)' }}>
            {counts.map.preordered}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Wishlist</div>
          <div className="stat-value" style={{ color: 'var(--status-wishlist)' }}>
            {counts.map.wishlist}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Tracked Spend</div>
          <div className="stat-value" style={{ fontSize: '1.1rem' }}>
            {spendSummary}
          </div>
        </div>
      </div>

      <div className="panel filter-bar">
        <div className="filter-row" style={{ justifyContent: 'space-between' }}>
          <div className="chip-group" role="tablist" aria-label="Collection status tabs">
            {(
              [
                ['owned', 'Owned'],
                ['preordered', 'Pre-ordered'],
                ['wishlist', 'Wishlist'],
                ['skip', 'Skipped'],
                ['all', 'All'],
              ] as Array<[StatusTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={statusTab === key}
                className={`chip ${statusTab === key ? 'active' : ''}`}
                onClick={() => setStatusTab(key)}
              >
                {label} ({counts.map[key]})
              </button>
            ))}
          </div>

          <select
            className="select filter-select"
            aria-label="Sort collection"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
          >
            <option value="recent">Recently Updated</option>
            <option value="title">Title (A–Z)</option>
            <option value="purchase_date">Purchase Date</option>
            <option value="release_date">Release Date</option>
          </select>
        </div>

        <div className="filter-row">
          <div className="search-wrap">
            <Search size={16} />
            <input
              type="search"
              className="input search-input"
              placeholder="Search collection by title, store, UPC/JAN, or notes..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search collection"
            />
          </div>

          <select
            className="select filter-select"
            aria-label="Filter format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as ReleaseFormat | 'ALL')}
          >
            <option value="ALL">All Formats</option>
            <option value="4K UHD">4K UHD</option>
            <option value="Blu-ray">Blu-ray</option>
            <option value="DVD">DVD</option>
            <option value="CD">CD</option>
            <option value="Vinyl">Vinyl</option>
            <option value="Book">Book</option>
            <option value="Multi">Multi</option>
            <option value="Other">Other</option>
          </select>

          <select
            className="select filter-select"
            aria-label="Filter region"
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value as RegionCode | 'ALL')}
          >
            <option value="ALL">All Regions</option>
            <option value="US">US (Region A)</option>
            <option value="JP">JP (Imports)</option>
            <option value="UK">UK (Region B)</option>
            <option value="Free">Region Free</option>
          </select>

          <select
            className="select filter-select"
            aria-label="Filter source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'ALL' | 'calendar' | 'custom')}
          >
            <option value="ALL">All Origins</option>
            <option value="calendar">Calendar-Linked</option>
            <option value="custom">Custom / Scanned / Imported</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <h3>
            {activeItems.length === 0
              ? 'Your shelf is empty'
              : 'No items match the selected filters'}
          </h3>
          <p>
            {activeItems.length === 0
              ? 'Mark releases from the Calendar, scan a disc barcode, import a file, or add a custom title.'
              : 'Try switching status tabs or clearing your search filter.'}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: 14 }}
            onClick={onAddCustom}
          >
            <Plus size={16} />
            Add Custom Anime
          </button>
        </div>
      ) : (
        <div className="collection-grid">
          {filtered.map((item) => (
            <article key={item.id} className="collection-card">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <h3 style={{ fontSize: '1rem', lineHeight: 1.3 }}>{item.title}</h3>
                  <select
                    aria-label={`Change status for ${item.title}`}
                    className="select"
                    style={{ width: 'auto', padding: '4px 8px', fontSize: '0.78rem', fontWeight: 600 }}
                    value={item.status}
                    onChange={(e) => onQuickStatusChange(item, e.target.value as ReleaseStatus)}
                  >
                    <option value="owned">Owned</option>
                    <option value="preordered">Pre-ordered</option>
                    <option value="wishlist">Wishlist</option>
                    <option value="skip">Skip</option>
                  </select>
                </div>

                <div className="tags-row">
                  <span className={`tag ${item.format === '4K UHD' ? 'tag-uhd' : ''}`}>
                    {item.format}
                  </span>
                  <span className="tag tag-region">{item.region}</span>
                  {item.edition && <span className="tag tag-edition">{item.edition}</span>}
                  {item.distributor && <span className="tag">{item.distributor}</span>}
                  {item.source !== 'calendar' && (
                    <span className="tag">{item.source}</span>
                  )}
                </div>

                <div className="collection-details-list">
                  <div>
                    <strong>Barcode:</strong>{' '}
                    <span className="mono">{item.upc || '—'}</span>
                  </div>
                  <div>
                    <strong>Catalog:</strong>{' '}
                    <span className="mono">{item.catalog || '—'}</span>
                  </div>
                  <div>
                    <strong>Bought:</strong> {item.purchaseDate || '—'}
                  </div>
                  <div>
                    <strong>Paid:</strong>{' '}
                    {item.pricePaid
                      ? item.currency === 'JPY' && Number.isFinite(Number(item.pricePaid))
                        ? formatJpyWithUsd(Number(item.pricePaid), jpyToUsd)
                        : `${item.pricePaid} ${item.currency}`
                      : '—'}
                  </div>
                  {item.purchaseStore && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <strong>Store:</strong> {item.purchaseStore}
                    </div>
                  )}
                </div>

                {item.notes && <div className="collection-note">{item.notes}</div>}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                {item.storeUrl ? (
                  <a
                    href={item.storeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm"
                  >
                    Store Page
                    <ExternalLink size={12} />
                  </a>
                ) : (
                  <span />
                )}

                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onEditItem(item)}
                  >
                    <Pencil size={13} />
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label={`Delete ${item.title}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
