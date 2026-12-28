import { formatSupabaseError, isSupabaseConfigured, supabase } from '../supabase';

/** الرابط العام المطبوع في الباركود، حتى لو طُبع من معاينة AI Studio */
const PUBLIC_APP_URL =
  (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.trim() ||
  'https://control-nine-neon.vercel.app';

export type AccessInfo =
  | { kind: 'control' }
  | { kind: 'teacher'; committeeId: string; secondsLeft: number }
  | { kind: 'screen'; screen: ScreenId }
  | { kind: 'none' | 'expired' | 'invalid' };

export function getPublicOrigin(): string {
  if (typeof window === 'undefined') return PUBLIC_APP_URL;
  const { hostname, origin } = window.location;
  const isPreview = /(^localhost$|^127\.|\.run\.app$|googleusercontent\.com$|google\.com$)/i.test(
    hostname
  );
  return isPreview ? PUBLIC_APP_URL.replace(/\/+$/, '') : origin;
}

export function buildTeacherUrl(committeeId: string, token?: string): string {
  const base = `${getPublicOrigin()}/?teacher=${encodeURIComponent(committeeId)}`;
  return token ? `${base}&k=${encodeURIComponent(token)}` : base;
}

export function buildControlUrl(token: string): string {
  return `${getPublicOrigin()}/?control=${encodeURIComponent(token)}`;
}

/** الشاشات التي لها رابط مستقل بدون تبويبات */
export const SCREEN_LABELS = {
  board: 'شاشة اللجان',
  papers: 'سجل سير أوراق الاختبارات',
  log: 'سجل الطلبات',
  proctor: 'شاشة المعلم',
  reports: 'التقارير',
} as const;
export type ScreenId = keyof typeof SCREEN_LABELS;

/** The key opens this one screen without a PIN; without a key the link asks for the PIN */
export function buildScreenUrl(screen: ScreenId, key?: string): string {
  const base = `${getPublicOrigin()}/?screen=${screen}`;
  return key ? `${base}&key=${encodeURIComponent(key)}` : base;
}

export async function fetchScreenTokens(): Promise<Partial<Record<ScreenId, string>>> {
  if (!isSupabaseConfigured || !supabase) return {};
  const { data, error } = await supabase.from('screen_tokens').select('screen, token');
  if (error) throw formatSupabaseError(error, 'screen_tokens');
  return Object.fromEntries((data ?? []).map((r) => [String(r.screen), String(r.token)]));
}

export async function rotateScreenToken(screen: ScreenId): Promise<string> {
  if (!supabase) throw new Error('غير متصل بقاعدة البيانات');
  const { data, error } = await supabase.rpc('rotate_screen_token', { p_screen: screen });
  if (error) throw formatSupabaseError(error, 'rotate_screen_token');
  return String(data);
}

export function getScreenFromUrl(): ScreenId | null {
  const screen = new URLSearchParams(window.location.search).get('screen');
  return screen && Object.hasOwn(SCREEN_LABELS, screen) ? (screen as ScreenId) : null;
}

/** يسجل الجهاز كجهاز كنترول. يعيد null عند النجاح أو نص المشكلة */
export async function claimControlWithPin(pin: string): Promise<string | null> {
  if (!supabase) return 'غير متصل بقاعدة البيانات';
  const { data, error } = await supabase.rpc('claim_control_pin', { p_pin: pin });
  if (error) throw formatSupabaseError(error, 'claim_control_pin');
  const kind = (data as { kind?: string } | null)?.kind;
  if (kind === 'control') return null;
  if (kind === 'locked') return 'محاولات خاطئة كثيرة. حاول بعد ساعة أو استخدم رابط دخول الكنترول.';
  if (kind === 'not_set') return 'لم يُحدَّد رقم سري بعد. حدده من الإعدادات على جهاز كنترول مسجل.';
  return 'الرقم السري غير صحيح.';
}

export async function setControlPin(pin: string): Promise<void> {
  if (!supabase) throw new Error('غير متصل بقاعدة البيانات');
  const { error } = await supabase.rpc('set_control_pin', { p_pin: pin });
  if (error) throw formatSupabaseError(error, 'set_control_pin');
}

/** يقرأ الرمز من الرابط ثم يحذفه من شريط العنوان، فلا يجدد تحديث الصفحة الصلاحية */
export function takeUrlTokens(): { committeeToken: string | null; controlToken: string | null } {
  const params = new URLSearchParams(window.location.search);
  const committeeToken = params.get('k');
  const controlToken = params.get('control');
  if (committeeToken || controlToken) {
    params.delete('k');
    params.delete('control');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }
  return { committeeToken, controlToken };
}

let pendingTokens: ReturnType<typeof takeUrlTokens> | null = null;

export async function resolveAccess(): Promise<AccessInfo> {
  if (!supabase) return { kind: 'control' };
  // The screen key stays in the address, so a saved or reloaded link keeps working
  const screenKey = new URLSearchParams(window.location.search).get('key');
  if (screenKey) {
    const { data, error } = await supabase.rpc('claim_screen', { p_token: screenKey });
    if (error) throw formatSupabaseError(error, 'claim_screen');
    const screenInfo = data as AccessInfo;
    // Each key opens its own screen only
    if (screenInfo.kind === 'screen' && screenInfo.screen !== getScreenFromUrl()) {
      return { kind: 'invalid' };
    }
    return screenInfo;
  }
  pendingTokens = pendingTokens ?? takeUrlTokens();
  const { committeeToken, controlToken } = pendingTokens;
  const res = controlToken
    ? await supabase.rpc('claim_control', { p_token: controlToken })
    : committeeToken
      ? await supabase.rpc('claim_committee', { p_token: committeeToken })
      : await supabase.rpc('my_access');
  if (res.error) throw formatSupabaseError(res.error, 'access');
  pendingTokens = { committeeToken: null, controlToken: null };
  const info = res.data as AccessInfo;
  // A scanned barcode opens its committee on that page only: the main link never reopens it
  if (
    info.kind === 'teacher' &&
    !committeeToken &&
    !new URLSearchParams(window.location.search).has('teacher')
  ) {
    return { kind: 'none' };
  }
  return info;
}

export async function fetchCommitteeTokens(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured || !supabase) return {};
  const { data, error } = await supabase.from('committee_tokens').select('committee_id, token');
  if (error) throw formatSupabaseError(error, 'committee_tokens');
  return Object.fromEntries((data ?? []).map((r) => [String(r.committee_id), String(r.token)]));
}

export async function rotateCommitteeToken(committeeId: string): Promise<string> {
  if (!supabase) throw new Error('غير متصل بقاعدة البيانات');
  const { data, error } = await supabase.rpc('rotate_committee_token', {
    p_committee_id: committeeId,
  });
  if (error) throw formatSupabaseError(error, 'rotate_committee_token');
  return String(data);
}

export async function fetchControlToken(): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data, error } = await supabase.from('control_tokens').select('token').maybeSingle();
  if (error) throw formatSupabaseError(error, 'control_tokens');
  return data ? String(data.token) : null;
}

export async function rotateControlToken(): Promise<string> {
  if (!supabase) throw new Error('غير متصل بقاعدة البيانات');
  const { data, error } = await supabase.rpc('rotate_control_token');
  if (error) throw formatSupabaseError(error, 'rotate_control_token');
  return String(data);
}

/** رابط شاشة المعلم مع رمز الدخول الحالي للجنة */
export async function getTeacherAccessUrl(committeeId: string): Promise<string> {
  const tokens = await fetchCommitteeTokens();
  return buildTeacherUrl(committeeId, tokens[committeeId]);
}
