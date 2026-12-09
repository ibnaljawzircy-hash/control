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
 * Resonant three-note school bell played when an exam period finishes (انتهاء الوقت).
 */
export function playFinishTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  scheduleTone(ctx, 0, 1046.5, 0.24, 0.24, 'triangle'); // C6
  scheduleTone(ctx, 0.26, 783.99, 0.24, 0.22, 'triangle'); // G5
  scheduleTone(ctx, 0.52, 523.25, 0.55, 0.25, 'sine'); // C5
}
