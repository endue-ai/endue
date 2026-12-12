// @vitest-environment jsdom
// Acceptance tests of #1278 (JV-08), the phone page (ADR 0645): the QR code's fragment pairs and
// leaves the address bar; a typed line goes sealed and her streamed answer shows under it and is
// read aloud; what waits on the person is listed with the hint to answer Eris in words; a phone the
// desk no longer knows says how to pair again; a clock far off the desk's is corrected once.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApi, deviceName, pairingOf } from "./api.js";
import { connect, mountPhone } from "./phone.js";
import { fromB64url, fromUtf8, openBytes, sealBytes, utf8 } from "./seal.js";

const ID = "Zt3kQ9-x_2a";
const KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
const key = fromB64url(KEY) as Uint8Array;
type Said = { status?: number; body: Record<string, unknown> };
type Asked = { path: string; body: Record<string, unknown> };

class Memory {
  kept = new Map<string, string>();
  getItem = (name: string) => this.kept.get(name) ?? null;
  setItem = (name: string, value: string) => void this.kept.set(name, value);
  removeItem = (name: string) => void this.kept.delete(name);
}

/** The desk's side: open each sealed request, answer sealed; `streams` feed /api/events. */
function desk(answer: (asked: Asked) => Said, streams: Record<string, unknown>[][] = []) {
  const asked: Asked[] = [];
  const fetch = async (path: string, init: { body: string; headers: Record<string, string> }) => {
    expect(init.headers["X-Desk-Phone"]).toBe(ID);
    const plain = openBytes(key, `phone/${ID}/POST ${path}`, JSON.parse(init.body));
    if (!plain) return { status: 401, json: async () => ({}) };
    const body = JSON.parse(fromUtf8(plain));
    asked.push({ path, body });
    if (path === "/api/events") {
      const frames = streams.shift() ?? [];
      const lines = frames.map(
        (frame) =>
          `${JSON.stringify(sealBytes(key, `phone/${ID}/event`, utf8(JSON.stringify(frame))))}\n`,
      );
      return {
        status: 200,
        body: {
          getReader: () => ({
            read: async () =>
              lines.length > 0
                ? { value: utf8(lines.shift() as string), done: false }
                : { value: undefined, done: true },
          }),
        },
      };
    }
    const said = answer({ path, body });
    const sealed = sealBytes(key, `phone/${ID}/reply ${path}`, utf8(JSON.stringify(said.body)));
    return { status: said.status ?? 200, json: async () => sealed };
  };
  return { fetch, asked };
}

function page(answer: (asked: Asked) => Said, hash = "", stored?: string) {
  const storage = new Memory();
  if (stored) storage.setItem("endue.phone", stored);
  const replaced: string[] = [];
  const { fetch, asked } = desk(answer);
  const api = createApi({
    fetch,
    storage,
    location: { hash, pathname: "/" },
    history: { replaceState: (_: unknown, __: string, url: string) => replaced.push(url) },
    now: () => 1_765_533_600_000,
  });
  const spoken: string[] = [];
  const speech = { speak: (u: { text: string }) => spoken.push(u.text), cancel: () => {} };
  const root = document.createElement("main");
  document.body.append(root);
  const shown = mountPhone(root, { api, speech, storage, lang: "en-US" });
  return { api, shown, root, storage, replaced, asked, spoken };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  // jsdom has no speech: the page builds utterances for the phone's own.
  globalThis.SpeechSynthesisUtterance = class {
    text: string;
    lang = "";
    constructor(text: string) {
      this.text = text;
    }
  } as never;
});
afterEach(() => document.body.replaceChildren());

