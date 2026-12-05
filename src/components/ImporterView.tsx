import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  CalendarRelease,
  CollectionItem,
  RegionCode,
  ReleaseFormat,
  ReleaseStatus,
} from '../types/models';
import {
  applyImport,
  autoMapColumns,
  buildImportPreview,
  parseImportSource,
  TARGET_FIELDS,
  type ApplyImportResult,
  type ColumnMapping,
  type DuplicateStrategy,
  type ImportDefaults,
  type ImportFormatPreset,
  type ImportPreviewRow,
} from '../utils/importers';

interface ImporterViewProps {
  releases: CalendarRelease[];
  collection: CollectionItem[];
  onCommitImport: (nextItems: CollectionItem[]) => void;
  onGoToCollection: () => void;
}

type Step = 'upload' | 'map' | 'preview' | 'done';
type PreviewFilter = 'all' | 'anime' | 'new' | 'duplicates' | 'calendar';

const PRESET_OPTIONS: Array<{ value: ImportFormatPreset; label: string }> = [
  { value: 'auto', label: 'Auto-Detect Format' },
  { value: 'mymovies_xml', label: 'My Movies (XML Export)' },
  { value: 'mymovies_csv', label: 'My Movies (CSV / TXT)' },
  { value: 'bluray_com_csv', label: 'Blu-ray.com (CSV Export)' },
  { value: 'clz_csv', label: 'CLZ Movies (CSV Export)' },
  { value: 'generic_csv', label: 'Generic CSV / TSV' },
  { value: 'json', label: 'JSON Array / Anime Shelf Backup' },
];

