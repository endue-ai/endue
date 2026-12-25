// The desk's side of the phone page's tests: the phones it knows and the code that waits. It opens
// each request with the key it should have been sealed with, answers sealed, and turns away the rest.
import { createApi } from "./api.js";
import { mountPhone } from "./phone.js";
import { fromB64url, fromUtf8, openBytes, sealBytes, utf8 } from "./seal.js";

export const ID = "Zt3kQ9-x_2a";
export const KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
export const NOW = 1_765_533_600_000;

export type Pairing = { id: string; key: string };
export type Said = { status?: number; body: Record<string, unknown> };
export type Asked = { path: string; body: Record<string, unknown> };

export class Memory {
  kept = new Map<string, string>();
  getItem = (name: string) => this.kept.get(name) ?? null;
  setItem = (name: string, value: string) => void this.kept.set(name, value);
  removeItem = (name: string) => void this.kept.delete(name);
  /** The phone's pairing as the page keeps it. */
  pairing = (): Pairing | null => JSON.parse(this.getItem("endue.phone") ?? "null");
}

export class FakeDesk {
  asked: Asked[] = [];
  phones = new Map<string, string>();
  code: Pairing | null = null;
  /** What /api/events sends, one list of frames a stream. */
  streams: Record<string, unknown>[][] = [];
  answer: (asked: Asked) => Said;
  constructor(answer: (asked: Asked) => Said) {
    this.answer = answer;
  }

  fetch = async (path: string, init: { body: string; headers: Record<string, string> }) => {
    const id = init.headers["X-Desk-Phone"] ?? "";
    const pairs = path === "/api/pair";
    const text = pairs ? (this.code?.id === id ? this.code.key : undefined) : this.phones.get(id);
    const key = fromB64url(text ?? "") as Uint8Array;
    const plain = text && openBytes(key, `phone/${id}/POST ${path}`, JSON.parse(init.body));
    if (!plain) return { status: 401, json: async () => ({}) };
    const body = JSON.parse(fromUtf8(plain));
    this.asked.push({ path, body });
    if (pairs) {
      this.phones.set(id, body.key);
      this.code = null;
    }
    if (path === "/api/events") return this.#stream(key, id);
    const said = this.answer({ path, body });
    const sealed = sealBytes(key, `phone/${id}/reply ${path}`, utf8(JSON.stringify(said.body)));
    return { status: said.status ?? 200, json: async () => sealed };
  };

  #stream(key: Uint8Array, id: string) {
    const frames = this.streams.shift() ?? [];
    const lines = frames.map(
      (frame) =>
        `${JSON.stringify(sealBytes(key, `phone/${id}/event`, utf8(JSON.stringify(frame))))}\n`,
    );
    const read = async () =>
      lines.length > 0
        ? { value: utf8(lines.shift() as string), done: false }
        : { value: undefined, done: true };
    return { status: 200, body: { getReader: () => ({ read }) } };
  }
}

/** The page's link to `desk`, opened at `hash` with what `storage` keeps. */
export function apiOf(desk: FakeDesk, hash = "", storage = new Memory()) {
  const replaced: string[] = [];
  const api = createApi({
    fetch: desk.fetch,
    storage,
    location: { hash, pathname: "/" },
    history: { replaceState: (_: unknown, __: string, url: string) => replaced.push(url) },
    now: () => NOW,
  });
  return { api, storage, replaced };
}

/** The page of a phone the desk knows as ID, unless `key` is not the one it has. */
export function page(answer: (asked: Asked) => Said, key = KEY) {
  const desk = new FakeDesk(answer);
  desk.phones.set(ID, KEY);
  const storage = new Memory();
  storage.setItem("endue.phone", JSON.stringify({ id: ID, key }));
  const { api } = apiOf(desk, "", storage);
  const spoken: string[] = [];
  const speech = { speak: (u: { text: string }) => spoken.push(u.text), cancel: () => {} };
  const root = document.createElement("main");
  document.body.append(root);
  const shown = mountPhone(root, { api, speech, storage, lang: "en-US" });
  return { api, shown, root, storage, asked: desk.asked, spoken };
}