describe("pairing from the QR code", () => {
  it("keeps the fragment's id and key and takes them out of the address bar", () => {
    expect(pairingOf(`#${ID}.${KEY}`)).toEqual({ id: ID, key: KEY });
    expect(pairingOf(`#${ID}.short`)).toBeNull();
    const { api, storage, replaced } = page(() => ({ body: {} }), `#${ID}.${KEY}`);
    expect(api.paired()).toBe(true);
    expect(api.fresh()).toBe(true);
    expect(replaced).toEqual(["/"]);
    expect(JSON.parse(storage.getItem("endue.phone") ?? "{}")).toEqual({ id: ID, key: KEY });
    // Opened again later, from the bookmark: paired, not fresh.
    const again = page(() => ({ body: {} }), "", JSON.stringify({ id: ID, key: KEY }));
    expect(again.api.paired()).toBe(true);
    expect(again.api.fresh()).toBe(false);
  });

  it("names the phone as it pairs, and connect pairs then opens the stream", async () => {
    expect(
      deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1"),
    ).toBe("iPhone · Safari");
    expect(deviceName("Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile Safari/537.36")).toBe(
      "Android · Chrome",
    );
    const hello = { type: "hello", seq: 1, lang: "ko", lines: [], waiting: [] };
    const { shown, root } = page(() => ({ body: hello }), `#${ID}.${KEY}`);
    // The stream says another window took the page: connect stops there.
    const replaced = { type: "bye", seq: 2, why: "replaced" };
    const ran = desk(() => ({ body: hello }), [[hello, replaced]]);
    const listening = createApi({
      fetch: ran.fetch,
      storage: new Memory(),
      location: { hash: `#${ID}.${KEY}`, pathname: "/" },
      history: { replaceState: () => {} },
      now: () => 1_765_533_600_000,
    });
    await connect(listening, shown, "iPhone · Safari", async () => {});
    expect(ran.asked.map((a) => a.path)).toEqual(["/api/pair", "/api/events"]);
    expect(ran.asked[0]?.body.name).toBe("iPhone · Safari");
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      "이 페이지가 다른 창에서 열렸습니다.",
    );
  });
});

describe("talking to Eris", () => {
  it("sends a typed line sealed; her streamed answer shows under it and is read aloud", async () => {
    const { shown, root, asked, spoken } = page(
      () => ({ body: { turn: "t1" } }),
      "",
      JSON.stringify({ id: ID, key: KEY }),
    );
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    const field = root.querySelector("textarea") as HTMLTextAreaElement;
    field.value = "What's on today?";
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(asked).toEqual([
      { path: "/api/say", body: { t: 1_765_533_600_000, text: "What's on today?" } },
    ]);
    shown.heard({ type: "turn", seq: 2, turn: "t1", kind: "started" });
    expect(root.querySelector(".desk-star")?.hasAttribute("hidden")).toBe(false);
    shown.heard({ type: "turn", seq: 3, turn: "t1", kind: "delta", text: "Two meetings" });
    shown.heard({ type: "turn", seq: 4, turn: "t1", kind: "delta", text: " and a call." });
    shown.heard({ type: "turn", seq: 5, turn: "t1", kind: "completed" });
    const lines = [...root.querySelectorAll(".phone-thread li")].map((li) => [
      li.getAttribute("data-who"),
      li.textContent,
    ]);
    expect(lines).toEqual([
      ["me", "What's on today?"],
      ["eris", "Two meetings and a call."],
    ]);
    expect(spoken.at(-1)).toBe("Two meetings and a call.");
    expect(root.querySelector(".desk-star")?.hasAttribute("hidden")).toBe(true);
  });

  it("lists what waits on the person, with the hint to answer Eris in words", () => {
    const { shown, root } = page(() => ({ body: {} }), "", JSON.stringify({ id: ID, key: KEY }));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    const callout = root.querySelector(".phone-waiting") as HTMLElement;
    expect(callout.hidden).toBe(true);
    shown.heard({
      type: "waiting",
      seq: 2,
      items: [
        { id: "prompt:1", kind: "prompt", who: "agent:eris", what: "fs:write", target: "~/notes" },
        { id: "held:2", kind: "held", who: "morning", what: "mail.send" },
      ],
    });
    expect(callout.hidden).toBe(false);
    const rows = [...callout.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Eris");
    expect(rows[0]).toContain("fs:write · ~/notes");
    expect(callout.textContent).toContain("Answer Eris in words");
  });

  it("a phone the desk no longer knows forgets its key and says how to pair again", async () => {
    const { shown, root, storage } = page(
      () => ({ status: 401, body: {} }),
      "",
      JSON.stringify({ id: ID, key: "A".repeat(43) }),
    );
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    (root.querySelector("textarea") as HTMLTextAreaElement).value = "hello";
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(storage.getItem("endue.phone")).toBeNull();
    expect(root.querySelector("form")?.hidden).toBe(true);
    expect(root.querySelector(".desk-empty")?.textContent).toContain("not paired");
  });

  it("a clock far off the desk's is told the desk's time and sent once more", async () => {
    let first = true;
    const { api, asked } = page(
      () => {
        if (first) {
          first = false;
          return { status: 409, body: { error: "clock", now: 1_765_533_900_000 } };
        }
        return { body: { turn: "t2" } };
      },
      "",
      JSON.stringify({ id: ID, key: KEY }),
    );
    expect(await api.tell("again")).toEqual({ turn: "t2" });
    expect(asked.map((a) => a.body.t)).toEqual([1_765_533_600_000, 1_765_533_900_000]);
  });
});
