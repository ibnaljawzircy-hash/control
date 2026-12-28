import { useState, type FormEvent } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { claimControlWithPin } from '../utils/accessLinks';
import { toLatinDigits } from '../utils/digits';

/** دخول أجهزة الكنترول غير المسجلة بالرقم السري */
export function PinLoginForm({ onSignedIn }: { onSignedIn: () => void }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pin || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const problem = await claimControlWithPin(pin);
      setPin('');
      setMessage(problem);
      if (!problem) onSignedIn();
    } catch {
      setMessage('تعذر تسجيل الدخول. تحقق من الاتصال وحاول مرة أخرى.');
    }
    setBusy(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
      <label className="block text-start">
        <span className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
          دخول الكنترول بالرقم السري
        </span>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          maxLength={10}
          value={pin}
          onChange={(e) => setPin(toLatinDigits(e.target.value).replace(/\D/g, ''))}
          className="w-full h-11 px-3 text-center text-lg tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        />
      </label>
      {message && (
        <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">
          {message}
        </p>
      )}
      <button
        type="submit"
        disabled={!pin || busy}
        className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 text-sm font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-50 rounded-lg cursor-pointer"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
        دخول
      </button>
    </form>
  );
}
