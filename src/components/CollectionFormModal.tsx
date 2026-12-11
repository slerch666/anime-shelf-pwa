import React, { useState } from 'react';
import { X } from 'lucide-react';
import type {
  CollectionItem,
  CollectionSource,
  RegionCode,
  ReleaseFormat,
  ReleaseStatus,
} from '../types/models';
import { classifyBarcode, cleanBarcode } from '../utils/barcode';
import { normalizeBaseTitle } from '../utils/normalize';

export interface CollectionFormInitial {
  id?: string;
  status?: ReleaseStatus;
  source?: CollectionSource;
  calendarId?: string;
  seriesKey?: string;
  title?: string;
  distributor?: string;
  format?: ReleaseFormat;
  edition?: string;
  region?: RegionCode;
  upc?: string;
  catalog?: string;
  releaseDate?: string;
  storeUrl?: string;
  purchaseDate?: string;
  pricePaid?: string;
  currency?: string;
  purchaseStore?: string;
  notes?: string;
  isLiveAction?: boolean;
  createdAt?: string;
}

interface CollectionFormModalProps {
  isOpen: boolean;
  mode: 'add' | 'edit';
  initial: CollectionFormInitial;
  onClose: () => void;
  onSave: (item: CollectionItem) => void;
  onDelete?: (id: string) => void;
}

const FORMATS: ReleaseFormat[] = ['4K UHD', 'Blu-ray', 'DVD', 'CD', 'Vinyl', 'Book', 'Multi', 'Other'];
const REGIONS: RegionCode[] = ['US', 'JP', 'UK', 'Free', 'Other'];
const STATUSES: Array<{ value: ReleaseStatus; label: string }> = [
  { value: 'owned', label: 'Owned' },
  { value: 'preordered', label: 'Pre-ordered' },
  { value: 'wishlist', label: 'Wishlist' },
  { value: 'skip', label: 'Skip' },
];
const CURRENCIES = ['USD', 'JPY', 'GBP', 'EUR', 'CAD', 'AUD'];

