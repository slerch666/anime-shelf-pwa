# Anime Shelf PWA

Offline-first **Anime Release Calendar** + **"I Bought This" Physical Media Collection Tracker** built with Vite, React, TypeScript, and `vite-plugin-pwa`.

## Two-Repo Architecture

1. **Data Pipeline Fork** ([`slerch666/animerelease.github.io`](https://github.com/slerch666/animerelease.github.io)):
   - Automated daily scrapers (`mediaocd`, `sentai`, `alltheanime`, `gkids`) publishing `data.json` to `https://slerch666.github.io/animerelease.github.io/data.json`.
   - Includes `lnrelease/source/gkids.py` covering `store.gkids.com` 4K UHD / Blu-ray / DVD discs with `live-action` tagging.
2. **Frontend PWA** (`slerch666/anime-shelf-pwa`, this repo):
   - Deployed via GitHub Pages at `https://slerch666.github.io/anime-shelf-pwa/`.

## Features

- **Release Calendar**: Search, filter by distributor (including GKIDS), format (`4K UHD`, `Blu-ray`, `DVD`, `Multi`), region (`US`, `JP`, `UK`, `Free`), edition, `Hide Live-Action`, `Hide Owned`, `Hide Skipped`, **"You own another edition"** detection, direct store Buy/Pre-order links, and 1-tap status buttons (`Wishlist` / `Pre-ordered` / `Owned` / `Skip`).
- **My Collection**: Track both calendar-linked discs and manually added custom titles (Japanese imports, OOP releases) with optional purchase date, price paid & currency, store, region, format, edition, UPC/JAN barcode, and notes.
- **Camera Barcode Scanner**: Hybrid native `BarcodeDetector` + `@zxing/browser` fallback supporting `UPC-A` and `EAN-13` / Japanese `JAN` (`45`/`49`), plus photo upload and manual entry.
- **Multi-Format Importer**: Guided 4-step import wizard for **My Movies** (XML & CSV/TXT), **Blu-ray.com** CSV, **CLZ Movies** CSV, and **Generic CSV/TSV/JSON** with interactive column mapping, preview, and barcode deduplication.
- **Google Sheets Sync (Option A)**: Client-side Google Identity Services (`drive.file` scope) — enter any Google OAuth Client ID in **Settings**, click **1-Click Create Tracker Sheet**, and sync across devices with deterministic Last-Write-Wins merging. No hardcoded sheet or client IDs.
- **Offline-First & Backups**: IndexedDB `data.json` cache, `localStorage` persistence, Service Worker offline app shell, and JSON/CSV export & restore.

## Development

```bash
npm install
npm run dev
```

## Verification

```bash
npm run typecheck
npm test
npm run build
```

## Google Sheets Option A Setup

1. Create a Google Cloud project and enable **Google Sheets API** and **Google Drive API**.
2. Create an **OAuth 2.0 Client ID (Web application)** and add your app origin (`https://slerch666.github.io` for production or `http://localhost:5173` for local dev) to **Authorized JavaScript origins**.
3. Open **Settings → Google Sheets Sync**, paste your Client ID, sign in with Google, and click **1-Click Create Tracker Sheet** (or **Find Existing Sheet** on another device).
