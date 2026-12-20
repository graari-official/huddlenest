import { type ButtonHTMLAttributes, type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { COLORS, type Member, colorOf } from './lib';
import { Emoji } from './Emoji';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
const tintStyle = (c: string) => ({ '--c': c }) as CSSProperties;

export function Avatar({ m, size = 36, ring }: { m?: Member | null; size?: number; ring?: boolean }) {
  return (
    <span
      className={cx('tint inline-grid shrink-0 place-items-center rounded-full', ring && 'ring-2 ring-surface')}
      style={{ ...tintStyle(colorOf(m)), width: size, height: size }}
      title={m?.name}
      aria-label={m?.name}
    >
      <Emoji e={m?.emoji ?? '👤'} size={Math.round(size * 0.62)} label={m?.name} />
    </span>
  );
}
export function AvatarStack({ members, size = 24 }: { members: (Member | undefined)[]; size?: number }) {
  const ms = members.filter(Boolean) as Member[];
  if (!ms.length) return null;
  return (
    <span className="flex -space-x-1.5">
      {ms.slice(0, 5).map((m) => <Avatar key={m.id} m={m} size={size} ring />)}
    </span>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'soft' | 'ghost' | 'danger'; small?: boolean; busy?: boolean };
export function Btn({ kind = 'soft', small, busy, className, children, disabled, ...p }: BtnProps) {
  return (
    <button
      {...p}
      disabled={disabled || busy}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-[10px] font-medium whitespace-nowrap transition duration-150 active:scale-[0.97]',
        small ? 'min-h-9 px-3 text-[13px]' : 'min-h-11 px-4',
        kind === 'primary' && 'bg-primary text-on-primary hover:opacity-90',
        kind === 'soft' && 'border border-line bg-surface text-ink hover:bg-sunk',
        kind === 'ghost' && 'text-muted hover:bg-sunk hover:text-ink',
        kind === 'danger' && 'bg-bad/10 text-bad hover:bg-bad/20',
        className,
      )}
    >
      {busy ? <span className="size-4 animate-spin rounded-full border border-current border-t-transparent" /> : children}
    </button>
  );
}
export function IconBtn({ label, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...p} aria-label={label} title={label}
      className={cx('inline-grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-sunk hover:text-ink active:scale-95', className)}>
      {children}
    </button>
  );
}

export function Sheet({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  // Rendered at the document root so no animated or transformed ancestor can clip it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm [animation:fade_.2s]" onClick={onClose} />
      <div className={cx('relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-bg shadow-float [animation:sheet-up_.24s_var(--ease)] sm:rounded-2xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="flex items-center gap-2 px-5 pt-4 pb-2">
          <h2 className="min-w-0 flex-1 truncate text-xl font-semibold">{title}</h2>
          <IconBtn label="Close" onClick={onClose}><X size={20} /></IconBtn>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="safe-b border-t border-line px-5 py-3"><div className="flex items-center gap-2">{footer}</div></div>}
      </div>
    </div>,
    document.body,
  );
}

export function Label({ text, children, hint }: { text: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-muted">{text}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-full bg-sunk p-1" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)} type="button"
          className={cx('min-h-9 rounded-lg px-3.5 text-[13px] font-medium transition', o.value === value ? 'bg-surface text-ink shadow-sm' : 'text-muted')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
      <span className="font-semibold">{label}</span>
      <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', on ? 'bg-accent' : 'bg-line')}>
        <span className={cx('absolute top-1 size-5 rounded-full bg-white shadow transition-all', on ? 'left-6' : 'left-1')} />
      </span>
    </button>
  );
}

export function MemberChips({ members, value, onChange, single }: { members: Member[]; value: number[]; onChange: (v: number[]) => void; single?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {members.map((m) => {
        const on = value.includes(m.id);
        return (
          <button key={m.id} type="button" aria-pressed={on} style={tintStyle(colorOf(m))}
            onClick={() => onChange(single ? (on ? [] : [m.id]) : on ? value.filter((v) => v !== m.id) : [...value, m.id])}
            className={cx('flex min-h-10 items-center gap-1.5 rounded-full border py-1 pr-3.5 pl-1.5 text-sm font-medium transition',
              on ? 'tint tint-ink border-[var(--c)]' : 'border-line text-muted')}>
            <Emoji e={m.emoji} size={18} />{m.name}
          </button>
        );
      })}
    </div>
  );
}
export function DayChips({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="flex gap-1.5">
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => {
        const on = value.includes(i);
        return (
          <button key={i} type="button" aria-pressed={on} aria-label={['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i]}
            onClick={() => onChange(on ? value.filter((v) => v !== i) : [...value, i].sort())}
            className={cx('size-10 rounded-full text-sm font-semibold transition', on ? 'bg-accent text-on-accent' : 'bg-sunk text-muted')}>
            {d}
          </button>
        );
      })}
    </div>
  );
}
export function EmojiPick({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((e) => (
        <button key={e} type="button" onClick={() => onChange(e)} aria-pressed={e === value}
          className={cx('grid size-10 place-items-center rounded-xl transition', e === value ? 'bg-accent-soft ring-2 ring-accent' : 'bg-sunk')}>
          <Emoji e={e} size={20} />
        </button>
      ))}
      <input className="field !min-h-10 !w-20 text-center" value={options.includes(value) ? '' : value} placeholder="other"
        aria-label="Another emoji" onChange={(e) => e.target.value.trim() && onChange(e.target.value.trim())} maxLength={8} />
    </div>
  );
}
export function ColorPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {Object.entries(COLORS).map(([k, hex]) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-label={k} aria-pressed={k === value}
          className={cx('grid size-10 place-items-center rounded-full text-white transition', k === value && 'ring-2 ring-ink ring-offset-2 ring-offset-bg')}
          style={{ background: hex }}>
          {k === value && <Check size={18} strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

export function Empty({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-10 text-center">
      <div className="mb-3"><Emoji e={emoji} size={48} /></div>
      <div className="text-lg font-semibold">{title}</div>
      {children && <div className="mx-auto mt-1 max-w-xs text-muted">{children}</div>}
    </div>
  );
}
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm font-semibold text-bad">{(error as Error).message}</p>;
}
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-7 mb-2 flex min-h-9 items-center justify-between gap-2 px-1">
      <h2 className="eyebrow">{children}</h2>
      {action}
    </div>
  );
}
export function Stars({ n, size = 'md' }: { n: number; size?: 'sm' | 'md' }) {
  return (
    <span className={cx('tnum inline-flex items-center gap-1 rounded-full bg-star-soft font-semibold', size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm')}>
      <Emoji e="⭐" size={size === 'sm' ? 14 : 16} />{n}
    </span>
  );
}

/** Small celebration, drawn on a throwaway canvas. */
export function confetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas');
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '100' });
  cv.width = innerWidth; cv.height = innerHeight;
  document.body.appendChild(cv);
  const g = cv.getContext('2d')!;
  const cols = [...Object.values(COLORS), '#F5B301'];
  const ps = Array.from({ length: 110 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.55,
    vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 17 - 5, s: Math.random() * 7 + 5,
    r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[Math.floor(Math.random() * cols.length)],
  }));
  const t0 = performance.now();
  (function frame(t: number) {
    const life = (t - t0) / 1600;
    g.clearRect(0, 0, cv.width, cv.height);
    g.globalAlpha = Math.max(0, 1 - life * life);
    for (const p of ps) {
      p.vy += 0.45; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
      g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66); g.restore();
    }
    if (life < 1) requestAnimationFrame(frame); else cv.remove();
  })(t0);
}

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); return true; } catch (e) { setError(e); return false; } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}
