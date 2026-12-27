import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw } from 'lucide-react';
import { buildControlUrl, fetchControlToken, rotateControlToken } from '../utils/accessLinks';
import { copyTextToClipboard } from '../utils/clipboard';

/** رابط دخول أجهزة الكنترول: نسخ وتجديد */
export function ControlAccessLinkCard() {
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchControlToken()
      .then((t) => {
        if (!cancelled) setToken(t);
      })
      .catch(() => {
        if (!cancelled) setMessage('تعذر تحميل رابط الكنترول');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopy = async () => {
    if (!token) return;
    const ok = await copyTextToClipboard(buildControlUrl(token));
    setMessage(ok ? null : 'تعذر نسخ الرابط');
    setCopied(ok);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleRotate = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      setToken(await rotateControlToken());
      setMessage('تم إصدار رابط جديد وإخراج أجهزة الكنترول الأخرى.');
    } catch {
      setMessage('تعذر تجديد الرابط');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 space-y-3">
      <div className="flex items-center gap-2.5">
        <KeyRound className="w-5 h-5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
        <div>
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            رابط دخول الكنترول
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يفتح شاشة الكنترول كاملة. أرسله لأعضاء الكنترول فقط، ولا ترسله للمعلمين.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!token}
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-50 rounded-lg cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copied ? 'تم النسخ' : 'نسخ الرابط'}
        </button>
        <button
          type="button"
          disabled={!token || busy}
          onClick={() => void handleRotate()}
          onBlur={() => setConfirming(false)}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 text-xs font-bold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          {confirming ? 'تأكيد: سيخرج كل جهاز كنترول آخر' : 'تجديد الرابط'}
        </button>
      </div>
      {message && <p className="text-xs text-slate-600 dark:text-slate-300">{message}</p>}
    </div>
  );
}
