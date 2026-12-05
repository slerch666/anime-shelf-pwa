import type { RegionCode } from '../types/models';

export interface BarcodeClassification {
  digits: string;
  type: 'JAN (Japan)' | 'UPC-A' | 'EAN-13 (UK)' | 'EAN-13' | 'UPC-E' | 'EAN-8' | 'Unknown';
  validChecksum: boolean | null;
  region: RegionCode;
  currency: string;
}

export function cleanBarcode(raw: string | undefined | null): string {
  return (raw || '').replace(/\D+/g, '');
}

/**
 * Validates GS1 modulo-10 check digits for 12-digit UPC-A, 13-digit EAN-13/JAN,
 * and 8-digit EAN-8 codes. Returns null for unsupported lengths.
 */
export function validateCheckDigit(raw: string): boolean | null {
  const digits = cleanBarcode(raw);
  if (digits.length !== 8 && digits.length !== 12 && digits.length !== 13) {
    return null;
  }
  const len = digits.length;
  const check = Number(digits[len - 1]);
  let sum = 0;

  if (len === 13) {
    for (let i = 0; i < 12; i++) {
      sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
    }
  } else {
    // 12-digit UPC-A and 8-digit EAN-8 alternate 3, 1, 3, 1 from left
    for (let i = 0; i < len - 1; i++) {
      sum += Number(digits[i]) * (i % 2 === 0 ? 3 : 1);
    }
  }

  const expected = (10 - (sum % 10)) % 10;
  return expected === check;
}

/**
 * Generates equivalent lookup keys for a barcode so 12-digit UPC-A and
 * 0-prefixed 13-digit EAN-13 representations always match each other.
 */
export function canonicalBarcodeKeys(raw: string | undefined | null): string[] {
  const digits = cleanBarcode(raw);
  if (!digits) return [];

  const keys = new Set<string>([digits]);
  if (digits.length === 12) {
    keys.add(`0${digits}`);
  } else if (digits.length === 13 && digits.startsWith('0')) {
    keys.add(digits.slice(1));
  }
  return Array.from(keys);
}

export function barcodesMatch(a: string | undefined | null, b: string | undefined | null): boolean {
  const keysA = canonicalBarcodeKeys(a);
  if (keysA.length === 0) return false;
  const keysB = new Set(canonicalBarcodeKeys(b));
  return keysA.some((k) => keysB.has(k));
}

export function classifyBarcode(raw: string | undefined | null): BarcodeClassification {
  const digits = cleanBarcode(raw);
  const validChecksum = validateCheckDigit(digits);

  if (!digits) {
    return { digits: '', type: 'Unknown', validChecksum: null, region: 'Other', currency: 'USD' };
  }

  if (digits.length === 13) {
    if (digits.startsWith('45') || digits.startsWith('49')) {
      return {
        digits,
        type: 'JAN (Japan)',
        validChecksum,
        region: 'JP',
        currency: 'JPY',
      };
    }
    if (digits.startsWith('50')) {
      return {
        digits,
        type: 'EAN-13 (UK)',
        validChecksum,
        region: 'UK',
        currency: 'GBP',
      };
    }
    if (digits.startsWith('0')) {
      return {
        digits,
        type: 'UPC-A',
        validChecksum,
        region: 'US',
        currency: 'USD',
      };
    }
    return {
      digits,
      type: 'EAN-13',
      validChecksum,
      region: 'Other',
      currency: 'USD',
    };
  }

  if (digits.length === 12) {
    return {
      digits,
      type: 'UPC-A',
      validChecksum,
      region: 'US',
      currency: 'USD',
    };
  }

  if (digits.length === 8) {
    return {
      digits,
      type: digits.startsWith('0') || digits.startsWith('1') ? 'UPC-E' : 'EAN-8',
      validChecksum,
      region: digits.startsWith('45') || digits.startsWith('49') ? 'JP' : 'US',
      currency: digits.startsWith('45') || digits.startsWith('49') ? 'JPY' : 'USD',
    };
  }

  return {
    digits,
    type: 'Unknown',
    validChecksum: null,
    region: 'Other',
    currency: 'USD',
  };
}
