import React, { useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderSearch,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, CollectionItem, ThemePreference } from '../types/models';
import { clearCachedCalendarData } from '../services/db';
import {
  createBackupPayload,
  DEFAULT_DATA_URL,
  downloadTextFile,
  exportCollectionToCsv,
  getActiveCollection,
  UPSTREAM_DATA_URL,
} from '../services/storage';
import {
  createTrackerSpreadsheet,
  findExistingSpreadsheets,
} from '../services/googleSheetsSync';

interface SettingsViewProps {
  settings: AppSettings;
  collection: CollectionItem[];
  releaseCount: number;
  fetchedAt: string;
  googleToken: string | null;
  syncBusy: boolean;
  syncFeedback: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshCalendar: (overrideUrl?: string) => void;
  onGoogleSignIn: () => Promise<string | null>;
  onGoogleSignOut: () => void;
  onSyncNow: (overrideSheetId?: string, overrideToken?: string) => Promise<void>;
  onReplaceCollection: (items: CollectionItem[]) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  collection,
  releaseCount,
  fetchedAt,
  googleToken,
  syncBusy,
  syncFeedback,
  onUpdateSettings,
  onRefreshCalendar,
  onGoogleSignIn,
  onGoogleSignOut,
  onSyncNow,
  onReplaceCollection,
}) => {
  const [dataUrlDraft, setDataUrlDraft] = useState(settings.dataUrl);
  const [clientIdDraft, setClientIdDraft] = useState(settings.googleClientId);
  const [sheetIdDraft, setSheetIdDraft] = useState(settings.spreadsheetId);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(!settings.googleClientId);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [foundSheets, setFoundSheets] = useState<Array<{ id: string; name: string; modifiedTime?: string }>>([]);
  const [localNotice, setLocalNotice] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const activeCount = getActiveCollection(collection).length;

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(origin);
      setCopiedOrigin(true);
      setTimeout(() => setCopiedOrigin(false), 2000);
    } catch {
      setLocalNotice(`Copy manually: ${origin}`);
    }
  };

  const handleSaveDataUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = dataUrlDraft.trim() || DEFAULT_DATA_URL;
    setDataUrlDraft(cleaned);
    onUpdateSettings({ dataUrl: cleaned });
    onRefreshCalendar(cleaned);
  };

  const handleSaveGoogleIds = () => {
    onUpdateSettings({
      googleClientId: clientIdDraft.trim(),
      spreadsheetId: sheetIdDraft.trim(),
    });
    setLocalNotice('Saved Google Sync credentials locally.');
  };

  const ensureToken = async (): Promise<string | null> => {
    const cleanClient = clientIdDraft.trim();
    if (cleanClient !== settings.googleClientId) {
      onUpdateSettings({ googleClientId: cleanClient });
    }
    if (googleToken) return googleToken;
    return await onGoogleSignIn();
  };

  const handleCreateSheet = async () => {
    setSheetBusy(true);
    setLocalNotice('');
    try {
      const token = await ensureToken();
      if (!token) return;
      const created = await createTrackerSpreadsheet(token);
      setSheetIdDraft(created.spreadsheetId);
      onUpdateSettings({ spreadsheetId: created.spreadsheetId });
      setLocalNotice(`Created spreadsheet "${created.spreadsheetId}" and ran initial sync.`);
      await onSyncNow(created.spreadsheetId, token);
    } catch (err) {
      setLocalNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSheetBusy(false);
    }
  };

  const handleFindSheets = async () => {
    setSheetBusy(true);
    setLocalNotice('');
    try {
      const token = await ensureToken();
      if (!token) return;
      const files = await findExistingSpreadsheets(token);
      setFoundSheets(files);
      if (files.length === 0) {
        setLocalNotice('No existing "Anime Shelf Collection" spreadsheet found via drive.file scope. Create a new one below.');
      }
    } catch (err) {
      setLocalNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSheetBusy(false);
    }
  };

  const handleSelectExistingSheet = async (id: string) => {
    setSheetIdDraft(id);
    onUpdateSettings({ spreadsheetId: id });
    setFoundSheets([]);
    await onSyncNow(id);
  };

  const handleExportJson = () => {
    const payload = createBackupPayload(collection, settings);
    downloadTextFile(
      `anime-shelf-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  };

  const handleRestoreJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const items: CollectionItem[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : [];
      if (items.length === 0) {
        setLocalNotice('Backup file contained 0 items.');
        return;
      }
      onReplaceCollection(items);
      if (parsed?.settings?.dataUrl) {
        setDataUrlDraft(parsed.settings.dataUrl);
        onUpdateSettings({ dataUrl: parsed.settings.dataUrl });
      }
      setLocalNotice(`Restored ${items.filter((i) => !i.deleted).length} collection items from backup.`);
    } catch (err) {
      setLocalNotice(`Invalid JSON backup: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <section aria-labelledby="settings-heading">
      <div className="page-header">
        <div>
          <h1 id="settings-heading">Settings &amp; Sync</h1>
          <p className="page-subtitle">
            Configure your data pipeline feed, Google Sheets two-way sync, offline cache, and appearance.
          </p>
        </div>
      </div>

      {localNotice && (
        <div className="banner">
          <span>{localNotice}</span>
          <button type="button" className="btn btn-sm" onClick={() => setLocalNotice('')}>
            Dismiss
          </button>
        </div>
      )}

      <div className="settings-stack">
        {/* Calendar Data Source */}
        <article className="panel settings-card">
          <div className="settings-card-header">
            <div>
              <h2>
                <Database size={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />
                Calendar Feed (<code>data.json</code>)
              </h2>
              <p className="page-subtitle">
                {releaseCount.toLocaleString()} releases cached
                {fetchedAt ? ` · Last updated ${new Date(fetchedAt).toLocaleString()}` : ''}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveDataUrl} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="set-data-url">
                data.json URL
              </label>
              <input
                id="set-data-url"
                type="url"
                className="input mono"
                value={dataUrlDraft}
                onChange={(e) => setDataUrlDraft(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="submit" className="btn btn-primary">
                <RefreshCw size={15} />
                Save &amp; Refresh Feed
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setDataUrlDraft(DEFAULT_DATA_URL);
                  onUpdateSettings({ dataUrl: DEFAULT_DATA_URL });
                  onRefreshCalendar(DEFAULT_DATA_URL);
                }}
              >
                Use Fork Default
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setDataUrlDraft(UPSTREAM_DATA_URL);
                  onUpdateSettings({ dataUrl: UPSTREAM_DATA_URL });
                  onRefreshCalendar(UPSTREAM_DATA_URL);
                }}
              >
                Use Upstream Feed
              </button>
            </div>
          </form>
        </article>

        {/* Google Sheets Sync (Option A: GIS + drive.file) */}
        <article className="panel settings-card">
          <div className="settings-card-header">
            <div>
              <h2>
                <Cloud size={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />
                Google Sheets Sync (Client-Side Option A)
              </h2>
              <p className="page-subtitle">
                Uses Google Identity Services with <code>drive.file</code> scope — your data stays inside your own Google Drive spreadsheet with zero backend servers.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowSetupGuide((s) => !s)}
            >
              {showSetupGuide ? 'Hide Guide' : 'Setup Guide'}
            </button>
          </div>

          {showSetupGuide && (
            <div className="panel" style={{ padding: 14, background: 'var(--bg-subtle)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Guided 2-Minute Setup (Any User)</div>
              <ol className="checklist">
                <li>
                  Open Google Cloud Console → Create or select a project → Enable{' '}
                  <strong>Google Sheets API</strong> and <strong>Google Drive API</strong>.
                </li>
                <li>
                  Configure <strong>OAuth consent screen</strong> (External → Add your Google account as a Test User, or Publish).
                </li>
                <li>
                  Create <strong>Credentials → OAuth client ID → Web application</strong> and add this exact Authorized JavaScript Origin:
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    <code>{origin}</code>
                    <button type="button" className="btn btn-sm" onClick={handleCopyOrigin}>
                      {copiedOrigin ? <Check size={13} /> : <Copy size={13} />}
                      {copiedOrigin ? 'Copied!' : 'Copy Origin'}
                    </button>
                  </div>
                </li>
                <li>
                  Paste your OAuth Client ID below, click <strong>Sign in with Google</strong>, then click{' '}
                  <strong>Create Tracker Spreadsheet</strong> (or <strong>Find Existing</strong> on a second device).
                </li>
              </ol>
            </div>
          )}

          <div className="form-grid">
            <div className="form-full">
              <label className="field-label" htmlFor="gs-client-id">
                Google OAuth Client ID
              </label>
              <input
                id="gs-client-id"
                className="input mono"
                value={clientIdDraft}
                onChange={(e) => setClientIdDraft(e.target.value)}
                onBlur={handleSaveGoogleIds}
                placeholder="1234567890-abcdefg.apps.googleusercontent.com"
              />
            </div>

            <div className="form-full">
              <label className="field-label" htmlFor="gs-sheet-id">
                Google Spreadsheet ID
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  id="gs-sheet-id"
                  className="input mono"
                  style={{ flex: '1 1 240px' }}
                  value={sheetIdDraft}
                  onChange={(e) => setSheetIdDraft(e.target.value)}
                  onBlur={handleSaveGoogleIds}
                  placeholder="Created automatically on 1-click setup"
                />
                {sheetIdDraft.trim() && (
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetIdDraft.trim())}/edit`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn"
                  >
                    Open Sheet <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {!googleToken ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={syncBusy || sheetBusy}
                onClick={async () => {
                  const cleanClient = clientIdDraft.trim();
                  onUpdateSettings({ googleClientId: cleanClient });
                  await onGoogleSignIn();
                }}
              >
                Sign in with Google
              </button>
            ) : (
              <button type="button" className="btn" onClick={onGoogleSignOut}>
                <LogOut size={15} />
                Disconnect Google Session
              </button>
            )}

            <button
              type="button"
              className="btn"
              disabled={sheetBusy || syncBusy}
              onClick={handleCreateSheet}
            >
              <FileSpreadsheet size={15} />
              {sheetBusy ? 'Working...' : '1-Click Create Tracker Sheet'}
            </button>

            <button
              type="button"
              className="btn"
              disabled={sheetBusy || syncBusy}
              onClick={handleFindSheets}
            >
              <FolderSearch size={15} />
              Find Existing Sheet
            </button>

            <button
              type="button"
              className="btn btn-primary"
              disabled={syncBusy || sheetBusy || !sheetIdDraft.trim()}
              onClick={() => {
                handleSaveGoogleIds();
                onSyncNow(sheetIdDraft.trim());
              }}
            >
              <RefreshCw size={15} />
              {syncBusy ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>

          {foundSheets.length > 0 && (
            <div className="panel panel-pad" style={{ background: 'var(--bg-subtle)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Select Existing Spreadsheet:</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {foundSheets.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="btn"
                    style={{ justifyContent: 'space-between' }}
                    onClick={() => handleSelectExistingSheet(f.id)}
                  >
                    <span>{f.name}</span>
                    <span className="mono" style={{ fontSize: '0.75rem' }}>
                      {f.id.slice(0, 14)}...
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.autoSync}
                onChange={(e) => onUpdateSettings({ autoSync: e.target.checked })}
              />
              Auto-sync when Google session is active
            </label>

            <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {syncFeedback ||
                (settings.lastSyncedAt
                  ? `Last synced ${new Date(settings.lastSyncedAt).toLocaleString()}`
                  : 'Not synced yet')}
            </span>
          </div>
        </article>

        {/* Backup & Restore */}
        <article className="panel settings-card">
          <h2>Backup &amp; Local Data</h2>
          <p className="page-subtitle">
            Currently storing <strong>{activeCount}</strong> active items offline in browser storage.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn" onClick={handleExportJson}>
              <Download size={15} />
              Export JSON Backup
            </button>

            <label className="btn" style={{ margin: 0 }}>
              <Upload size={15} />
              Restore JSON Backup
              <input
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleRestoreJson}
              />
            </label>

            <button
              type="button"
              className="btn"
              onClick={() => {
                const csv = exportCollectionToCsv(collection);
                downloadTextFile(
                  `anime-shelf-collection-${new Date().toISOString().slice(0, 10)}.csv`,
                  csv,
                  'text/csv;charset=utf-8'
                );
              }}
              disabled={activeCount === 0}
            >
              <Download size={15} />
              Export CSV
            </button>

            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                await clearCachedCalendarData();
                setLocalNotice('Cleared cached data.json from IndexedDB.');
              }}
            >
              <Trash2 size={15} />
              Clear Calendar Cache
            </button>
          </div>
        </article>

        {/* Appearance & Defaults */}
        <article className="panel settings-card">
          <h2>Appearance &amp; Filter Defaults</h2>
          <div className="form-grid">
            <div>
              <label className="field-label" htmlFor="set-theme">
                Theme
              </label>
              <select
                id="set-theme"
                className="select"
                value={settings.theme}
                onChange={(e) => onUpdateSettings({ theme: e.target.value as ThemePreference })}
              >
                <option value="system">System Default</option>
                <option value="light">Washi Light</option>
                <option value="dark">Sumi Dark</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hideLiveAction}
                onChange={(e) => onUpdateSettings({ hideLiveAction: e.target.checked })}
              />
              Hide Live-Action in Calendar
            </label>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hideOwned}
                onChange={(e) => onUpdateSettings({ hideOwned: e.target.checked })}
              />
              Hide Owned in Calendar
            </label>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={settings.hideSkipped}
                onChange={(e) => onUpdateSettings({ hideSkipped: e.target.checked })}
              />
              Hide Skipped in Calendar
            </label>
          </div>
        </article>
      </div>
    </section>
  );
};
