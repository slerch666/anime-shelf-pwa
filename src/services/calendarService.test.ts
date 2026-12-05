import { describe, expect, it } from 'vitest';
import type { CollectionItem, RawAnimeReleaseData } from '../types/models';
import {
  findExactCollectionMatch,
  findOtherOwnedEditions,
  parseCalendarData,
} from './calendarService';

const SAMPLE_RAW: RawAnimeReleaseData = {
  series: [
    ['totoro', 'My Neighbor Totoro', 'JP', 'TV'],
    ['lovepop', 'LOVE & POP', 'JP', 'live-action'],
    ['unluck', 'Undead Unluck', 'JP', 'TV'],
  ],
  publishers: ['GKIDS', 'Anime Limited'],
  data: [
    [0, 'https://store.gkids.com/products/totoro-std', 0, 'My Neighbor Totoro', '1', 2, '826663181449', '2018-05-01', '', 'A', ''],
    [0, 'https://store.gkids.com/products/totoro-sb', 0, 'My Neighbor Totoro Limited Edition Steelbook', '2', 2, '826663271003', '2026-10-06', '', 'A', 'SteelBook'],
    [1, 'https://store.gkids.com/products/love-pop', 0, 'LOVE & POP', '1', 2, '199874404844', '2026-09-15', '', 'A', ''],
    [2, 'https://alltheanime.com/products/undead-unluck-uk', 1, 'Undead Unluck - Blu-ray', '1', 2, 'ANI1207', '2026-09-14', 'ANI1207', 'B', 'LE'],
  ],
};

describe('calendarService', () => {
  it('parses data.json entries, regions, UPC vs catalog, and live-action flag', () => {
    const releases = parseCalendarData(SAMPLE_RAW);
    expect(releases).toHaveLength(4);

    const [totoroStd, totoroSb, lovePop, ukEdition] = releases;
    expect(totoroStd.id).toBe('upc:826663181449');
    expect(totoroStd.region).toBe('US');
    expect(totoroStd.isLiveAction).toBe(false);

    expect(totoroSb.edition).toBe('SteelBook');
    expect(totoroSb.normalizedBaseTitle).toBe('myneighbortotoro');

    expect(lovePop.isLiveAction).toBe(true);
    expect(lovePop.category).toBe('live-action');

    expect(ukEdition.upc).toBe('');
    expect(ukEdition.catalog).toBe('ANI1207');
    expect(ukEdition.region).toBe('UK');
    expect(ukEdition.distributor).toBe('Anime Limited');
  });

  it('detects "You own another edition" while excluding the exact owned disc', () => {
    const releases = parseCalendarData(SAMPLE_RAW);
    const [totoroStd, totoroSb, lovePop] = releases;

    const ownedTotoroStd: CollectionItem = {
      id: 'cal-upc:826663181449',
      status: 'owned',
      source: 'calendar',
      calendarId: totoroStd.id,
      seriesKey: 'totoro',
      title: 'My Neighbor Totoro',
      normalizedTitle: 'myneighbortotoro',
      distributor: 'GKIDS',
      format: 'Blu-ray',
      edition: '',
      region: 'US',
      upc: '826663181449',
      catalog: '',
      releaseDate: '2018-05-01',
      storeUrl: '',
      purchaseDate: '2025-01-01',
      pricePaid: '19.99',
      currency: 'USD',
      purchaseStore: 'GKIDS',
      notes: '',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    };

    const collection = [ownedTotoroStd];

    // Exact match exists on totoroStd, NOT on totoroSb
    expect(findExactCollectionMatch(totoroStd, collection)?.id).toBe(ownedTotoroStd.id);
    expect(findExactCollectionMatch(totoroSb, collection)).toBeUndefined();

    // totoroStd should NOT show "you own another edition" for itself
    expect(findOtherOwnedEditions(totoroStd, collection)).toHaveLength(0);

    // totoroSb MUST show "you own another edition" (both via seriesKey and normalizedBaseTitle)
    const others = findOtherOwnedEditions(totoroSb, collection);
    expect(others).toHaveLength(1);
    expect(others[0].id).toBe(ownedTotoroStd.id);

    // Unrelated film has 0
    expect(findOtherOwnedEditions(lovePop, collection)).toHaveLength(0);
  });

  it('parses Japanese release extras (English series name, JPY price, eng-subs, CDJapan link) and matches US owned editions', () => {
    const rawWithJp: RawAnimeReleaseData = {
      series: [
        ['葬送のフリーレン', '葬送のフリーレン', 'JP', 'TV', "Frieren: Beyond Journey's End"],
      ],
      publishers: ['東宝'],
      data: [
        [
          0,
          'https://books.rakuten.co.jp/rb/17654321/',
          0,
          '葬送のフリーレン Vol.1 (初回生産限定版)',
          '1',
          2,
          '4988104138019',
          '2026-10-21',
          'TBR-34001D',
          'JP',
          'LE',
          13200,
          'JPY',
          'eng',
          'Frieren Vol.1 [Limited Release]',
          'Free',
          'https://www.cdjapan.co.jp/product/TBR-34001D',
        ],
      ],
    };

    const [jp] = parseCalendarData(rawWithJp);
    expect(jp.region).toBe('JP');
    expect(jp.englishSeriesTitle).toBe("Frieren: Beyond Journey's End");
    expect(jp.englishTitle).toBe('Frieren Vol.1 [Limited Release]');
    expect(jp.price).toBe(13200);
    expect(jp.currency).toBe('JPY');
    expect(jp.subs).toBe('eng');
    expect(jp.discRegion).toBe('Free');
    expect(jp.altLink).toBe('https://www.cdjapan.co.jp/product/TBR-34001D');

    // Owned US edition of Frieren should be detected as "another edition" of the JP disc
    const ownedUsFrieren: CollectionItem = {
      id: 'us-frieren',
      status: 'owned',
      source: 'manual',
      title: "Frieren: Beyond Journey's End",
      normalizedTitle: 'frierenbeyondjourneysend',
      distributor: 'Crunchyroll',
      format: 'Blu-ray',
      edition: '',
      region: 'US',
      upc: '704400109999',
      catalog: '',
      releaseDate: '2025-11-01',
      storeUrl: '',
      purchaseDate: '2025-11-05',
      pricePaid: '49.99',
      currency: 'USD',
      purchaseStore: 'Crunchyroll',
      notes: '',
      createdAt: '2025-11-05T00:00:00Z',
      updatedAt: '2025-11-05T00:00:00Z',
    };
    expect(findOtherOwnedEditions(jp, [ownedUsFrieren])).toHaveLength(1);
  });
});
