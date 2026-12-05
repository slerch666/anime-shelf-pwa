import type { RegionCode, ReleaseFormat } from '../types/models';

export function normalizeTitle(input: string): string {
  return (input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, '');
}

const EDITION_STRIP_PATTERNS: RegExp[] = [
  /\[(?:[^\]]*(?:blu[- ]?ray|dvd|4k\s*u?hd|uhd|steel\s*book|limited|collector|deluxe|complete|season|series)[^\]]*)\]/gi,
  /\((?:[^)]*(?:blu[- ]?ray|dvd|4k\s*u?hd|uhd|steel\s*book|limited|collector|deluxe|complete|season|series|import)[^)]*)\)/gi,
  /\b(?:limited\s+edition|collector'?s\s+edition|deluxe\s+edition|ultimate\s+edition|standard\s+edition|steel\s*book|reissue|complete\s+(?:collection|series)|4k\s*(?:ultra\s*hd|uhd)?|blu[- ]?ray(?:\s*[/+&]\s*dvd)?|dvd|combo\s*pack)\b/gi,
];

/**
 * Produces a coarse base-title key stripping edition/format tokens so
 * different editions (Standard vs SteelBook vs 4K vs Japanese Import)
 * collapse together for "You own another edition" detection.
 */
export function normalizeBaseTitle(input: string): string {
  let text = (input || '').replace(/’/g, "'");
  for (const pat of EDITION_STRIP_PATTERNS) {
    text = text.replace(pat, ' ');
  }
  text = text.replace(/\s*[-–—:]+\s*$/g, '').trim();
  const base = normalizeTitle(text);
  return base || normalizeTitle(input);
}

export function normalizeRegion(raw: string | undefined | null, storeUrl?: string): RegionCode {
  const r = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!r) {
    if (storeUrl && /alltheanime\.com/i.test(storeUrl)) return 'UK';
    return 'US';
  }
  if (
    r === 'FREE' ||
    r === 'ALL' ||
    r === '0' ||
    r === 'ABC' ||
    r === 'A/B' ||
    r === 'A/B/C' ||
    r === 'A+B' ||
    r === 'A+B+C'
  ) {
    return 'Free';
  }
  if (r === 'US' || r === 'NA' || r === 'A' || r === '1' || r === 'A/1' || r === 'USA' || r === 'CANADA') {
    return 'US';
  }
  if (r === 'UK' || r === 'B' || r === '2' || r === 'B/2' || r === 'PAL' || r === 'GB' || r === 'AU') {
    return 'UK';
  }
  if (r === 'JP' || r === 'JPN' || r === 'JAPAN') {
    return 'JP';
  }
  if (r.includes('FREE') || r.includes('A/B')) return 'Free';
  if (r.includes('B') || r.includes('UK')) return 'UK';
  if (r.includes('A') || r.includes('US')) return 'US';
  if (r.includes('JP')) return 'JP';
  return 'Other';
}

export function normalizeFormat(raw: string | undefined | null): ReleaseFormat {
  const f = (raw || '').trim().toLowerCase();
  if (!f) return 'Blu-ray';
  if (f.includes('4k') || f.includes('uhd') || f.includes('ultra hd')) return '4K UHD';
  if (f.includes('multi')) return 'Multi';
  if (f.includes('blu')) return 'Blu-ray';
  if (f.includes('dvd')) return 'DVD';
  return 'Other';
}

export function cleanCatalogCode(raw: string | undefined | null): string {
  return (raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
}
