import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Lock, MonitorSmartphone, RefreshCw } from 'lucide-react';
import {
  buildScreenUrl,
  fetchScreenTokens,
  getPublicOrigin,
  rotateScreenToken,
  SCREEN_LABELS,
  ScreenId,
  setControlPin,
} from '../utils/accessLinks';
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
        يفتح الإعدادات وكل التبويبات على أي جهاز غير مسجل. لا تعطه للمعلمين.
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

const BTN =
  'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50';

/** الرقم السري، ورابط بمفتاح خاص لكل شاشة يفتحها وحدها بدون رقم سري */
export function ScreenLinksCard() {
  const [keys, setKeys] = useState<Partial<Record<ScreenId, string>>>({});
  const [copied, setCopied] = useState<ScreenId | 'main' | null>(null);
  const [confirmId, setConfirmId] = useState<ScreenId | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchScreenTokens()
      .then(setKeys)
      .catch(() => setMessage('تعذر تحميل مفاتيح الروابط. حدّث الصفحة.'));
  }, []);

  const handleCopy = async (id: ScreenId | 'main') => {
    const url = id === 'main' ? getPublicOrigin() : buildScreenUrl(id, keys[id]);
    if (!(await copyTextToClipboard(url))) return;
    setCopied(id);
    window.setTimeout(() => setCopied(null), 2000);
  };

  const handleRotate = async (screen: ScreenId) => {
    if (confirmId !== screen) return setConfirmId(screen);
    setConfirmId(null);
    try {
      const key = await rotateScreenToken(screen);
      setKeys((prev) => ({ ...prev, [screen]: key }));
      setMessage(`تم تجديد رابط ${SCREEN_LABELS[screen]}. الرابط القديم توقف، انسخ الجديد.`);
    } catch {
      setMessage('تعذر تجديد الرابط.');
    }
  };

  const copyButton = (id: ScreenId | 'main', ready: boolean) => (
    <button
      type="button"
      disabled={!ready}
      onClick={() => void handleCopy(id)}
      className={`${BTN} text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3]`}
    >
      {copied === id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
      {copied === id ? 'تم النسخ' : 'نسخ'}
    </button>
  );
  const row =
    'flex flex-wrap items-center justify-between gap-2 py-2.5 border-t border-slate-200/80 dark:border-slate-800';

  return (
    <>
      <ControlPinForm />
      <div className={CARD}>
        <h3 className="flex items-center gap-2.5 font-display text-sm font-bold text-slate-950 dark:text-white">
          <MonitorSmartphone className="w-5 h-5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
          روابط الشاشات بدون رقم سري
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          كل رابط يفتح شاشة واحدة فقط لأي شخص يصله، وفيها أسماء الطلاب وأرقام الجوال. إذا وصل لغير
          المقصود اضغط تجديد فيتوقف القديم.
        </p>
        <div>
          {(Object.keys(SCREEN_LABELS) as ScreenId[]).map((screen) => (
            <div key={screen} className={row}>
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {SCREEN_LABELS[screen]}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!keys[screen]}
                  onClick={() => void handleRotate(screen)}
                  className={`${BTN} text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {confirmId === screen ? 'تأكيد التجديد' : 'تجديد'}
                </button>
                {copyButton(screen, Boolean(keys[screen]))}
              </div>
            </div>
          ))}
          <div className={row}>
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              الإعدادات وكل التبويبات (بالرقم السري)
            </span>
            {copyButton('main', true)}
          </div>
        </div>
        {message && (
          <p role="status" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {message}
          </p>
        )}
      </div>
    </>
  );
}
