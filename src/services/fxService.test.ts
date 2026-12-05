import { describe, expect, it } from 'vitest';
import { formatJpyWithUsd } from './fxService';

describe('fxService', () => {
  it('formats JPY with approximate USD when rate is provided', () => {
    expect(formatJpyWithUsd(13200, 0.00625)).toBe('¥13,200 (~$82.50)');
  });

  it('formats JPY alone when no rate is available', () => {
    expect(formatJpyWithUsd(8800, null)).toBe('¥8,800');
    expect(formatJpyWithUsd(8800, 0)).toBe('¥8,800');
  });
});
