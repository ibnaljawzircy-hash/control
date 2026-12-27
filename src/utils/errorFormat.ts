/**
 * Converts raw Supabase / PostgreSQL / network error payloads into clean,
 * user-friendly Arabic error messages.
 */
export function formatActionError(
  err: unknown,
  fallback = 'تعذر تنفيذ العملية، يرجى المحاولة مرة أخرى'
): string {
  if (!err) return fallback;

  const raw = err instanceof Error ? err.message : String(err);
  if (!raw || !raw.trim()) return fallback;

  let extracted = raw.trim();

  if (extracted.startsWith('{') && extracted.endsWith('}')) {
    try {
      const parsed = JSON.parse(extracted) as { error?: unknown; message?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        extracted = parsed.error.trim();
      } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
        extracted = parsed.message.trim();
      }
    } catch {
      // keep extracted as-is
    }
  }

  const lower = extracted.toLowerCase();

  if (
    lower.includes('row-level security') ||
    lower.includes('42501') ||
    lower.includes('permission denied') ||
    lower.includes('permission-denied') ||
    lower.includes('jwt')
  ) {
    return 'تعذر حفظ العملية بسبب صلاحيات قاعدة البيانات (RLS). يرجى تحديث الصفحة والتأكد من تنفيذ ملف SQL.';
  }
  if (lower.includes('42p01') || lower.includes('does not exist') || lower.includes('relation')) {
    return 'جداول قاعدة البيانات غير مهيأة بعد. يرجى تنفيذ ملف supabase/schema.sql في لوحة Supabase.';
  }
  if (lower.includes('pgrst116') || lower.includes('not-found') || lower.includes('no rows')) {
    return 'تم تحديث السجل من جهاز آخر، يرجى المحاولة مرة أخرى.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('unavailable') ||
    lower.includes('offline')
  ) {
    return 'تعذر الاتصال بالشبكة حالياً. تأكد من اتصال الإنترنت ثم أعد المحاولة.';
  }
  if (lower.includes('timeout') || lower.includes('57014')) {
    return 'انتهت مهلة الاتصال بقاعدة البيانات، يرجى المحاولة مجدداً.';
  }
  if (lower.includes('23514') || lower.includes('check constraint') || lower.includes('invalid')) {
    return 'بعض البيانات المدخلة غير صالحة، يرجى مراجعتها والمحاولة مرة أخرى.';
  }

  // If the message already contains Arabic characters, surface it directly
  if (/[\u0600-\u06FF]/.test(extracted)) {
    return extracted;
  }

  return fallback;
}