export const CollectionFormModal: React.FC<CollectionFormModalProps> = ({
  isOpen,
  mode,
  initial,
  onClose,
  onSave,
  onDelete,
}) => {
  const [title, setTitle] = useState(initial.title || '');
  const [status, setStatus] = useState<ReleaseStatus>(initial.status || 'owned');
  const [format, setFormat] = useState<ReleaseFormat>(initial.format || 'Blu-ray');
  const [region, setRegion] = useState<RegionCode>(initial.region || 'US');
  const [edition, setEdition] = useState(initial.edition || '');
  const [distributor, setDistributor] = useState(initial.distributor || '');
  const [upc, setUpc] = useState(initial.upc || '');
  const [catalog, setCatalog] = useState(initial.catalog || '');
  const [releaseDate, setReleaseDate] = useState(initial.releaseDate || '');
  const [purchaseDate, setPurchaseDate] = useState(initial.purchaseDate || '');
  const [pricePaid, setPricePaid] = useState(initial.pricePaid || '');
  const [currency, setCurrency] = useState(initial.currency || 'USD');
  const [purchaseStore, setPurchaseStore] = useState(initial.purchaseStore || '');
  const [storeUrl, setStoreUrl] = useState(initial.storeUrl || '');
  const [notes, setNotes] = useState(initial.notes || '');
  const [isLiveAction, setIsLiveAction] = useState(Boolean(initial.isLiveAction));
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const barcodeInfo = upc.trim() ? classifyBarcode(upc) : null;

  const handleUpcChange = (val: string) => {
    setUpc(val);
    const digits = cleanBarcode(val);
    if (digits.length === 12 || digits.length === 13) {
      const info = classifyBarcode(digits);
      if (mode === 'add' && !initial.region) {
        setRegion(info.region);
      }
      if (mode === 'add' && !initial.currency) {
        setCurrency(info.currency);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Title is required.');
      return;
    }

    const now = new Date().toISOString();
    const id =
      initial.id ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `col-${crypto.randomUUID()}`
        : `col-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    const item: CollectionItem = {
      id,
      status,
      source: initial.source || 'manual',
      calendarId: initial.calendarId,
      seriesKey: initial.seriesKey,
      title: cleanTitle,
      normalizedTitle: normalizeBaseTitle(cleanTitle),
      distributor: distributor.trim(),
      format,
      edition: edition.trim(),
      region,
      upc: cleanBarcode(upc),
      catalog: catalog.trim(),
      releaseDate: releaseDate.trim(),
      storeUrl: storeUrl.trim(),
      purchaseDate: purchaseDate.trim(),
      pricePaid: pricePaid.trim(),
      currency: currency.trim() || 'USD',
      purchaseStore: purchaseStore.trim(),
      notes: notes.trim(),
      isLiveAction,
      createdAt: initial.createdAt || now,
      updatedAt: now,
    };

    onSave(item);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="col-modal-title">
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <h2 id="col-modal-title">
              {mode === 'edit' ? 'Edit Collection Item' : 'Add Custom Release / Import'}
            </h2>
            <p className="page-subtitle">
              Track calendar editions, Japanese imports, or custom shelf discs with optional purchase details.
            </p>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {error && <div className="banner error">{error}</div>}

          <div className="form-grid">
            <div className="form-full">
              <label className="field-label" htmlFor="cf-title">
                Title *
              </label>
              <input
                id="cf-title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Akira (4K UHD) or Mobile Suit Gundam JP Import Box"
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="cf-status">
                Status
              </label>
              <select
                id="cf-status"
                className="select"
                value={status}
                onChange={(e) => setStatus(e.target.value as ReleaseStatus)}
              >
                {STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="cf-format">
                Format
              </label>
              <select
                id="cf-format"
                className="select"
                value={format}
                onChange={(e) => setFormat(e.target.value as ReleaseFormat)}
              >
                {FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="cf-region">
                Region
              </label>
              <select
                id="cf-region"
                className="select"
                value={region}
                onChange={(e) => setRegion(e.target.value as RegionCode)}
              >
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="cf-edition">
                Edition (optional)
              </label>
              <input
                id="cf-edition"
                className="input"
                value={edition}
                onChange={(e) => setEdition(e.target.value)}
                placeholder="SteelBook, LE, Collector's Edition..."
                list="edition-suggestions"
              />
              <datalist id="edition-suggestions">
                <option value="SteelBook" />
                <option value="LE" />
                <option value="Collector's Edition" />
                <option value="JP Import" />
                <option value="Standard" />
              </datalist>
            </div>

            <div>
              <label className="field-label" htmlFor="cf-distributor">
                Distributor / Label
              </label>
              <input
                id="cf-distributor"
                className="input"
                value={distributor}
                onChange={(e) => setDistributor(e.target.value)}
                placeholder="GKIDS, Discotek, Sentai, Aniplex..."
              />
            </div>

            <div>
              <label className="field-label" htmlFor="cf-upc">
                UPC / EAN / JAN Barcode
              </label>
              <input
                id="cf-upc"
                className="input mono"
                value={upc}
                onChange={(e) => handleUpcChange(e.target.value)}
                placeholder="e.g. 826663181586 or 4988008..."
                inputMode="numeric"
              />
              {barcodeInfo && barcodeInfo.digits && (
                <div className="page-subtitle" style={{ fontSize: '0.75rem', marginTop: 4 }}>
                  Detected: <strong>{barcodeInfo.type}</strong>
                  {barcodeInfo.validChecksum === true && ' · valid checksum'}
                  {barcodeInfo.validChecksum === false && ' · checksum mismatch'}
                </div>
              )}
            </div>

            <div>
              <label className="field-label" htmlFor="cf-catalog">
                Catalog Number
              </label>
              <input
                id="cf-catalog"
                className="input mono"
                value={catalog}
                onChange={(e) => setCatalog(e.target.value)}
                placeholder="e.g. ES500, ANZX-14001"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="cf-release-date">
                Release Date
              </label>
              <input
                id="cf-release-date"
                type="date"
                className="input"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="cf-purchase-date">
                Purchase Date
              </label>
              <input
                id="cf-purchase-date"
                type="date"
                className="input"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="cf-price">
                Price Paid &amp; Currency
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  aria-label="Currency"
                  className="select"
                  style={{ width: 92, flexShrink: 0 }}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  id="cf-price"
                  className="input"
                  value={pricePaid}
                  onChange={(e) => setPricePaid(e.target.value)}
                  placeholder="29.99"
                  inputMode="decimal"
                />
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="cf-store">
                Purchase Store
              </label>
              <input
                id="cf-store"
                className="input"
                value={purchaseStore}
                onChange={(e) => setPurchaseStore(e.target.value)}
                placeholder="GKIDS Store, MediaOCD, Amazon JP, CDJapan..."
                list="store-suggestions"
              />
              <datalist id="store-suggestions">
                <option value="GKIDS Store" />
                <option value="MediaOCD" />
                <option value="Sentai Filmworks" />
                <option value="AllTheAnime" />
                <option value="Crunchyroll Store" />
                <option value="Amazon" />
                <option value="Amazon JP" />
                <option value="CDJapan" />
                <option value="AmiAmi" />
                <option value="Gruv" />
              </datalist>
            </div>

            <div>
              <label className="field-label" htmlFor="cf-url">
                Store / Product URL
              </label>
              <input
                id="cf-url"
                type="url"
                className="input"
                value={storeUrl}
                onChange={(e) => setStoreUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="form-full">
              <label className="field-label" htmlFor="cf-notes">
                Notes
              </label>
              <textarea
                id="cf-notes"
                className="textarea"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Slipcover condition, import audio/subtitles, disc count..."
              />
            </div>

            <div className="form-full">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={isLiveAction}
                  onChange={(e) => setIsLiveAction(e.target.checked)}
                />
                Mark as Live-Action / Documentary / Stage
              </label>
            </div>
          </div>

          <div className="modal-footer" style={{ justifyContent: mode === 'edit' && onDelete ? 'space-between' : 'flex-end' }}>
            {mode === 'edit' && onDelete && initial.id && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => onDelete(initial.id!)}
              >
                Delete Item
              </button>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {mode === 'edit' ? 'Save Changes' : 'Add to Collection'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
