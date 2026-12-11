import { describe, expect, it } from 'vitest';
import type { CollectionItem, MaayaRelease } from '../types/models';
import { deriveMaayaFeedUrl, findMaayaCollectionMatch } from './maayaService';

describe('maayaService', () => {
  it('derives maaya.json URL from data.json URL', () => {
    expect(deriveMaayaFeedUrl('https://slerch666.github.io/animerelease.github.io/data.json')).toBe(
      'https://slerch666.github.io/animerelease.github.io/maaya.json'
    );
  });

  it('matches Maaya releases in collection by calendarId or catalog code', () => {
    const rel: MaayaRelease = {
      id: 'hmv:17294928',
      sku: '17294928',
      titleEn: '',
    titleEnMT: true,
    title: '坂本真綾30周年記念LIVE Route B',
      format: 'Blu-ray',
      edition: '',
      date: '2026-12-09',
      price: 7920,
      currency: 'JPY',
      catalog: 'VTXL-64',
      label: 'Flying Dog',
      hmvUrl: 'https://www.hmv.co.jp/artist_x/item_17294928',
      cdjapanUrl: 'https://www.cdjapan.co.jp/product/VTXL-64',
      firstSeen: '2026-12-11T20:00:00Z',
    };

    const byCatalog: CollectionItem = {
      id: 'manual-1',
      status: 'preordered',
      source: 'manual',
      title: 'Maaya M30 Route B',
      normalizedTitle: 'maayam30routeb',
      distributor: 'Flying Dog',
      format: 'Blu-ray',
      edition: '',
      region: 'JP',
      upc: '',
      catalog: 'VTXL64',
      releaseDate: '2026-12-09',
      storeUrl: '',
      purchaseDate: '',
      pricePaid: '7920',
      currency: 'JPY',
      purchaseStore: 'CDJapan',
      notes: '',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    expect(findMaayaCollectionMatch(rel, [byCatalog])?.id).toBe('manual-1');
  });
});
