import { describe, expect, it } from 'vitest';
import {
  barcodesMatch,
  canonicalBarcodeKeys,
  classifyBarcode,
  cleanBarcode,
  validateCheckDigit,
} from './barcode';

describe('barcode utilities', () => {
  it('cleans separators and whitespace', () => {
    expect(cleanBarcode('8-26663-18158-6')).toBe('826663181586');
    expect(cleanBarcode(' 4988008088014 ')).toBe('4988008088014');
  });

  it('validates UPC-A and EAN-13/JAN check digits', () => {
    // Totoro GKIDS UPC-A (12 digits)
    expect(validateCheckDigit('826663181449')).toBe(true);
    expect(validateCheckDigit('826663181440')).toBe(false);

    // Japanese JAN 49... (13 digits)
    expect(validateCheckDigit('4988008088014')).toBe(true);
    expect(validateCheckDigit('4988008088019')).toBe(false);

    // Unsupported lengths return null
    expect(validateCheckDigit('12345')).toBeNull();
  });

  it('matches 12-digit UPC-A against 0-prefixed 13-digit EAN-13', () => {
    expect(canonicalBarcodeKeys('826663181449')).toEqual(['826663181449', '0826663181449']);
    expect(canonicalBarcodeKeys('0826663181449')).toEqual(['0826663181449', '826663181449']);
    expect(barcodesMatch('826663181449', '0826663181449')).toBe(true);
    expect(barcodesMatch('826663181449', '4988008088014')).toBe(false);
  });

  it('classifies Japanese JAN (45/49), UK EAN-13 (50), and US UPC-A', () => {
    const jp45 = classifyBarcode('4534530140013');
    expect(jp45.type).toBe('JAN (Japan)');
    expect(jp45.region).toBe('JP');
    expect(jp45.currency).toBe('JPY');

    const jp49 = classifyBarcode('4988008088014');
    expect(jp49.type).toBe('JAN (Japan)');
    expect(jp49.region).toBe('JP');
    expect(jp49.validChecksum).toBe(true);

    const uk = classifyBarcode('5037899094396');
    expect(uk.type).toBe('EAN-13 (UK)');
    expect(uk.region).toBe('UK');
    expect(uk.currency).toBe('GBP');

    const us = classifyBarcode('826663181449');
    expect(us.type).toBe('UPC-A');
    expect(us.region).toBe('US');
    expect(us.currency).toBe('USD');
  });
});
