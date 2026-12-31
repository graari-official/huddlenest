// The assistant's own name ("Sunny"), when the host gives it one.

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The message without the assistant being called by name: "Hey Sunny, add milk" → "add milk", "what's on today, Sunny?"
 * → "what's on today?". The sorter, tools, search and memory read this, so the name never ends up in an event, a list
 * or a web search. Only a clear call counts (a greeting before the name, or a comma or similar next to it), so
 * "Sunny weather tomorrow?" is left alone. A message that is nothing but a greeting is left alone too.
 */
export function withoutName(message: string, name: string): string {
  const n = name.trim();
  if (!n) return message;
  const greet = '(?:hey|hi|hello|ok|okay|dear)[\\s,]+';
  const start = new RegExp(`^\\s*(?:${greet}${escape(n)}(?:\\s*[,:;.!?–—-]+\\s*|\\s+)|${escape(n)}\\s*(?:[,:;.!?–—]+|\\s-)\\s+)`, 'iu');
  const end = new RegExp(`\\s*,\\s*${escape(n)}\\s*([.!?]*)\\s*$`, 'iu');
  const out = message.replace(start, '').replace(end, '$1').trim();
  return /[\p{L}\p{N}]/u.test(out) ? out : message;
}
