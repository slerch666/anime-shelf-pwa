import { describe, expect, it } from 'vitest';
import type { CollectionItem } from '../types/models';
import {
  deserializeRowToItem,
  mergeCollections,
  serializeItemToRow,
  SHEET_COLUMNS,
} from './googleSheetsSync';

function makeItem(over: Partial<CollectionItem> = {}): CollectionItem {
  return {
    id: 'item-1',
    status: 'owned',
    source: 'calendar',
    calendarId: 'upc:826663181449',
    seriesKey: 'myneighbortotoro',
    title: 'My Neighbor Totoro',
    normalizedTitle: 'myneighbortotoro',
    distributor: 'GKIDS',
    format: 'Blu-ray',
    edition: 'SteelBook',
    region: 'US',
    upc: '826663181449',
    catalog: '',
    releaseDate: '2020-02-04',
    storeUrl: 'https://store.gkids.com/products/totoro',
    purchaseDate: '2026-01-15',
    pricePaid: '24.99',
    currency: 'USD',
    purchaseStore: 'GKIDS Store',
    notes: 'Mint condition',
    isLiveAction: false,
    createdAt: '2026-01-15T10:00:00.000Z',
    updatedAt: '2026-01-15T10:00:00.000Z',
    deleted: false,
    ...over,
  };
}

describe('googleSheetsSync', () => {
  it('round-trips every CollectionItem field through a 24-column sheet row', () => {
    const item = makeItem({ isLiveAction: true, deleted: false });
    const row = serializeItemToRow(item);
    expect(row).toHaveLength(SHEET_COLUMNS.length);

    const parsed = deserializeRowToItem(row);
    expect(parsed).not.toBeNull();
    expect(parsed).toEqual(item);
  });

  it('performs Last-Write-Wins two-way merge and preserves tombstones', () => {
    const localOlder = makeItem({
      id: 'local-1',
      notes: 'Old note',
      updatedAt: '2026-02-01T10:00:00.000Z',
    });
    const localOnly = makeItem({
      id: 'local-2',
      calendarId: undefined,
      upc: '4988008088014',
      title: 'JP Import Disc',
      region: 'JP',
      updatedAt: '2026-02-03T10:00:00.000Z',
    });

    const remoteNewer = makeItem({
      id: 'local-1',
      notes: 'Updated from phone',
      pricePaid: '19.50',
      updatedAt: '2026-02-05T10:00:00.000Z',
    });
    const remoteDeleted = makeItem({
      id: 'remote-deleted',
      calendarId: 'upc:999999999999',
      upc: '999999999999',
      title: 'Removed Show',
      deleted: true,
      updatedAt: '2026-02-06T10:00:00.000Z',
    });

    const res = mergeCollections([localOlder, localOnly], [remoteNewer, remoteDeleted]);
    expect(res.pulled).toBe(2);
    expect(res.pushed).toBe(1);
    expect(res.mergedItems).toHaveLength(3);

    const item1 = res.mergedItems.find((x) => x.id === 'local-1');
    expect(item1?.notes).toBe('Updated from phone');
    expect(item1?.pricePaid).toBe('19.50');

    const del = res.mergedItems.find((x) => x.id === 'remote-deleted');
    expect(del?.deleted).toBe(true);
  });
});
