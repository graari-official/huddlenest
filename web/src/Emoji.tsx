import type { JSX } from 'react';
import { EMOJI_FILES } from './emoji-manifest';

const cx = (...parts: Array<string | undefined | false>): string => parts.filter(Boolean).join(' ');

/** Lookup key for an emoji string: its codepoints in lower-case hex without FE0F, joined by '-'. */
export function emojiKey(e: string): string {
  const out: string[] = [];
  for (const ch of e.trim()) {
    const cp = ch.codePointAt(0);
    if (cp === undefined || cp === 0xfe0f) continue;
    out.push(cp.toString(16));
  }
  return out.join('-');
}

/** True when we ship designed artwork for this emoji. */
export function hasEmojiArt(e: string): boolean {
  return EMOJI_FILES.has(emojiKey(e));
}

/** Shows an emoji as the designed artwork when we have it, otherwise as the device's own emoji. */
export function Emoji(props: { e: string; size?: number; label?: string; className?: string }): JSX.Element {
  const { e, size = 20, label, className } = props;
  const text = e.trim();
  if (!text) return <></>;
  const key = emojiKey(text);
  if (EMOJI_FILES.has(key)) {
    return (
      <img
        src={`/emoji/${key}.svg`}
        width={size}
        height={size}
        alt={label ?? ''}
        aria-hidden={label ? undefined : true}
        draggable={false}
        decoding="async"
        loading="lazy"
        className={cx('inline-block shrink-0 select-none align-[-0.15em]', className)}
      />
    );
  }
  return (
    <span
      className={cx('emoji inline-block shrink-0 leading-none', className)}
      style={{ fontSize: size * 0.9 }}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      {text}
    </span>
  );
}
