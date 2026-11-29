// One status answer of a server, read within a deadline and a size: its body, as far as it came;
// undefined when the server has no such answer. It throws when the server cannot be reached.
import { request } from "../http.js";
import { CLOCK } from "./reading.js";

/** How long a server may take for one answer, and how much of it is read. */
const ANSWER_MS = 5_000;
const LIMIT = 2_000_000;

/** @param {{ sockets: import("../http.js").Sockets, clock?: import("./reading.js").Clock }} deps */
export function createAsk({ sockets, clock = CLOCK }) {
  /**
   * @param {{ baseUrl: string, apiKey?: string }} server @param {string} path @param {AbortSignal} signal
   * @returns {Promise<string | undefined>}
   */
  return async function ask({ baseUrl, apiKey }, path, signal) {
    const own = new AbortController();
    const stop = () => own.abort();
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    const timer = clock.setTimeout(stop, ANSWER_MS);
    /** @type {import("../http.js").HttpResponse | undefined} */
    let response;
    try {
      response = await request(sockets, `${baseUrl}${path}`, {
        headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
        signal: own.signal,
      });
      if (response.status >= 400) return undefined;
      const decoder = new TextDecoder();
      let body = "";
      try {
        for await (const part of response.body) {
          body += decoder.decode(part, { stream: true });
          if (body.length > LIMIT) throw new Error("too long");
        }
        return body + decoder.decode();
      } catch {
        // Cut short: its last line is not whole, even where the cut fell right after it.
        return body.trimEnd();
      }
    } finally {
      clock.clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      response?.close();
    }
  };
}

/** @typedef {ReturnType<typeof createAsk>} Ask */
