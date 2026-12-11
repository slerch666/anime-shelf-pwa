import { describe, expect, it } from 'vitest';
import type { CalendarRelease, CollectionItem } from '../types/models';
import {
  applyImport,
  autoMapColumns,
  buildImportPreview,
  parseImportSource,
} from './importers';

const SAMPLE_CALENDAR: CalendarRelease[] = [
  {
    id: 'upc:826663181449',
    seriesKey: 'myneighbortotoro',
    seriesTitle: 'My Neighbor Totoro',
    englishSeriesTitle: '',
    englishTitle: '',
  titleMT: '',
    title: 'My Neighbor Totoro',
    volume: '1',
    distributor: 'GKIDS',
    format: 'Blu-ray',
    upc: '826663181449',
    catalog: '',
    region: 'US',
    rawRegion: 'A',
    discRegion: '',
    edition: '',
    date: '2020-02-04',
    isUndated: false,
    link: 'https://store.gkids.com/products/my-neighbor-totoro',
    altLink: '',
    price: null,
    currency: '',
    subs: '',
    origin: 'JP',
    category: 'TV',
    isLiveAction: false,
    normalizedBaseTitle: 'myneighbortotoro',
  },
];

const EXISTING_ITEM: CollectionItem = {
  id: 'col-1',
  status: 'owned',
  source: 'manual',
  title: 'My Neighbor Totoro [Blu-ray + DVD]',
  normalizedTitle: 'myneighbortotoro',
  distributor: 'GKIDS',
  format: 'Blu-ray',
  edition: '',
  region: 'US',
  upc: '826663181449',
  catalog: '',
  releaseDate: '2020-02-04',
  storeUrl: '',
  purchaseDate: '',
  pricePaid: '',
  currency: 'USD',
  purchaseStore: '',
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('collection importers', () => {
  it('parses My Movies XML export and maps columns automatically', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<Titles>
  <Title>
    <LocalTitle>Spirited Away</LocalTitle>
    <Barcode>826663181586</Barcode>
    <Type>Blu-ray</Type>
    <Country>United States</Country>
    <Edition>Limited Edition Steelbook</Edition>
    <Studio>GKIDS</Studio>
    <PurchaseDate>2025-11-20</PurchaseDate>
    <PurchasePrice>24.99</PurchasePrice>
    <PurchasePlace>Target</PurchasePlace>
    <Notes>Mint slip</Notes>
  </Title>
</Titles>`;

    const parsed = parseImportSource(xml, 'mymovies.xml', 'auto');
    expect(parsed.detectedFormat).toBe('mymovies_xml');
    expect(parsed.rows).toHaveLength(1);
    const mapping = autoMapColumns(parsed.headers, 'mymovies_xml');
    expect(mapping.title).toBe('LocalTitle');
    expect(mapping.upc).toBe('Barcode');
    expect(mapping.purchaseStore).toBe('PurchasePlace');

    const preview = buildImportPreview(
      parsed.rows,
      mapping,
      { status: 'owned', format: 'Blu-ray', region: 'US', currency: 'USD' },
      [],
      SAMPLE_CALENDAR
    );
    expect(preview).toHaveLength(1);
    expect(preview[0].item.title).toBe('Spirited Away');
    expect(preview[0].item.upc).toBe('826663181586');
    expect(preview[0].item.edition).toBe('Limited Edition Steelbook');
    expect(preview[0].item.purchaseStore).toBe('Target');
    expect(preview[0].item.pricePaid).toBe('24.99');
  });

  it('parses Blu-ray.com CSV, CLZ CSV, and My Movies CSV/TXT', () => {
    const blurayCsv = `Title,EAN/UPC,Format,Country,Studio,Date added,Price,Retailer
"Akira (4K UHD)",013132639185,"4K Ultra HD",USA,Funimation,2024-05-01,$34.99,Amazon`;
    const p1 = parseImportSource(blurayCsv, 'bluray.csv', 'auto');
    expect(p1.detectedFormat).toBe('bluray_com_csv');
    const m1 = autoMapColumns(p1.headers);
    expect(m1.upc).toBe('EAN/UPC');
    expect(m1.purchaseStore).toBe('Retailer');

    const clzCsv = `Title,Barcode,Format,Region,Studio,Purchase Date,Purchase Price,Purchase Store,Collection Status,Box Set
Cowboy Bebop Complete,704400012345,Blu-ray,A,Funimation,2023-03-10,29.99,Right Stuf,In Collection,Standard`;
    const p2 = parseImportSource(clzCsv, 'clz.csv', 'auto');
    expect(p2.detectedFormat).toBe('clz_csv');
    expect(p2.rows[0]['Purchase Store']).toBe('Right Stuf');

    const mmTxt = `Local Title\tBarcode\tMedia Type\tCountry\tPurchase Place\nPerfect Blue\t826663195774\tBlu-ray\tUSA\tGKIDS Store`;
    const p3 = parseImportSource(mmTxt, 'export.txt', 'auto');
    expect(p3.detectedFormat).toBe('mymovies_csv');
    expect(p3.rows[0].Barcode).toBe('826663195774');
  });

  it('deduplicates barcodes across 12/13-digit zero prefix and supports skip vs merge strategies', () => {
    const csv = `Title,UPC,Format,Purchase Store,Price Paid,Notes
My Neighbor Totoro,0826663181449,Blu-ray,GKIDS Store,22.99,With slipcover
"Evangelion 3.0+1.11",826663241204,4K UHD,GKIDS Store,59.99,Collector set
"Evangelion 3.0+1.11 (Duplicate row)",0826663241204,4K UHD,Amazon,54.99,`;

    const parsed = parseImportSource(csv, 'generic.csv', 'generic_csv');
    const mapping = autoMapColumns(parsed.headers);
    const preview = buildImportPreview(
      parsed.rows,
      mapping,
      { status: 'owned', format: 'Blu-ray', region: 'US', currency: 'USD' },
      [EXISTING_ITEM],
      SAMPLE_CALENDAR
    );

    expect(preview).toHaveLength(3);
    expect(preview[0].duplicateReason).toBe('barcode_existing');
    expect(preview[0].selected).toBe(false);
    expect(preview[0].matchedCalendarId).toBe('upc:826663181449');

    expect(preview[1].duplicateReason).toBe('none');
    expect(preview[1].selected).toBe(true);

    expect(preview[2].duplicateReason).toBe('barcode_batch');
    expect(preview[2].selected).toBe(false);

    // Strategy: skip -> adds only Evangelion (first row)
    const skipRes = applyImport(preview, 'skip', [EXISTING_ITEM]);
    expect(skipRes.added).toBe(1);
    expect(skipRes.updated).toBe(0);
    expect(skipRes.items).toHaveLength(2);

    // Strategy: merge -> select row 0 and merge purchase details into EXISTING_ITEM
    preview[0].selected = true;
    const mergeRes = applyImport(preview, 'merge', [EXISTING_ITEM]);
    expect(mergeRes.added).toBe(1);
    expect(mergeRes.updated).toBe(1);
    const updatedTotoro = mergeRes.items.find((x) => x.id === 'col-1');
    expect(updatedTotoro?.purchaseStore).toBe('GKIDS Store');
    expect(updatedTotoro?.pricePaid).toBe('22.99');
  });

  it('imports Japanese JAN backup JSON cleanly', () => {
    const json = JSON.stringify([
      {
        Title: 'Macross Plus Complete Blu-ray Box (JP Import)',
        Barcode: '4934569358509',
        Format: 'Blu-ray',
        Price: '¥18500',
        Store: 'CDJapan',
      },
    ]);
    const parsed = parseImportSource(json, 'imports.json', 'auto');
    expect(parsed.detectedFormat).toBe('json');
    const mapping = autoMapColumns(parsed.headers);
    const preview = buildImportPreview(
      parsed.rows,
      mapping,
      { status: 'owned', format: 'Blu-ray', region: 'US', currency: 'USD' },
      [],
      []
    );
    expect(preview[0].item.region).toBe('JP');
    expect(preview[0].item.currency).toBe('JPY');
    expect(preview[0].item.pricePaid).toBe('18500');
    expect(preview[0].likelyAnime).toBe(true);
    expect(preview[0].animeReasons).toContain('JP JAN');
  });

  it('flags anime vs non-anime discs in mixed My Movies XML exports using Genres, Studios, Calendar, and JAN', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<Titles>
  <Title>
    <LocalTitle>The Matrix</LocalTitle>
    <Barcode>085391163022</Barcode>
    <Type>4K Ultra HD</Type>
    <Studios><Studio>Warner Bros.</Studio></Studios>
    <Genres><Genre>Action</Genre><Genre>Sci-Fi</Genre></Genres>
  </Title>
  <Title>
    <LocalTitle>Cowboy Bebop: The Movie</LocalTitle>
    <Barcode>043396095953</Barcode>
    <Type>Blu-ray</Type>
    <Studios><Studio>Sony Pictures</Studio></Studios>
    <Genres><Genre>Anime</Genre><Genre>Sci-Fi</Genre></Genres>
  </Title>
  <Title>
    <LocalTitle>Redline</LocalTitle>
    <Barcode>013132601236</Barcode>
    <Type>Blu-ray</Type>
    <Studios><Studio>Madhouse</Studio></Studios>
    <Genres><Genre>Action</Genre></Genres>
  </Title>
</Titles>`;

    const parsed = parseImportSource(xml, 'all-discs.xml', 'auto');
    const mapping = autoMapColumns(parsed.headers, 'mymovies_xml');
    expect(mapping.genres).toBe('Genres');

    const preview = buildImportPreview(
      parsed.rows,
      mapping,
      { status: 'owned', format: 'Blu-ray', region: 'US', currency: 'USD' },
      [],
      SAMPLE_CALENDAR
    );

    expect(preview).toHaveLength(3);
    expect(preview[0].item.title).toBe('The Matrix');
    expect(preview[0].likelyAnime).toBe(false);

    expect(preview[1].item.title).toBe('Cowboy Bebop: The Movie');
    expect(preview[1].likelyAnime).toBe(true);
    expect(preview[1].animeReasons).toContain('Genre: Anime');

    expect(preview[2].item.title).toBe('Redline');
    expect(preview[2].likelyAnime).toBe(true);
    expect(preview[2].animeReasons).toContain('Anime Label');
  });
});
