import type { StageSchedule } from '../types/control';

export interface GradeBucketInfo {
  key: string;
  label: string; // e.g. 'الصف الرابع' or 'الأول المتوسط'
  shortLabel: string; // e.g. 'الصف 4' or 'الصف 1'
  order: number;
}

function normalizeGradePrefix(raw: string): string {
  return raw
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies a class section name (e.g. 'رابع أول', 'خامس 1', 'سادس',
 * 'أول متوسط ب', 'اول 3', 'ثاني 1', 'ثالث 2') into its parent grade cohort.
 * Checks the leading grade token first so section numbers like 'ثاني 1' or
 * 'اول 2' are never misclassified by their section suffix.
 */
export function detectPaperGradeBucket(
  stage: Pick<StageSchedule, 'id' | 'name'>,
  className: string
): GradeBucketInfo {
  const norm = normalizeGradePrefix(className);
  const stripped = norm.replace(/^(?:الصف\s+|صف\s+)/, '').trim();
  const isElem = stage.id === 'stage-elementary' || /ابتدا/.test(normalizeGradePrefix(stage.name));
  const isMid = stage.id === 'stage-middle' || /متوسط/.test(normalizeGradePrefix(stage.name));

  // Leading token match (highest priority: avoids confusion with section suffix like 'ثاني 1')
  const lead = stripped.replace(/^ال/, '');

  if (isElem) {
    if (/^(?:رابع|4\b)/.test(lead)) {
      return { key: 'elem-4', label: 'الصف الرابع', shortLabel: 'الصف 4', order: 4 };
    }
    if (/^(?:خامس|5\b)/.test(lead)) {
      return { key: 'elem-5', label: 'الصف الخامس', shortLabel: 'الصف 5', order: 5 };
    }
    if (/^(?:سادس|6\b)/.test(lead)) {
      return { key: 'elem-6', label: 'الصف السادس', shortLabel: 'الصف 6', order: 6 };
    }
    if (/^(?:اول|1\b)/.test(lead)) {
      return { key: 'elem-1', label: 'الصف الأول', shortLabel: 'الصف 1', order: 1 };
    }
    if (/^(?:ثاني|2\b)/.test(lead)) {
      return { key: 'elem-2', label: 'الصف الثاني', shortLabel: 'الصف 2', order: 2 };
    }
    if (/^(?:ثالث|3\b)/.test(lead)) {
      return { key: 'elem-3', label: 'الصف الثالث', shortLabel: 'الصف 3', order: 3 };
    }
    // Fallback substring match for Elementary
    if (/رابع/.test(norm)) {
      return { key: 'elem-4', label: 'الصف الرابع', shortLabel: 'الصف 4', order: 4 };
    }
    if (/خامس/.test(norm)) {
      return { key: 'elem-5', label: 'الصف الخامس', shortLabel: 'الصف 5', order: 5 };
    }
    if (/سادس/.test(norm)) {
      return { key: 'elem-6', label: 'الصف السادس', shortLabel: 'الصف 6', order: 6 };
    }
  } else if (isMid) {
    if (/^(?:اول|1\b|1م|م1)/.test(lead)) {
      return { key: 'mid-1', label: 'الأول المتوسط', shortLabel: 'الصف 1', order: 1 };
    }
    if (/^(?:ثاني|2\b|2م|م2)/.test(lead)) {
      return { key: 'mid-2', label: 'الثاني المتوسط', shortLabel: 'الصف 2', order: 2 };
    }
    if (/^(?:ثالث|3\b|3م|م3)/.test(lead)) {
      return { key: 'mid-3', label: 'الثالث المتوسط', shortLabel: 'الصف 3', order: 3 };
    }
    // Fallback substring match for Middle
    if (/اول/.test(norm)) {
      return { key: 'mid-1', label: 'الأول المتوسط', shortLabel: 'الصف 1', order: 1 };
    }
    if (/ثاني/.test(norm)) {
      return { key: 'mid-2', label: 'الثاني المتوسط', shortLabel: 'الصف 2', order: 2 };
    }
    if (/ثالث/.test(norm)) {
      return { key: 'mid-3', label: 'الثالث المتوسط', shortLabel: 'الصف 3', order: 3 };
    }
  }

  return {
    key: `custom-${norm || className}`,
    label: className.trim() || 'فصل',
    shortLabel: className.trim() || 'فصل',
    order: 99,
  };
}
