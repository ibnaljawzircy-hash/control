const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_INDIC = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Converts any Arabic-Indic (٠-٩) or Eastern Arabic-Indic (۰-۹) digits
 * into standard English/Latin digits (0-9).
 */
export function toLatinDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(EASTERN_INDIC.indexOf(d)));
}

/**
 * Extracts and parses a non-negative integer from any string containing
 * Latin or Arabic-Indic digits.
 */
export function parseLatinInt(value: string, fallback = 0): number {
  const digitsOnly = toLatinDigits(value).replace(/[^0-9]/g, '');
  if (!digitsOnly) return fallback;
  const parsed = Number.parseInt(digitsOnly, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
