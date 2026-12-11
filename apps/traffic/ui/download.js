// Downloading a database of places the person picked among those `place-sources.json` offers. A review
// shows each one's address, size, licence and attribution first, and makes no call; only its button asks
// for that source's hosts (a lasting grant, ADR 0382) and fetches the file, once. Cancelling throws the
// answer away when it comes. Nothing is fetched by itself, not even when a file is old.
import catalog from "./place-sources.json" with { type: "json" };
import { fromBase64 } from "./places-files.js";

/**
 * @typedef {typeof catalog.sources[number]} Source
 * @typedef {"review" | "asking" | "fetching" | "refused" | "failed"} Phase
 */

export const SOURCES = catalog.sources;
/** How long a download may take: the bridge's longest. */
const WAIT_MS = 600_000;

/** A source's address in a month: `{month}` is its year and month in UTC. */
export const addressOf = (/** @type {Source} */ source, /** @type {number} */ at) =>
  source.address.replace("{month}", new Date(at).toISOString().slice(0, 7));

/** A time in the month before. */
const monthBefore = (/** @type {number} */ at) => {
  const day = new Date(at);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - 1, 15);
};

/** The scope a source's download needs: its hosts, redirects too, and no other. */
export const scopeOf = (/** @type {Source} */ source) => ({
  permission: "net:fetch",
  hosts: [...source.hosts],
});

/** A gzip's content; other bytes as they are. */
export async function gunzip(/** @type {Uint8Array} */ bytes) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  }).pipeThrough(new DecompressionStream("gzip"));
  const parts = [];
  let size = 0;
  for (const reader = stream.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * @param {{
 *   bridge: { call(method: string, params?: any): Promise<any> },
 *   clock: { now(): number },
 *   accept: (bytes: Uint8Array, source: string) => Promise<void>,
 *   reason: () => string,
 * }} deps `accept` takes what a download brought, and uses it only when it reads correctly
 */
export function createDownload({ bridge, clock, accept, reason }) {
  const state = {
    open: false,
    /** @type {Phase | null} */
    phase: null,
    /** The source the review shows, by id; all when null. @type {string | null} */
    offered: null,
    /** The source downloaded, by id. @type {string | null} */
    source: null,
    /** What went wrong: the status the server answered, or the bridge's code. @type {string | null} */
    why: null,
  };
  /** @type {Set<() => void>} */
  const heard = new Set();
  const tell = () => {
    for (const hear of heard) hear();
  };
  /** Counts the downloads begun and cancelled: an answer to one that is not the last is thrown away. */
  let run = 0;

  const set = (/** @type {Partial<typeof state>} */ change) => {
    Object.assign(state, change);
    tell();
  };

  /** @param {Source} source @param {number} at */
  const fetchFor = (source, at) =>
    bridge.call("net.fetch", {
      ...{ url: addressOf(source, at), method: "GET", timeoutMs: WAIT_MS },
      scope: scopeOf(source),
    });

  return {
    state,
    on: (/** @type {() => void} */ hear) => heard.add(hear),
    /** Show the review, for one source or all. No call is made. @param {string} [source] */
    review: (source) =>
      set({ open: true, phase: "review", offered: source ?? null, source: null, why: null }),
    /** The review's button: ask for the source's hosts, then fetch its file. @param {string} id */
    async start(id) {
      const source = SOURCES.find((one) => one.id === id);
      if (!source) return;
      const mine = ++run;
      set({ phase: "asking", source: id, why: null });
      const answer = await bridge
        .call("perm.request", { permission: scopeOf(source), reason: reason(), duration: "always" })
        .catch(() => undefined);
      if (mine !== run) return;
      if (answer?.granted !== true) return set({ phase: "refused" });
      set({ phase: "fetching" });
      try {
        let got = await fetchFor(source, clock.now());
        // This month's file is not out yet in its first days.
        if (got?.status === 404 && mine === run)
          got = await fetchFor(source, monthBefore(clock.now()));
        if (mine !== run) return;
        if (got?.status !== 200 || got.bodyEncoding !== "base64")
          return set({ phase: "failed", why: String(got?.status ?? "") });
        const bytes = await gunzip(fromBase64(got.body));
        if (mine !== run) return;
        set({ open: false, phase: null });
        await accept(bytes, id);
      } catch (error) {
        if (mine !== run) return;
        set({ phase: "failed", why: /** @type {{ code?: string }} */ (error)?.code ?? "failed" });
      }
    },
    /** Close the review; a download under way is thrown away when its answer comes. */
    cancel() {
      run += 1;
      set({ open: false, phase: null, why: null });
    },
  };
}
