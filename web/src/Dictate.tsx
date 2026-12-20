import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Mic, Square } from 'lucide-react';
import { ApiError } from './lib';
import { IconBtn, cx } from './ui';

// Voice typing with the family's own local AI: the browser records a short clip, turns it into a
// 16 kHz mono WAV, and the server asks the model on this PC to write it down. Nothing goes to Apple or Google.
// Browsers only allow the microphone on the HTTPS address (secure context), so on http://LAN-IP the button hides.

const MAX_SECONDS = 29; // the model hears at most 30 s per clip

export const canDictate = () =>
  typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia &&
  typeof MediaRecorder !== 'undefined' && typeof OfflineAudioContext !== 'undefined';

/** Joins dictated text onto what is already typed, with a space when needed. */
function join(base: string, add: string) {
  const a = add.trim();
  if (!a) return base;
  return base && !/\s$/.test(base) ? `${base} ${a}` : base + a;
}

/** Any recording the browser made (webm/opus, mp4/aac) → 16 kHz mono 16-bit WAV. */
async function toWav(blob: Blob): Promise<Blob> {
  // Decoding through a 16 kHz context resamples for us.
  const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer());
  const n = audio.length, chans = audio.numberOfChannels;
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, n * 2, true);
  const data = Array.from({ length: chans }, (_, c) => audio.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const d of data) v += d[i];
    v = Math.max(-1, Math.min(1, v / chans));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([out], { type: 'audio/wav' });
}

async function transcribe(wav: Blob): Promise<string> {
  let res: Response;
  try {
    res = await fetch('/api/voice/transcribe', {
      method: 'POST', credentials: 'same-origin', headers: { 'X-Family-Hub': '1', 'Content-Type': 'audio/wav' }, body: wav,
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the Family Hub. Check that this device is connected.');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, j.error ?? 'Voice typing did not work. Try again.');
  return typeof j.text === 'string' ? j.text : '';
}

type State = 'idle' | 'recording' | 'working';

/**
 * Mic button for a text box. Tap to start, tap again to stop (it also stops by itself at 29 s);
 * the words are then added to whatever is already typed, for the person to check before sending.
 */
export function MicButton({ value, onText, onError, disabled, className, maxLength = 1000 }: {
  value: string; onText: (t: string) => void; onError?: (msg: string) => void;
  disabled?: boolean; className?: string; maxLength?: number;
}) {
  const [state, setState] = useState<State>('idle');
  const [left, setLeft] = useState(MAX_SECONDS);
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; timer: number; cancelled: boolean } | null>(null);
  const live = useRef({ value, onText, onError });
  live.current = { value, onText, onError };
  const mounted = useRef(true);

  const stop = (cancel = false) => {
    const r = rec.current;
    if (!r) return;
    r.cancelled ||= cancel;
    window.clearInterval(r.timer);
    if (r.mr.state !== 'inactive') r.mr.stop();
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stop(true); }; }, []);
  useEffect(() => { if (disabled) stop(true); }, [disabled]);

  if (!canDictate()) return null;

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const name = (e as DOMException)?.name;
      live.current.onError?.(name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Microphone is blocked. Allow it for this site in your browser settings.'
        : 'Could not find a microphone on this device.');
      return;
    }
    if (!mounted.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    const mr = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const began = Date.now();
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      const r = rec.current;
      rec.current = null;
      stream.getTracks().forEach((t) => t.stop());
      if (!mounted.current) return;
      if (r?.cancelled || Date.now() - began < 600 || !chunks.length) { setState('idle'); return; }
      setState('working');
      try {
        const text = await transcribe(await toWav(new Blob(chunks, { type: mr.mimeType })));
        if (!mounted.current) return;
        if (text) live.current.onText(join(live.current.value, text).slice(0, maxLength));
        else live.current.onError?.('Didn’t catch that. Try again a little closer to the microphone.');
      } catch (e) {
        live.current.onError?.(e instanceof ApiError ? e.message : 'Voice typing did not work. Try again.');
      } finally {
        if (mounted.current) setState('idle');
      }
    };
    const timer = window.setInterval(() => {
      const l = MAX_SECONDS - Math.floor((Date.now() - began) / 1000);
      setLeft(l);
      if (l <= 0) stop();
    }, 250);
    rec.current = { mr, stream, timer, cancelled: false };
    setLeft(MAX_SECONDS);
    setState('recording');
    mr.start();
  };

  const label = state === 'recording' ? 'Stop and write it down' : state === 'working' ? 'Writing it down' : 'Voice typing';
  return (
    <span className="flex shrink-0 items-center">
      {state === 'recording' && left <= 10 && <span className="tnum px-1 text-xs font-semibold text-muted" aria-live="polite">{left}s</span>}
      <IconBtn type="button" label={label} aria-pressed={state === 'recording'} disabled={disabled || state === 'working'}
        className={cx(state === 'recording' && '!bg-accent-soft !text-accent', 'disabled:opacity-60', className)}
        onClick={() => (state === 'recording' ? stop() : state === 'idle' && start())}>
        {state === 'recording' ? <Square size={15} fill="currentColor" className="animate-pulse" />
          : state === 'working' ? <LoaderCircle size={18} className="animate-spin" />
          : <Mic size={18} />}
      </IconBtn>
    </span>
  );
}
