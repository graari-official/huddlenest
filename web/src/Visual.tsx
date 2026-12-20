import type { JSX, ReactNode } from 'react';
import { ArrowDown, ArrowRight, RotateCcw } from 'lucide-react';
import { Emoji } from './Emoji';
import { cx } from './ui';

// ---------------- Contract ----------------
export type Visual =
  | { kind: 'fraction'; title: string; caption: string; parts: number; shaded: number; emoji: string }
  | { kind: 'groups'; title: string; caption: string; groups: number; each: number; emoji: string }
  | { kind: 'numberline'; title: string; caption: string; from: number; to: number; step: number; marks: { value: number; label: string }[]; jumps: { from: number; to: number; label: string }[] }
  | { kind: 'compare'; title: string; caption: string; unit: string; items: { label: string; value: number; emoji: string }[] }
  | { kind: 'steps'; title: string; caption: string; cycle: boolean; items: { label: string; emoji: string }[] }
  | { kind: 'parts'; title: string; caption: string; emoji: string; items: { label: string; note: string; emoji: string }[] }
  | { kind: 'timeline'; title: string; caption: string; items: { when: string; label: string; emoji: string }[] };

// ---------------- Defensive helpers ----------------
const str = (v: unknown, max = 120): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const int = (v: unknown, lo: number, hi: number, d = lo): number => Math.min(hi, Math.max(lo, Math.round(num(v, d))));
const list = <T,>(v: unknown, max: number): T[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object').slice(0, max) as T[]) : []);
const fmt = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

function Shell({ title, caption, label, children }: { title: string; caption: string; label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="rise card w-full max-w-full overflow-hidden !shadow-none p-4">
      {title && <h3 className="text-base font-semibold break-words" aria-hidden="true">{title}</h3>}
      <div className={cx('min-w-0', title && 'mt-3')} aria-hidden="true">{children}</div>
      {caption && <p className="mt-3 text-sm text-muted break-words" aria-hidden="true">{caption}</p>}
    </div>
  );
}

// ---------------- Fraction ----------------
const ROUND_FOODS = new Set(['🍕', '🥧', '🍪', '🎂', '🍩', '🍰', '🥮', '🍘', '🧇', '🥞', '🍊', '🍉']);

function FractionView({ v }: { v: Extract<Visual, { kind: 'fraction' }> }) {
  const parts = int(v.parts, 2, 12, 2);
  const shaded = int(v.shaded, 0, parts, 0);
  const emoji = str(v.emoji, 16).trim();
  const round = emoji !== '' && ROUND_FOODS.has(emoji.replace(/️/g, ''));
  const R = 56, C = 60;
  const slices = Array.from({ length: parts }, (_, i) => {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / parts;
    const a1 = -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / parts;
    const p = (a: number) => `${(C + R * Math.cos(a)).toFixed(2)} ${(C + R * Math.sin(a)).toFixed(2)}`;
    return `M${C} ${C} L${p(a0)} A${R} ${R} 0 0 1 ${p(a1)} Z`;
  });
  const label = `${shaded} out of ${parts} parts shaded`;
  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)} label={`${str(v.title)}. ${label}. ${str(v.caption, 300)}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
        {round ? (
          <div className="relative size-40 shrink-0">
            <svg viewBox="0 0 120 120" className="size-full" focusable="false">
              {slices.map((d, i) => (
                <path key={i} d={d} fill={i < shaded ? 'var(--accent)' : 'var(--sunk)'} fillOpacity={i < shaded ? 0.75 : 1} stroke="var(--surface)" strokeWidth={2} strokeLinejoin="round" />
              ))}
              <circle cx={C} cy={C} r={R} fill="none" stroke="var(--line-strong)" strokeWidth={1} />
              <circle cx={C} cy={C} r={15} fill="var(--surface)" />
            </svg>
            <span className="absolute inset-0 grid place-items-center"><Emoji e={emoji} size={22} /></span>
          </div>
        ) : (
          <div className="w-full max-w-sm">
            <div className="flex h-12 overflow-hidden rounded-xl border border-line-strong">
              {Array.from({ length: parts }, (_, i) => (
                <div key={i} className={cx('h-full flex-1', i > 0 && 'border-l-2 border-surface', i >= shaded && 'bg-sunk')}
                  style={i < shaded ? { background: 'var(--accent)', opacity: 0.75 } : undefined} />
              ))}
            </div>
            {emoji && <div className="mt-2 flex justify-center"><Emoji e={emoji} size={28} /></div>}
          </div>
        )}
        <div className="tnum flex flex-col items-center text-3xl leading-none font-bold">
          <span className="px-3 pb-1.5">{shaded}</span>
          <span className="h-[3px] w-full rounded-full bg-current" />
          <span className="px-3 pt-1.5">{parts}</span>
        </div>
      </div>
    </Shell>
  );
}

// ---------------- Groups ----------------
function GroupsView({ v }: { v: Extract<Visual, { kind: 'groups' }> }) {
  const groups = int(v.groups, 1, 10, 1);
  let each = int(v.each, 1, 12, 1);
  each = Math.max(1, Math.min(each, Math.floor(60 / groups)));
  const emoji = str(v.emoji, 16).trim() || '⭐';
  const total = groups * each;
  const sentence = `${groups} ${groups === 1 ? 'group' : 'groups'} of ${each} = ${total}`;
  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)} label={`${str(v.title)}. ${groups} ${groups === 1 ? 'group' : 'groups'} of ${each}, ${total} in total. ${str(v.caption, 300)}`}>
      <div className="flex flex-wrap justify-center gap-2.5">
        {Array.from({ length: groups }, (_, g) => (
          <div key={g} className="flex max-w-full flex-wrap justify-center gap-1 rounded-2xl bg-sunk p-2.5" style={{ width: each > 6 ? '100%' : undefined, maxWidth: each > 6 ? 260 : undefined }}>
            {Array.from({ length: each }, (_, i) => <Emoji key={i} e={emoji} size={26} />)}
          </div>
        ))}
      </div>
      <p className="tnum mt-3 text-center text-lg font-semibold">{sentence}</p>
    </Shell>
  );
}

// ---------------- Number line ----------------
function NumberLineView({ v }: { v: Extract<Visual, { kind: 'numberline' }> }) {
  const from = num(v.from, 0);
  let to = num(v.to, from + 10);
  if (to <= from) to = from + 1;
  let step = num(v.step, 1);
  if (step <= 0) step = (to - from) / 10;
  if ((to - from) / step > 20) step = (to - from) / 20;
  const marks = list<{ value: number; label: string }>(v.marks, 10).map((m) => ({ value: num(m.value, from), label: str(m.label, 24) }));
  const jumps = list<{ from: number; to: number; label: string }>(v.jumps, 8).map((j) => ({ from: num(j.from, from), to: num(j.to, from), label: str(j.label, 16) }));

  const W = 320, padX = 18, lineW = W - 2 * padX;
  const clampV = (n: number) => Math.min(to, Math.max(from, n));
  const x = (n: number) => padX + ((clampV(n) - from) / (to - from)) * lineW;
  const maxArc = jumps.reduce((m, j) => Math.max(m, 18 + Math.min(60, Math.abs(x(j.to) - x(j.from)) * 0.45)), 0);
  const topPad = jumps.length ? maxArc + 22 : marks.length ? 40 : 14;
  const lineY = topPad;
  const markBelow = jumps.length > 0;
  const H = lineY + 30 + (markBelow && marks.length ? 26 : 0);

  const n = Math.round((to - from) / step);
  const ticks = Array.from({ length: n + 1 }, (_, i) => from + i * step).filter((t) => t <= to + step * 1e-6);
  const everyLabel = Math.max(1, Math.ceil(26 / (lineW / Math.max(1, ticks.length - 1))));
  const label = `${str(v.title)}. Number line from ${fmt(from)} to ${fmt(to)}.` +
    (jumps.length ? ' ' + jumps.map((j) => `Jump from ${fmt(j.from)} to ${fmt(j.to)}${j.label ? ` (${j.label})` : ''}.`).join(' ') : '') +
    (marks.length ? ' Marked: ' + marks.map((m) => `${m.label || fmt(m.value)} at ${fmt(m.value)}`).join(', ') + '.' : '') + ` ${str(v.caption, 300)}`;

  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)} label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full text-ink" focusable="false">
        <line x1={padX} x2={W - padX} y1={lineY} y2={lineY} stroke="var(--muted)" strokeWidth={2} strokeLinecap="round" />
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={x(t)} x2={x(t)} y1={lineY - 5} y2={lineY + 5} stroke="var(--muted)" strokeWidth={1.5} />
            {i % everyLabel === 0 && (
              <text x={x(t)} y={lineY + 19} textAnchor="middle" fontSize={11} fill="var(--muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(t)}</text>
            )}
          </g>
        ))}
        {jumps.map((j, i) => {
          const x1 = x(j.from), x2 = x(j.to), mid = (x1 + x2) / 2;
          const h = 18 + Math.min(60, Math.abs(x2 - x1) * 0.45);
          const y0 = lineY - 4;
          const dir = x2 >= x1 ? 1 : -1;
          return (
            <g key={i}>
              <path d={`M${x1} ${y0} Q${mid} ${y0 - h * 2} ${x2} ${y0}`} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
              <path d={`M${x2 - 5 * dir} ${y0 - 6} L${x2} ${y0 + 1} L${x2 + 1 * dir} ${y0 - 8}`} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
              {j.label && <text x={mid} y={y0 - h - 5} textAnchor="middle" fontSize={13} fontWeight={700} fill="var(--accent)" style={{ fontVariantNumeric: 'tabular-nums' }}>{j.label}</text>}
            </g>
          );
        })}
        {marks.map((m, i) => (
          <g key={i}>
            <circle cx={x(m.value)} cy={lineY} r={6} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
            {m.label && (
              <text x={Math.min(W - 6, Math.max(6, x(m.value)))} y={markBelow ? lineY + 40 : lineY - 14} textAnchor="middle" fontSize={12} fontWeight={600} fill="currentColor">{m.label}</text>
            )}
          </g>
        ))}
      </svg>
    </Shell>
  );
}

// ---------------- Compare ----------------
function CompareView({ v }: { v: Extract<Visual, { kind: 'compare' }> }) {
  const unit = str(v.unit, 30);
  const items = list<{ label: string; value: number; emoji: string }>(v.items, 8).map((it) => ({ label: str(it.label, 40), value: Math.max(0, num(it.value, 0)), emoji: str(it.emoji, 16).trim() }));
  if (items.length < 1) return null;
  const max = Math.max(...items.map((i) => i.value), 0);
  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)}
      label={`${str(v.title)}. ${items.map((i) => `${i.label} ${fmt(i.value)}${unit ? ' ' + unit : ''}`).join(', ')}. ${str(v.caption, 300)}`}>
      {/* The unit is shown once, so every bar gets the full width (a repeated long unit squeezed the bars to dots). */}
      {unit && <p className="-mt-1 mb-3 text-xs font-medium text-muted">Measured in {unit}</p>}
      <div className="space-y-3">
        {items.map((it, i) => {
          const pct = max > 0 ? (it.value / max) * 100 : 0;
          return (
            <div key={i}>
              <div className="mb-1 flex items-center gap-1.5">
                {it.emoji && <Emoji e={it.emoji} size={22} />}
                <span className="min-w-0 flex-1 text-sm font-semibold break-words">{it.label}</span>
                <span className="tnum shrink-0 text-sm font-semibold">{fmt(it.value)}</span>
              </div>
              <div className="h-4 w-full overflow-hidden rounded-full bg-sunk">
                <div className={cx('h-full rounded-full', i % 2 ? 'bg-accent/70' : 'bg-accent')}
                  style={{ width: `${pct}%`, minWidth: it.value > 0 ? 3 : 0 }} />
              </div>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}

// ---------------- Steps ----------------
function StepsView({ v }: { v: Extract<Visual, { kind: 'steps' }> }) {
  const cycle = v.cycle === true;
  const items = list<{ label: string; emoji: string }>(v.items, 8).map((it) => ({ label: str(it.label, 60), emoji: str(it.emoji, 16).trim() }));
  if (items.length < 1) return null;
  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)}
      label={`${str(v.title)}. Steps: ${items.map((it, i) => `${i + 1}, ${it.label}`).join('; ')}${cycle ? ', and round again' : ''}. ${str(v.caption, 300)}`}>
      <div className="flex flex-col items-center gap-1.5 sm:flex-row sm:flex-wrap sm:justify-center sm:gap-2">
        {items.map((it, i) => (
          <div key={i} className="contents">
            {i > 0 && (
              <>
                <ArrowDown size={20} className="shrink-0 text-muted sm:hidden" />
                <ArrowRight size={20} className="hidden shrink-0 text-muted sm:block" />
              </>
            )}
            <div className="relative flex w-full flex-col items-center gap-1.5 rounded-2xl bg-sunk px-3 pt-4 pb-3 text-center sm:w-[7.5rem]">
              <span className="tnum absolute top-1.5 left-2 grid size-5 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{i + 1}</span>
              {it.emoji ? <Emoji e={it.emoji} size={36} /> : null}
              <span className="text-sm font-semibold break-words">{it.label}</span>
            </div>
          </div>
        ))}
      </div>
      {cycle && (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-sm font-medium text-accent">
          <RotateCcw size={16} /> back to step 1
        </p>
      )}
    </Shell>
  );
}

// ---------------- Parts ----------------
function PartsView({ v }: { v: Extract<Visual, { kind: 'parts' }> }) {
  const emoji = str(v.emoji, 16).trim();
  const items = list<{ label: string; note: string; emoji: string }>(v.items, 8).map((it) => ({ label: str(it.label, 40), note: str(it.note, 120), emoji: str(it.emoji, 16).trim() }));
  if (items.length < 1) return null;
  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)}
      label={`${str(v.title)}. Parts: ${items.map((it) => `${it.label}${it.note ? ', ' + it.note : ''}`).join('; ')}. ${str(v.caption, 300)}`}>
      {emoji && <div className="mb-3 flex justify-center"><Emoji e={emoji} size={60} /></div>}
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        {items.map((it, i) => (
          <div key={i} className="flex min-w-0 items-start gap-2.5 rounded-xl bg-sunk p-2.5">
            {it.emoji && <Emoji e={it.emoji} size={28} className="mt-0.5" />}
            <div className="min-w-0">
              <div className="font-semibold break-words">{it.label}</div>
              {it.note && <div className="text-sm text-muted break-words">{it.note}</div>}
            </div>
          </div>
        ))}
      </div>
    </Shell>
  );
}

// ---------------- Timeline ----------------
function TimelineView({ v }: { v: Extract<Visual, { kind: 'timeline' }> }) {
  const items = list<{ when: string; label: string; emoji: string }>(v.items, 8).map((it) => ({ when: str(it.when, 30), label: str(it.label, 80), emoji: str(it.emoji, 16).trim() }));
  if (items.length < 1) return null;
  return (
    <Shell title={str(v.title)} caption={str(v.caption, 300)}
      label={`${str(v.title)}. Timeline: ${items.map((it) => `${it.when}, ${it.label}`).join('; ')}. ${str(v.caption, 300)}`}>
      <ol className="relative ml-2 border-l-2 border-line-strong pl-6">
        {items.map((it, i) => (
          <li key={i} className={cx('relative', i < items.length - 1 && 'pb-4')}>
            <span className="absolute top-1.5 -left-[33px] size-3 rounded-full border-2 border-surface bg-accent" />
            <div className="tnum text-xs font-medium text-muted">{it.when}</div>
            <div className="mt-0.5 flex items-center gap-2">
              {it.emoji && <Emoji e={it.emoji} size={28} />}
              <span className="min-w-0 font-semibold break-words">{it.label}</span>
            </div>
          </li>
        ))}
      </ol>
    </Shell>
  );
}

// ---------------- Entry ----------------
export function VisualCard({ visual }: { visual: Visual }): JSX.Element | null {
  if (!visual || typeof visual !== 'object') return null;
  switch (visual.kind) {
    case 'fraction': return <FractionView v={visual} />;
    case 'groups': return <GroupsView v={visual} />;
    case 'numberline': return <NumberLineView v={visual} />;
    case 'compare': return <CompareView v={visual} />;
    case 'steps': return <StepsView v={visual} />;
    case 'parts': return <PartsView v={visual} />;
    case 'timeline': return <TimelineView v={visual} />;
    default: return null;
  }
}

// ---------------- Samples (one per kind) ----------------
export const VISUAL_SAMPLES: Visual[] = [
  { kind: 'fraction', title: 'Three eighths of a pizza', caption: 'The pizza is cut into 8 equal slices and 3 of them are shaded.', parts: 8, shaded: 3, emoji: '🍕' },
  { kind: 'groups', title: 'Equal groups', caption: 'Three baskets with 4 apples in each. Count them all to multiply.', groups: 3, each: 4, emoji: '🍎' },
  {
    kind: 'numberline', title: 'Adding on a number line', caption: 'Start at 2, jump 3 to reach 5, then jump 3 more to reach 8.',
    from: 0, to: 10, step: 1,
    marks: [{ value: 2, label: 'start' }, { value: 8, label: 'finish' }],
    jumps: [{ from: 2, to: 5, label: '+3' }, { from: 5, to: 8, label: '+3' }],
  },
  {
    kind: 'compare', title: 'How wide are they?', caption: 'The Sun is about 109 Earths wide. The Moon is a little over a quarter of Earth’s width.',
    unit: '× Earth’s width',
    items: [{ label: 'Sun', value: 109, emoji: '☀️' }, { label: 'Earth', value: 1, emoji: '🌍' }, { label: 'Moon', value: 0.27, emoji: '🌙' }],
  },
  {
    kind: 'steps', title: 'The water cycle', caption: 'Water keeps moving around and around.', cycle: true,
    items: [
      { label: 'The sun warms the water', emoji: '☀️' },
      { label: 'Water rises as vapour', emoji: '💨' },
      { label: 'Clouds form', emoji: '☁️' },
      { label: 'Rain falls', emoji: '🌧️' },
    ],
  },
  {
    kind: 'parts', title: 'Parts of a plant', caption: 'Each part has an important job.', emoji: '🌻',
    items: [
      { label: 'Roots', note: 'Drink water from the soil', emoji: '🌱' },
      { label: 'Stem', note: 'Holds the plant up', emoji: '🌿' },
      { label: 'Leaves', note: 'Catch sunlight to make food', emoji: '🍃' },
      { label: 'Flower', note: 'Makes seeds', emoji: '🌸' },
    ],
  },
  {
    kind: 'timeline', title: 'Dinosaur time', caption: 'Dinosaurs lived a very, very long time ago.',
    items: [
      { when: '230 million years ago', label: 'First dinosaurs appear', emoji: '🦎' },
      { when: '150 million years ago', label: 'Stegosaurus walks the Earth', emoji: '🦕' },
      { when: '68 million years ago', label: 'T. rex hunts', emoji: '🦖' },
      { when: '66 million years ago', label: 'Big dinosaurs disappear', emoji: '☄️' },
    ],
  },
];
