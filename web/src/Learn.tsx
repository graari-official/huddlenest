import { type ReactNode, useEffect, useState } from 'react';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { useApp } from './lib';
import { Btn, IconBtn, SectionTitle, cx } from './ui';
import { Emoji } from './Emoji';
import { type Word, HISTORY, SCIENCE, WORDS, pick } from './learning';

function CardLabel({ emoji, label }: { emoji: string; label: string }) {
  return <>
    <Emoji e={emoji} size={32} />
    <span className="text-sm font-semibold tracking-wide text-accent uppercase">{label}</span>
  </>;
}

const FactText = ({ text }: { text: string }) => <p className="text-lg leading-snug">{text}</p>;

function WordText({ word }: { word: Word }) {
  return <>
    <p><span className="text-2xl font-bold">{word.word}</span> <span className="text-sm text-muted italic">{word.kind}</span></p>
    <p className="mt-1 text-lg leading-snug">{word.meaning}</p>
    <p className="mt-2 text-muted italic">“{word.example}”</p>
  </>;
}

// ---- Kids' Today: one of each every day, side by side ----
export function Learning() {
  const { today } = useApp();
  const [n, setN] = useState({ s: 0, h: 0, w: 0 });
  const next = (k: 's' | 'h' | 'w') => setN((x) => ({ ...x, [k]: x[k] + 1 }));
  const sci = pick(SCIENCE, today, n.s);
  const hist = pick(HISTORY, today, n.h);
  return (
    <section>
      <SectionTitle>Learn something</SectionTitle>
      {/* Phones and tablets: swipe sideways (the next card peeks in), so chores stay close. Large screens: three columns. */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:[&>*]:w-[45%] lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0 [&>*]:w-[85%] [&>*]:shrink-0 [&>*]:snap-center lg:[&>*]:w-auto">
        <LearnCard label="Science" emoji={sci.emoji} onNext={() => next('s')}><FactText text={sci.text} /></LearnCard>
        <LearnCard label="History" emoji={hist.emoji} onNext={() => next('h')}><FactText text={hist.text} /></LearnCard>
        <LearnCard label="Word of the day" emoji="📖" onNext={() => next('w')}><WordText word={pick(WORDS, today, n.w)} /></LearnCard>
      </div>
    </section>
  );
}

function LearnCard({ label, emoji, onNext, children }: { label: string; emoji: string; onNext: () => void; children: ReactNode }) {
  return (
    <div className="card flex flex-col p-4">
      <div className="mb-2 flex items-center gap-2"><CardLabel emoji={emoji} label={label} /></div>
      <div className="flex-1" aria-live="polite">{children}</div>
      <div className="mt-3 flex justify-end">
        <Btn small kind="ghost" onClick={onNext}><RefreshCw size={14} /> Another one</Btn>
      </div>
    </div>
  );
}

// ---- Kitchen display: the same three as on the kids' Today, taking turns in one card ----
const TURN_MS = 60_000;

export function KioskLearning() {
  const { today } = useApp();
  const [turn, setTurn] = useState(0);
  // Depends on `turn`, so a tap on the arrow gives the new card its full minute.
  useEffect(() => {
    const t = setTimeout(() => setTurn((x) => (x + 1) % 3), TURN_MS);
    return () => clearTimeout(t);
  }, [turn]);
  const sci = pick(SCIENCE, today);
  const hist = pick(HISTORY, today);
  const cards = [
    { label: 'Science', emoji: sci.emoji, body: <FactText text={sci.text} /> },
    { label: 'History', emoji: hist.emoji, body: <FactText text={hist.text} /> },
    { label: 'Word of the day', emoji: '📖', body: <WordText word={pick(WORDS, today)} /> },
  ];
  return (
    <section>
      <SectionTitle>Learn something</SectionTitle>
      {/* All three share one grid cell, so the card is always as tall as the longest and nothing below it moves. */}
      <div className="card relative grid p-4">
        {cards.map((c, i) => (
          <div key={c.label} className={cx('col-start-1 row-start-1', i !== turn && 'invisible')}>
            <div className="mb-2 flex min-h-9 items-center gap-2 pr-12"><CardLabel emoji={c.emoji} label={c.label} /></div>
            {c.body}
          </div>
        ))}
        <IconBtn label="Next fact" onClick={() => setTurn((turn + 1) % 3)} className="absolute top-3 right-3"><ChevronRight size={20} /></IconBtn>
      </div>
    </section>
  );
}
