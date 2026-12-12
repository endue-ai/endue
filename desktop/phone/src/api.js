// How the phone page reaches the desk (ADR 0645). The QR code's URL carries the phone's id and key
// in its fragment, which the browser never sends: the page keeps them, takes them out of the address
// bar and seals every request with the key. A request from a clock far off the desk's is told the
// desk's time and sent once more. A 401 means the desk does not know this phone (removed, never
// paired, or a QR code used or ended): the page forgets the key.

import { fromB64url, fromUtf8, openBytes, sealBytes, utf8 } from "./seal.js";

const KEPT = "endue.phone";

/** The id and key a QR code's fragment carries (`#<id>.<key>`), or null. */
export function pairingOf(hash) {
  const found = /^#([A-Za-z0-9_-]{11})\.([A-Za-z0-9_-]{43})$/.exec(String(hash ?? ""));
  return found ? { id: found[1], key: found[2] } : null;
}

/** What the phone says it is, such as "iPhone · Safari". */
export function deviceName(agent) {
  const ua = String(agent ?? "");
  const device = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? "Android"
        : "Phone";
  const browser = /SamsungBrowser/.test(ua)
    ? "Samsung Internet"
    : /CriOS|Chrome/.test(ua)
      ? "Chrome"
      : /FxiOS|Firefox/.test(ua)
        ? "Firefox"
        : /Safari/.test(ua)
          ? "Safari"
          : "";
  return browser ? `${device} · ${browser}` : device;
}

export class Unpaired extends Error {
  constructor() {
    super("unpaired");
    this.name = "Unpaired";
  }
}

/**
 * The desk as the page reaches it. `env` holds what the browser gives: `fetch`, `storage`
 * (localStorage), `location`, `history` and `now` (ms since the epoch).
 */
export function createApi(env) {
  let fresh = false;
  let offset = 0;
  const kept = () => {
    try {
      const found = JSON.parse(env.storage.getItem(KEPT) ?? "null");
      return pairingOf(`#${found?.id}.${found?.key}`);
    } catch {
      return null;
    }
  };
  let pairing = pairingOf(env.location.hash);
  if (pairing) {
    fresh = true;
    env.storage.setItem(KEPT, JSON.stringify(pairing));
    env.history.replaceState(null, "", env.location.pathname || "/");
  } else pairing = kept();

  const forget = () => {
    pairing = null;
    env.storage.removeItem(KEPT);
  };
  const key = () => fromB64url(pairing.key);

  const send = async (path, fields) => {
    if (!pairing) throw new Unpaired();
    const body = { t: Math.round(env.now() + offset), ...fields };
    const sealed = sealBytes(key(), `phone/${pairing.id}/POST ${path}`, utf8(JSON.stringify(body)));
    return env.fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Desk-Phone": pairing.id },
      body: JSON.stringify(sealed),
      cache: "no-store",
    });
  };

  const post = async (path, fields = {}, again = true, keep = false) => {
    const answer = await send(path, fields);
    if (answer.status === 401) {
      if (!keep) forget();
      throw new Unpaired();
    }
    if (answer.status !== 200 && answer.status !== 409) throw new Error(`HTTP ${answer.status}`);
    const plain = openBytes(key(), `phone/${pairing.id}/reply ${path}`, await answer.json());
    if (!plain) throw new Error("an answer that does not open");
    const said = JSON.parse(fromUtf8(plain));
    if (typeof said.now === "number") offset = said.now - env.now();
    if (answer.status === 409) {
      if (said.error === "clock" && again) return post(path, fields, false, keep);
      throw new Error("clock");
    }
    return said;
  };

  /** Read the open page's stream until it ends, handing each frame to `heard`. */
  const listen = async (heard) => {
    const answer = await send("/api/events", {});
    if (answer.status === 401) {
      forget();
      throw new Unpaired();
    }
    if (answer.status === 409) {
      const said = JSON.parse(
        fromUtf8(openBytes(key(), `phone/${pairing.id}/reply /api/events`, await answer.json())),
      );
      if (typeof said.now === "number") offset = said.now - env.now();
      throw new Error("clock");
    }
    if (answer.status !== 200 || !answer.body) throw new Error(`HTTP ${answer.status}`);
    const reader = answer.body.getReader();
    const decoder = new TextDecoder();
    const aad = `phone/${pairing.id}/event`;
    let rest = "";
    let seq = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      rest += decoder.decode(value, { stream: true });
      let end = rest.indexOf("\n");
      while (end >= 0) {
        const line = rest.slice(0, end).trim();
        rest = rest.slice(end + 1);
        end = rest.indexOf("\n");
        if (!line) continue;
        const plain = openBytes(key(), aad, JSON.parse(line));
        if (!plain) continue;
        const frame = JSON.parse(fromUtf8(plain));
        // A frame out of order was not this stream's.
        if (!(frame.seq > seq)) continue;
        seq = frame.seq;
        heard(frame);
      }
    }
  };

  return {
    paired: () => pairing !== null,
    /** Whether the key came from the QR code on this load: the page pairs first. */
    fresh: () => fresh,
    /** Pair with the QR code's key; a code used already may have paired this very phone. */
    pair: async (name) => {
      try {
        return await post("/api/pair", { name }, true, true);
      } catch (why) {
        if (why instanceof Unpaired) return post("/api/hello");
        throw why;
      }
    },
    hello: () => post("/api/hello"),
    tell: (text) => post("/api/say", { text }),
    stop: (turn) => post("/api/stop", { turn }),
    listen,
    forget,
  };
}
