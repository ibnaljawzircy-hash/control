import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(
  rawUrl &&
    rawAnonKey &&
    /^https?:\/\//i.test(rawUrl) &&
    !rawUrl.includes('YOUR_PROJECT_REF') &&
    !rawAnonKey.includes('YOUR_SUPABASE_ANON_KEY')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

export const SUPABASE_DASHBOARD_AUTH_URL = (() => {
  try {
    if (!rawUrl) return 'https://supabase.com/dashboard';
    const host = new URL(rawUrl).hostname;
    const projectRef = host.split('.')[0];
    if (projectRef && /^[a-z0-9]{10,}$/i.test(projectRef)) {
      return `https://supabase.com/dashboard/project/${projectRef}/auth/providers`;
    }
  } catch {
    // ignore invalid url
  }
  return 'https://supabase.com/dashboard';
})();

export function formatSupabaseError(error: unknown, contextPath?: string): Error {
  const errObj = error as { message?: string; code?: string; details?: string; hint?: string } | null;
  const msg =
    errObj?.message ||
    (error instanceof Error ? error.message : String(error ?? 'Unknown Supabase error'));
  const code = errObj?.code ? ` [${errObj.code}]` : '';
  const pathPart = contextPath ? ` (${contextPath})` : '';
  console.error(`Supabase Error${code}${pathPart}:`, error);
  return new Error(`${msg}${code}`);
}
