const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_INDIC = '۰۱۲۳۴۵۶۷۸۹';

const DAY_FIRST_DATE =
  /(^|[^\d/\-\u200F])\u200F?(\d{1,2})\u200F?([/-])\u200F?(\d{1,2})\u200F?\3\u200F?(1[34]\d{2}|20\d{2})(?!\d)/g;

/**
 * Makes a day/month/year date read from right to left (day on the right, year on the left)
 * on screen and in exported forms, by adding invisible right-to-left marks. Safe to repeat.
 */
function orderDatesRightToLeft(text: string): string {
  return text.replace(DAY_FIRST_DATE, '$1\u200F$2\u200F$3$4\u200F$3$5');
}

/**
 * Converts any Arabic-Indic (٠-٩) or Eastern Arabic-Indic (۰-۹) digits
 * into standard English/Latin digits (0-9), and keeps dates readable from right to left.
 */
export function toLatinDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return orderDatesRightToLeft(
    String(value)
      .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String(EASTERN_INDIC.indexOf(d)))
  );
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
