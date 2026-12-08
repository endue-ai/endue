// One prompt to a model's server: its answer streamed and timed, with the speeds the server counted
// itself, and the prompt that fills a share of the context.
import { errorText, fetchJson, request } from "../http.js";
import { sse } from "../streams.js";

/**
 * @typedef {{ sockets: import("../http.js").Sockets, base: string, signal: AbortSignal }} Server
 * @typedef {{ id: string, text: string, share?: number, filler?: string }} Prompt
 */

/**
 * @param {Server & { clock: import("../live/reading.js").Clock }} server
 * @param {{ model: string, content: string, sampling: Record<string, unknown> }} what
 */
export async function answer({ sockets, base, signal, clock }, { model, content, sampling }) {
  const sent = clock.now();
  const response = await request(sockets, `${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content }],
      stream: true,
      // Each repeat reads its whole prompt.
      cache_prompt: false,
      ...sampling,
    }),
    signal,
    timeoutMs: 10_000,
  });
  if (response.status >= 400)
    throw new Error(errorText(response.status, await response.text().catch(() => "")));
  /** @type {number | undefined} */
  let first;
  /** @type {any} */
  let timings;
  for await (const { data } of sse(response.body)) {
    if (data === "[DONE]") break;
    const chunk = JSON.parse(data);
    if (chunk.error) throw new Error(chunk.error.message ?? String(chunk.error));
    const delta = chunk.choices?.[0]?.delta;
    if (first === undefined && (delta?.content || delta?.reasoning_content)) first = clock.now();
    timings = chunk.timings ?? timings;
  }
  const speed = (/** @type {"prompt" | "predicted"} */ what) =>
    (timings?.[`${what}_n`] / timings?.[`${what}_ms`]) * 1000;
  const [promptPerSecond, generationPerSecond] = [speed("prompt"), speed("predicted")];
  if (first === undefined || !Number.isFinite(promptPerSecond + generationPerSecond))
    throw new Error("The engine did not say how fast it answered.");
  return {
    tokens: Number(timings.prompt_n),
    generated: Number(timings.predicted_n),
    firstTokenMs: first - sent,
    promptPerSecond,
    generationPerSecond,
  };
}

/** How many tokens a text is to the model, or about how many. @param {Server} server @param {string} content */
async function countOf({ sockets, base, signal }, content) {
  const counted = await fetchJson(sockets, `${base}/tokenize`, { json: { content }, signal }).catch(
    () => undefined,
  );
  return counted?.tokens?.length || content.length / 4;
}

/**
 * What a prompt says in a context: its text, after as much of its filler as fills its share.
 * @param {Server} server @param {Prompt} prompt @param {number} context in tokens
 */
export async function contentOf(server, { text, share, filler }, context) {
  if (!share || !filler) return text;
  const words = filler.split(" ");
  const each = (await countOf(server, filler)) / words.length;
  const room = context * share - (await countOf(server, text));
  const count = Math.max(0, Math.floor(room / each));
  const filled = Array.from({ length: count }, (_, i) => words[i % words.length]).join(" ");
  return `${filled}\n\n${text}`;
}
