// @mentions on the Board. A mention is "@" + a family member's name, not preceded by a letter or digit
// (so "me@home" is not one), matched case-insensitively, longest name first ("@Ava Rose" beats "@Ava"),
// and not followed by another letter or digit ("@Avalon" is not "@Ava").
// The same file lives at web/src/mentions.ts — keep the two identical.

export interface Named { id: number; name: string }
export type Part = { text: string; memberId?: number };

const WORD = /[\p{L}\p{N}_]/u;

/** Splits text into plain runs and mentions (mentions carry the member id). */
export function splitMentions(text: string, members: Named[]): Part[] {
  const byLength = members.filter((m) => m.name.trim()).sort((a, b) => b.name.length - a.name.length);
  const parts: Part[] = [];
  let plain = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '@' && (i === 0 || !WORD.test(text[i - 1]))) {
      const rest = text.slice(i + 1);
      const m = byLength.find((x) => rest.slice(0, x.name.length).toLowerCase() === x.name.toLowerCase() && !WORD.test(rest.charAt(x.name.length)));
      if (m) {
        if (plain) parts.push({ text: plain });
        plain = '';
        parts.push({ text: '@' + rest.slice(0, m.name.length), memberId: m.id });
        i += 1 + m.name.length;
        continue;
      }
    }
    plain += text[i];
    i++;
  }
  if (plain) parts.push({ text: plain });
  return parts;
}

/** The distinct members mentioned in a text, in order of first mention. */
export function mentionedIds(text: string, members: Named[]): number[] {
  return [...new Set(splitMentions(text, members).flatMap((p) => (p.memberId === undefined ? [] : [p.memberId])))];
}
