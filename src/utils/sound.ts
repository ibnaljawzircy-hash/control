import { RequestType } from '../types/control';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  startOffset: number,
  freq: number,
  duration: number,
  volume: number,
  wave: OscillatorType = 'sine'
) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now + startOffset);

  gain.gain.setValueAtTime(0.001, now + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, now + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now + startOffset);
  osc.stop(now + startOffset + duration + 0.03);
}

export function playAlertTone(type: RequestType): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const isUrgent =
    type === RequestType.EMERGENCY_EXIT || type === RequestType.URGENT_ATTENDANCE;
  const wave: OscillatorType = isUrgent ? 'triangle' : 'sine';

  if (isUrgent) {
    scheduleTone(ctx, 0, 880, 0.16, 0.22, wave);
    scheduleTone(ctx, 0.2, 1046.5, 0.16, 0.22, wave);
    scheduleTone(ctx, 0.4, 880, 0.22, 0.24, wave);
  } else {
    scheduleTone(ctx, 0, 660, 0.14, 0.16, wave);
    scheduleTone(ctx, 0.18, 880, 0.2, 0.16, wave);
  }
}

/**
 * Warm two-note chime played when an exam period crosses its midpoint (منتصف الوقت).
 */
export function playMidpointTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  scheduleTone(ctx, 0, 659.25, 0.24, 0.2, 'sine'); // E5
  scheduleTone(ctx, 0.22, 830.61, 0.34, 0.22, 'sine'); // G#5
}

/**
 * Unlocks Web Audio API on mobile browsers (iOS Safari / Android Chrome)
 * during the first user gesture so subsequent real-time alerts can play reliably.
 */
export function unlockAudioContext(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const silentBuffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore autoplay unlock errors on restricted browsers
  }
}

/**
 * Triggers a short, non-intrusive haptic vibration on supported mobile devices.
 */
export function triggerShortVibration(pattern: number | number[] = [120, 60, 140]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported vibration calls
  }
}

/**
 * Gentle, distinctive two-note notification chime played on the teacher screen
 * when Control acknowledges/dispatches a request («تم التوجيه»).
 */
export function playDispatchNoticeTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const playNotes = () => {
    scheduleTone(ctx, 0, 587.33, 0.16, 0.2, 'sine'); // D5
    scheduleTone(ctx, 0.18, 880, 0.28, 0.22, 'sine'); // A5
  };

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(playNotes)
      .catch(() => {});
  } else {
    playNotes();
  }
}

/**
 * Soft completion chime played on the teacher screen when Control resolves/closes a request.
 */
export function playResolvedNoticeTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const playNotes = () => {
    scheduleTone(ctx, 0, 659.25, 0.14, 0.15, 'sine'); // E5
    scheduleTone(ctx, 0.15, 987.77, 0.24, 0.16, 'sine'); // B5
  };

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(playNotes)
      .catch(() => {});
  } else {
    playNotes();
  }
}

/**
 * Resonant three-note school bell played when an exam period finishes (انتهاء الوقت).
 */
export function playFinishTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  scheduleTone(ctx, 0, 1046.5, 0.24, 0.24, 'triangle'); // C6
  scheduleTone(ctx, 0.26, 783.99, 0.24, 0.22, 'triangle'); // G5
  scheduleTone(ctx, 0.52, 523.25, 0.55, 0.25, 'sine'); // C5
}
