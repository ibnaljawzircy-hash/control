import { useState, type FormEvent } from 'react';
import { Check, Copy, Lock, MonitorSmartphone } from 'lucide-react';
import { buildScreenUrl, SCREEN_LABELS, ScreenId, setControlPin } from '../utils/accessLinks';
import { copyTextToClipboard } from '../utils/clipboard';
import { toLatinDigits } from '../utils/digits';

const CARD =
  'rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 space-y-3';
const INPUT =
  'w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100';

function ControlPinForm() {
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const digits = (value: string) => toLatinDigits(value).replace(/\D/g, '');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (pin.length < 5) return setMessage('الرقم السري من 5 إلى 10 أرقام.');
    if (pin !== repeat) return setMessage('الرقمان غير متطابقين.');
    setBusy(true);
    setMessage(null);
    try {
      await setControlPin(pin);
      setPin('');
      setRepeat('');
      setMessage('تم حفظ الرقم السري.');
    } catch {
      setMessage('تعذر حفظ الرقم السري. تأكد من تنفيذ ملف التفعيل في Supabase.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSave} className={CARD}>
      <h3 className="flex items-center gap-2.5 font-display text-sm font-bold text-slate-950 dark:text-white">
        <Lock className="w-5 h-5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
        الرقم السري لدخول الكنترول
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        يفتح كل التبويبات على أي جهاز غير مسجل. لا تعطه للمعلمين.
      </p>
      <div className="flex flex-col sm:flex-row sm:items-end gap-2">
        <label className="flex-1 text-xs font-bold text-slate-700 dark:text-slate-200">
          الرقم الجديد
          <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={10} value={pin} onChange={(e) => setPin(digits(e.target.value))} className={`${INPUT} mt-1`} />
        </label>
        <label className="flex-1 text-xs font-bold text-slate-700 dark:text-slate-200">
          تأكيد الرقم
          <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={10} value={repeat} onChange={(e) => setRepeat(digits(e.target.value))} className={`${INPUT} mt-1`} />
        </label>
        <button
          type="submit"
          disabled={busy || !pin}
          className="min-h-[40px] px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-50 rounded-lg cursor-pointer"
        >
          حفظ الرقم
        </button>
      </div>
      {message && <p role="status" className="text-xs font-semibold text-slate-700 dark:text-slate-200">{message}</p>}
    </form>
  );
}

/** الرقم السري، ورابط مستقل لكل شاشة يعرضها وحدها بدون تبويبات */
export function ScreenLinksCard() {
  const [copied, setCopied] = useState<ScreenId | null>(null);

  const handleCopy = async (screen: ScreenId) => {
    if (!(await copyTextToClipboard(buildScreenUrl(screen)))) return;
    setCopied(screen);
    window.setTimeout(() => setCopied(null), 2000);
  };

  return (
    <>
      <ControlPinForm />
      <div className={CARD}>
        <h3 className="flex items-center gap-2.5 font-display text-sm font-bold text-slate-950 dark:text-white">
          <MonitorSmartphone className="w-5 h-5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
          روابط الشاشات بدون تبويبات
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          كل رابط يعرض شاشة واحدة فقط. الجهاز غير المسجل يُطلب منه الرقم السري أول مرة.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(SCREEN_LABELS) as ScreenId[]).map((screen) => (
            <button
              key={screen}
              type="button"
              onClick={() => void handleCopy(screen)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 text-xs font-bold text-[#0A2A66] dark:text-slate-100 border border-[#0A2A66]/30 dark:border-[#3A60A8]/60 hover:bg-[#EEF2F9] dark:hover:bg-[#16346B]/60 rounded-lg cursor-pointer"
            >
              {copied === screen ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied === screen ? 'تم النسخ' : SCREEN_LABELS[screen]}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
