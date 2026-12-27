/**
 * Converts raw Firebase / Firestore JSON error payloads into clean,
 * user-friendly Arabic error messages.
 */
export function formatActionError(err: unknown, fallback = 'تعذر تنفيذ العملية، يرجى المحاولة مرة أخرى'): string {
  if (!err) return fallback;

  const raw = err instanceof Error ? err.message : String(err);
  if (!raw || !raw.trim()) return fallback;

  let extracted = raw.trim();

  // Unwrap structured JSON thrown by handleFirestoreError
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

  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'تعذر حفظ العملية بسبب صلاحيات قاعدة البيانات. يرجى تحديث الصفحة والمحاولة مجدداً.';
  }
  if (lower.includes('not-found') || lower.includes('no document to update')) {
    return 'تم تحديث السجل من جهاز آخر، يرجى المحاولة مرة أخرى.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to get document because the client is offline') ||
    lower.includes('offline')
  ) {
    return 'تعذر الاتصال بالشبكة حالياً. تأكد من اتصال الإنترنت ثم أعد المحاولة.';
  }
  if (lower.includes('deadline-exceeded') || lower.includes('timeout')) {
    return 'انتهت مهلة الاتصال بقاعدة البيانات، يرجى المحاولة مجدداً.';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return 'الخدمة مشغولة حالياً، يرجى الانتظار لحظات ثم المحاولة مجدداً.';
  }
  if (lower.includes('invalid-argument')) {
    return 'بعض البيانات المدخلة غير صالحة، يرجى مراجعتها والمحاولة مرة أخرى.';
  }

  // If the message already contains Arabic characters, surface it directly
  if (/[\u0600-\u06FF]/.test(extracted)) {
    return extracted;
  }

  return fallback;
}
