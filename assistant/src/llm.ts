// A client for any OpenAI-compatible chat server (Ollama's /v1, LM Studio, llama.cpp, vLLM, hosted APIs).
import type { LLM, Turn } from './types.ts';

export interface LLMConfig { baseUrl: string; model: string; apiKey?: string }

/** Error messages are stable on purpose: hosts match "No AI model", "AI server error" and fetch failures to say "offline". */
export function openAICompatible(config: LLMConfig | (() => LLMConfig), opts: { timeoutMs?: number; chatTemperature?: number; maxTokens?: number } = {}): LLM {
  const cfg = () => {
    const c = typeof config === 'function' ? config() : config;
    if (!c.model) throw new Error('No AI model is chosen yet');
    return { ...c, baseUrl: c.baseUrl.replace(/\/+$/, '') };
  };
  const headers = (c: LLMConfig) => ({ 'content-type': 'application/json', ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) });

  return {
    async json(system, user, schema, { fast = false } = {}) {
      const c = cfg();
      const once = async (noReasoning: boolean) => {
        const r = await fetch(`${c.baseUrl}/chat/completions`, {
          method: 'POST', headers: headers(c), signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000),
          body: JSON.stringify({
            model: c.model, temperature: 0.1, stream: false, ...(noReasoning ? { reasoning_effort: 'none' } : {}),
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } },
          }),
        });
        if (!r.ok) throw new Error(`AI server error ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const text: string = ((await r.json()) as any).choices?.[0]?.message?.content ?? '';
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        try {
          if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
        } catch { /* fall through */ }
        throw new Error('The AI did not return JSON');
      };
      try {
        return await once(fast);
      } catch (e) {
        // Some servers (Ollama with thinking models) do not enforce the schema while the model reasons, so a short
        // answer can come back as plain text ("Post cereal"). With reasoning off the schema is enforced: retry once.
        if (fast || isOffline(e)) throw e;
        return once(true);
      }
    },

    async stream(system: string, turns: Turn[], message: string, onToken: (t: string) => void, signal?: AbortSignal) {
      const c = cfg();
      const res = await fetch(`${c.baseUrl}/chat/completions`, {
        method: 'POST', headers: headers(c), signal,
        body: JSON.stringify({
          model: c.model, stream: true, temperature: opts.chatTemperature ?? 0.4, max_tokens: opts.maxTokens ?? 700, reasoning_effort: 'none',
          messages: [{ role: 'system', content: system }, ...turns, { role: 'user', content: message }],
        }),
      });
      if (!res.ok || !res.body) throw new Error(`AI server error ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let full = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return full;
          try {
            const t = JSON.parse(data).choices?.[0]?.delta?.content;
            if (typeof t === 'string' && t) {
              full += t;
              onToken(t);
            }
          } catch { /* partial keep-alive line */ }
        }
      }
      return full;
    },
  };
}

/** True for errors that mean "the model is not reachable / not configured" rather than a bug. */
export const isOffline = (e: unknown) => /fetch failed|ECONNREFUSED|No AI model|AI server error|timeout|aborted/i.test(String((e as any)?.message ?? e));