export const ImporterView: React.FC<ImporterViewProps> = ({
  releases,
  collection,
  onCommitImport,
  onGoToCollection,
}) => {
  const [step, setStep] = useState<Step>('upload');
  const [preset, setPreset] = useState<ImportFormatPreset>('auto');
  const [filename, setFilename] = useState('');
  const [rawText, setRawText] = useState('');
  const [parseError, setParseError] = useState('');

  const [detectedFormat, setDetectedFormat] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, string>>>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [defaults, setDefaults] = useState<ImportDefaults>({
    status: 'owned',
    format: 'Blu-ray',
    region: 'US',
    currency: 'USD',
  });

  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [previewSearch, setPreviewSearch] = useState('');
  const [strategy, setStrategy] = useState<DuplicateStrategy>('skip');
  const [result, setResult] = useState<ApplyImportResult | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFilename(file.name);
    const text = await file.text();
    setRawText(text);
    setParseError('');
  };

  const handleParseNext = () => {
    setParseError('');
    if (!rawText.trim()) {
      setParseError('Please upload a file or paste CSV / XML / JSON content first.');
      return;
    }

    try {
      const parsed = parseImportSource(rawText, filename, preset);
      if (parsed.rows.length === 0) {
        setParseError('No rows were found in that file. Check the selected format and file contents.');
        return;
      }
      setDetectedFormat(parsed.detectedFormat);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapColumns(parsed.headers, preset));
      setStep('map');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBuildPreview = () => {
    if (!mapping.title) {
      setParseError('Please map a column to the Title field before continuing.');
      return;
    }
    setParseError('');
    const rows = buildImportPreview(rawRows, mapping, defaults, collection, releases);
    setPreviewRows(rows);
    setPreviewSearch('');
    setStep('preview');
  };

  const previewCounts = useMemo(() => {
    let isNew = 0;
    let dupBarcode = 0;
    let dupTitle = 0;
    let calMatches = 0;
    let likelyAnime = 0;
    let selected = 0;

    for (const r of previewRows) {
      if (r.duplicateReason === 'none') isNew++;
      else if (r.duplicateReason.startsWith('barcode')) dupBarcode++;
      else dupTitle++;
      if (r.matchedCalendarId) calMatches++;
      if (r.likelyAnime) likelyAnime++;
      if (r.selected) selected++;
    }

    return { isNew, dupBarcode, dupTitle, calMatches, likelyAnime, selected };
  }, [previewRows]);

  const visiblePreviewRows = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    return previewRows.filter((row) => {
      if (previewFilter === 'anime' && !row.likelyAnime) return false;
      if (previewFilter === 'new' && row.duplicateReason !== 'none') return false;
      if (previewFilter === 'duplicates' && row.duplicateReason === 'none') return false;
      if (previewFilter === 'calendar' && !row.matchedCalendarId) return false;
      if (q) {
        const hay = `${row.item.title} ${row.item.distributor} ${row.genres} ${row.item.upc} ${row.item.catalog} ${row.item.purchaseStore}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [previewRows, previewFilter, previewSearch]);

  const toggleRowSelected = (rowIndex: number) => {
    setPreviewRows((prev) =>
      prev.map((r) => (r.rowIndex === rowIndex ? { ...r, selected: !r.selected } : r))
    );
  };

  const setAllVisibleSelected = (value: boolean) => {
    const visibleSet = new Set(visiblePreviewRows.map((r) => r.rowIndex));
    setPreviewRows((prev) =>
      prev.map((r) => (visibleSet.has(r.rowIndex) ? { ...r, selected: value } : r))
    );
  };

  const selectOnlyLikelyAnime = () => {
    setPreviewRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected: r.likelyAnime && r.duplicateReason === 'none',
      }))
    );
    setPreviewFilter('anime');
  };

  const handleCommit = () => {
    const applied = applyImport(previewRows, strategy, collection);
    onCommitImport(applied.items);
    setResult(applied);
    setStep('done');
  };

  const resetWizard = () => {
    setStep('upload');
    setRawText('');
    setFilename('');
    setParseError('');
    setPreviewRows([]);
    setPreviewSearch('');
    setResult(null);
  };

  return (
    <section aria-labelledby="importer-heading">
      <div className="page-header">
        <div>
          <h1 id="importer-heading">Collection Importer</h1>
          <p className="page-subtitle">
            Import from My Movies (XML / CSV / TXT), Blu-ray.com CSV, CLZ Movies CSV, or generic CSV / JSON with barcode deduplication.
          </p>
        </div>
      </div>

      {parseError && <div className="banner error">{parseError}</div>}

      {step === 'upload' && (
        <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="form-grid">
            <div>
              <label className="field-label" htmlFor="imp-preset">
                Source Format
              </label>
              <select
                id="imp-preset"
                className="select"
                value={preset}
                onChange={(e) => setPreset(e.target.value as ImportFormatPreset)}
              >
                {PRESET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="imp-file">
                Choose File (.xml, .csv, .txt, .tsv, .json)
              </label>
              <label className="btn" style={{ width: '100%', justifyContent: 'flex-start' }}>
                <Upload size={15} />
                {filename || 'Select collection export file...'}
                <input
                  id="imp-file"
                  type="file"
                  accept=".xml,.csv,.txt,.tsv,.json,text/csv,application/xml,application/json"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
              </label>
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="imp-paste">
              Or Paste File Contents Directly
            </label>
            <textarea
              id="imp-paste"
              className="textarea mono"
              style={{ minHeight: 190 }}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste CSV, TSV, My Movies XML, Blu-ray.com CSV, CLZ CSV, or JSON here..."
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={handleParseNext}>
              Parse &amp; Map Columns
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}

      {step === 'map' && (
        <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h2>Map Columns</h2>
              <p className="page-subtitle">
                Detected <strong>{detectedFormat}</strong> with <strong>{rawRows.length}</strong> rows and{' '}
                <strong>{headers.length}</strong> columns.
              </p>
            </div>
          </div>

          <div className="form-grid">
            {TARGET_FIELDS.map((field) => (
              <div key={field.key}>
                <label className="field-label" htmlFor={`map-${field.key}`}>
                  {field.label} {field.required ? '*' : ''}
                </label>
                <select
                  id={`map-${field.key}`}
                  className="select"
                  value={mapping[field.key] || ''}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      [field.key]: e.target.value || undefined,
                    }))
                  }
                >
                  <option value="">— Not Mapped —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                      {rawRows[0]?.[h] ? ` (e.g. "${rawRows[0][h].slice(0, 28)}")` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="panel" style={{ padding: 14, background: 'var(--bg-subtle)' }}>
            <div style={{ fontWeight: 600, fontSize: '0.86rem', marginBottom: 10 }}>
              Fallback Defaults (when a column is empty or unmapped)
            </div>
            <div className="form-grid">
              <div>
                <label className="field-label" htmlFor="def-status">
                  Default Status
                </label>
                <select
                  id="def-status"
                  className="select"
                  value={defaults.status}
                  onChange={(e) =>
                    setDefaults((d) => ({ ...d, status: e.target.value as ReleaseStatus }))
                  }
                >
                  <option value="owned">Owned</option>
                  <option value="preordered">Pre-ordered</option>
                  <option value="wishlist">Wishlist</option>
                  <option value="skip">Skip</option>
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="def-format">
                  Default Format
                </label>
                <select
                  id="def-format"
                  className="select"
                  value={defaults.format}
                  onChange={(e) =>
                    setDefaults((d) => ({ ...d, format: e.target.value as ReleaseFormat }))
                  }
                >
                  <option value="Blu-ray">Blu-ray</option>
                  <option value="4K UHD">4K UHD</option>
                  <option value="DVD">DVD</option>
                  <option value="Multi">Multi</option>
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="def-region">
                  Default Region (when no barcode/country)
                </label>
                <select
                  id="def-region"
                  className="select"
                  value={defaults.region}
                  onChange={(e) =>
                    setDefaults((d) => ({ ...d, region: e.target.value as RegionCode }))
                  }
                >
                  <option value="US">US</option>
                  <option value="JP">JP</option>
                  <option value="UK">UK</option>
                  <option value="Free">Free</option>
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="def-curr">
                  Default Currency
                </label>
                <select
                  id="def-curr"
                  className="select"
                  value={defaults.currency}
                  onChange={(e) => setDefaults((d) => ({ ...d, currency: e.target.value }))}
                >
                  <option value="USD">USD</option>
                  <option value="JPY">JPY</option>
                  <option value="GBP">GBP</option>
                  <option value="EUR">EUR</option>
                  <option value="CAD">CAD</option>
                </select>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <button type="button" className="btn" onClick={() => setStep('upload')}>
              <ArrowLeft size={15} />
              Back
            </button>
            <button type="button" className="btn btn-primary" onClick={handleBuildPreview}>
              Preview &amp; Deduplicate
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}

      {step === 'preview' && (
        <div className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
            <div>
              <h2>Review &amp; Deduplicate</h2>
              <p className="page-subtitle">
                {previewCounts.isNew} new · {previewCounts.likelyAnime} likely anime ·{' '}
                {previewCounts.dupBarcode + previewCounts.dupTitle} duplicates · {previewCounts.calMatches} calendar matches
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label htmlFor="dup-strategy" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                Duplicates:
              </label>
              <select
                id="dup-strategy"
                className="select"
                style={{ width: 'auto' }}
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as DuplicateStrategy)}
              >
                <option value="skip">Skip Duplicates</option>
                <option value="merge">Merge Missing Fields</option>
                <option value="overwrite">Overwrite Existing</option>
              </select>
            </div>
          </div>

          <div className="filter-row">
            <div className="search-wrap">
              <Search size={16} />
              <input
                type="search"
                className="input search-input"
                placeholder="Filter preview by title, studio, genre, or barcode..."
                value={previewSearch}
                onChange={(e) => setPreviewSearch(e.target.value)}
                aria-label="Filter import preview"
              />
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={selectOnlyLikelyAnime}
              disabled={previewCounts.likelyAnime === 0}
              title="Checks only non-duplicate rows detected as anime and unchecks non-anime movies"
            >
              <Sparkles size={14} />
              Select Only Likely Anime ({previewCounts.likelyAnime})
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <div className="chip-group">
              {(
                [
                  ['all', `All (${previewRows.length})`],
                  ['anime', `Likely Anime (${previewCounts.likelyAnime})`],
                  ['new', `New (${previewCounts.isNew})`],
                  ['duplicates', `Duplicates (${previewCounts.dupBarcode + previewCounts.dupTitle})`],
                  ['calendar', `Calendar Match (${previewCounts.calMatches})`],
                ] as Array<[PreviewFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip ${previewFilter === key ? 'active' : ''}`}
                  onClick={() => setPreviewFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-sm" onClick={() => setAllVisibleSelected(true)}>
                Select Visible
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setAllVisibleSelected(false)}>
                Deselect Visible
              </button>
            </div>
          </div>

          <div className="table-scroll" style={{ maxHeight: 440 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Import</th>
                  <th>Title</th>
                  <th>Format / Region</th>
                  <th>Barcode / Catalog</th>
                  <th>Status &amp; Match</th>
                </tr>
              </thead>
              <tbody>
                {visiblePreviewRows.slice(0, 250).map((row) => (
                  <tr key={row.rowIndex}>
                    <td>
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={() => toggleRowSelected(row.rowIndex)}
                        aria-label={`Select row ${row.rowIndex}`}
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.item.title}</div>
                      {(row.item.distributor || row.genres) && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                          {[row.item.distributor, row.genres].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {row.item.purchaseStore && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {row.item.purchaseStore}
                          {row.item.pricePaid ? ` · ${row.item.pricePaid} ${row.item.currency}` : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="tags-row">
                        <span className="tag">{row.item.format}</span>
                        <span className="tag tag-region">{row.item.region}</span>
                        {row.item.edition && <span className="tag tag-edition">{row.item.edition}</span>}
                      </div>
                    </td>
                    <td className="mono">{row.item.upc || row.item.catalog || '—'}</td>
                    <td>
                      <div className="tags-row">
                        {row.duplicateReason === 'none' ? (
                          <span className="tag" style={{ color: 'var(--status-owned)' }}>
                            New
                          </span>
                        ) : (
                          <span className="tag tag-live">
                            Dup ({row.duplicateReason.replace('_', ' ')})
                          </span>
                        )}
                        {row.likelyAnime && (
                          <span
                            className="tag tag-uhd"
                            title={row.animeReasons.join(', ')}
                          >
                            Anime ({row.animeReasons[0]})
                          </span>
                        )}
                        {row.matchedCalendarId && (
                          <span className="tag" style={{ color: 'var(--status-wishlist)' }}>
                            Calendar Linked
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visiblePreviewRows.length > 250 && (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Showing first 250 rows in preview table; all {visiblePreviewRows.length} selected rows will still import.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <button type="button" className="btn" onClick={() => setStep('map')}>
              <ArrowLeft size={15} />
              Adjust Mapping
            </button>
            <button type="button" className="btn btn-primary" onClick={handleCommit}>
              <FileSpreadsheet size={15} />
              Import {previewCounts.selected} Selected Items
            </button>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <div className="panel panel-pad empty-state">
          <CheckCircle2 size={42} style={{ color: 'var(--status-owned)', marginBottom: 10 }} />
          <h3>Import Complete</h3>
          <p style={{ marginBottom: 16 }}>
            Added <strong>{result.added}</strong> new items · Updated <strong>{result.updated}</strong> existing ·
            Skipped <strong>{result.skipped}</strong>
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={resetWizard}>
              Import Another File
            </button>
            <button type="button" className="btn btn-primary" onClick={onGoToCollection}>
              View My Collection
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
