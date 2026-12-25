// How the phone page reaches the desk (ADR 0645). The QR code's URL carries an id and a key in its
// fragment, which the browser never sends: the page takes them out of the address bar and pairs with
// them, once. The key it seals every other request with is its own, made here and sent sealed in that
// one request, so a code that others saw, or that a browser's history kept, opens nothing. A request
// from a clock far off the desk's is told the desk's time and sent once more. A 401 means the desk
// does not know this phone (removed, or never paired): the page forgets its key.

import { fromB64url, fromUtf8, newKey, openBytes, sealBytes, utf8 } from "./seal.js";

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
  let offset = 0;
  const kept = () => {
    try {
      const found = JSON.parse(env.storage.getItem(KEPT) ?? "null");
      return pairingOf(`#${found?.id}.${found?.key}`);
    } catch {
      return null;
    }
  };
  let pairing = kept();
  const keep = (found) => {
    pairing = found;
    if (found) env.storage.setItem(KEPT, JSON.stringify(found));
    else env.storage.removeItem(KEPT);
  };
  // The QR code's id and key, until this phone has paired with them; and who it was before.
  let code = pairingOf(env.location.hash);
  let before = null;
  if (code) {
    env.history.replaceState(null, "", env.location.pathname || "/");
    // The same code opened again: the key made for it then is kept.
    if (pairing?.id !== code.id) {
      before = pairing;
      // Kept before it is sent, so the phone is paired even when the answer is lost on its way.
      keep({ id: code.id, key: newKey() });
    }
  }

  const send = async (path, fields, as) => {
    if (!as) throw new Unpaired();
    const body = { t: Math.round(env.now() + offset), ...fields };
    const aad = `phone/${as.id}/POST ${path}`;
    const sealed = sealBytes(fromB64url(as.key), aad, utf8(JSON.stringify(body)));
    return env.fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Desk-Phone": as.id },
      body: JSON.stringify(sealed),
      cache: "no-store",
    });
  };

  const post = async (path, fields = {}, as = pairing, again = true) => {
    const answer = await send(path, fields, as);
    if (answer.status === 401) {
      if (as === pairing) keep(null);
      throw new Unpaired();
    }
    if (answer.status !== 200 && answer.status !== 409) throw new Error(`HTTP ${answer.status}`);
    const aad = `phone/${as.id}/reply ${path}`;
    const plain = openBytes(fromB64url(as.key), aad, await answer.json());
    if (!plain) throw new Error("an answer that does not open");
    const said = JSON.parse(fromUtf8(plain));
    if (typeof said.now === "number") offset = said.now - env.now();
    if (answer.status === 409) {
      if (said.error === "clock" && again) return post(path, fields, as, false);
      throw new Error("clock");
    }
    return said;
  };

  /** A request of a phone that has paired: the desk may not know its key before. */
  const ask = async (path, fields) => {
    if (code) throw new Error("not paired yet");
    return post(path, fields);
  };

  /** Read the open page's stream until it ends, handing each frame to `heard`. */
  const listen = async (heard) => {
    const as = pairing;
    const answer = await send("/api/events", {}, as);
    if (answer.status === 401) {
      if (as === pairing) keep(null);
      throw new Unpaired();
    }
    const key = fromB64url(as.key);
    if (answer.status === 409) {
      const said = JSON.parse(
        fromUtf8(openBytes(key, `phone/${as.id}/reply /api/events`, await answer.json())),
      );
      if (typeof said.now === "number") offset = said.now - env.now();
      throw new Error("clock");
    }
    if (answer.status !== 200 || !answer.body) throw new Error(`HTTP ${answer.status}`);
    const reader = answer.body.getReader();
    const decoder = new TextDecoder();
    const aad = `phone/${as.id}/event`;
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
        const plain = openBytes(key, aad, JSON.parse(line));
        if (!plain) continue;
        const frame = JSON.parse(fromUtf8(plain));
        // A frame out of order was not this stream's.
        if (!(frame.seq > seq)) continue;
        seq = frame.seq;
        heard(frame);
      }
    }
  };

  /**
   * Pair with the QR code's key, handing over this phone's own. A code that is used may have paired
   * this very phone, whose key the desk then knows; when it did not, a phone paired before still is.
   */
  const pair = async (name) => {
    try {
      const said = await post("/api/pair", { name, key: pairing.key }, code);
      code = null;
      return said;
    } catch (why) {
      if (!(why instanceof Unpaired)) throw why;
    }
    try {
      const said = await post("/api/hello");
      code = null;
      return said;
    } catch (why) {
      if (!(why instanceof Unpaired) || !before) throw why;
    }
    code = null;
    keep(before);
    return post("/api/hello");
  };

  return {
    paired: () => pairing !== null,
    /** Whether the page came from a QR code it has still to pair with. */
    fresh: () => code !== null,
    pair,
    hello: () => ask("/api/hello"),
    tell: (text) => ask("/api/say", { text }),
    stop: (turn) => ask("/api/stop", { turn }),
    listen,
    forget: () => keep(null),
  };
}
