// @vitest-environment jsdom
// How a phone pairs (ADR 0645): the QR code's id and key leave the address bar and pair once; the key
// the phone speaks with from then on is its own, so the code opens nothing afterwards. A lost answer,
// the code opened again, a code that ended and a phone paired before each end where the person
// expects.
import { afterEach, describe, expect, it } from "vitest";
import { deviceName, pairingOf } from "./api.js";
import { apiOf, FakeDesk, ID, KEY, Memory } from "./fake-desk";
import { connect, mountPhone } from "./phone.js";

const HASH = `#${ID}.${KEY}`;
const HELLO = { type: "hello", seq: 1, lang: "ko", lines: [], waiting: [] };
const OLD = { id: "AAAAAAAAAAA", key: `${"C".repeat(42)}A` };

/** A desk whose code waits, and that sends one stream, which another window then takes. */
function waiting() {
  const desk = new FakeDesk(() => ({ body: HELLO }));
  desk.code = { id: ID, key: KEY };
  desk.streams = [[HELLO, { type: "bye", seq: 2, why: "replaced" }]];
  return desk;
}

/** Run the page over `desk` until its stream ends: what its status said, and how long it waited. */
async function run(desk: FakeDesk, hash: string, storage = new Memory()) {
  const { api, replaced } = apiOf(desk, hash, storage);
  const root = document.createElement("main");
  document.body.append(root);
  const shown = mountPhone(root, { api, speech: null, storage, lang: "en-US" });
  const status = () => root.querySelector('[role="status"]')?.textContent;
  const waits: [number, string | null | undefined][] = [];
  await connect(api, shown, "iPhone · Safari", async (ms: number) => {
    waits.push([ms, status()]);
    if (waits.length > 20) throw new Error("never ends");
  });
  return { api, root, status, storage, replaced, waits, paths: desk.asked.map((a) => a.path) };
}

afterEach(() => document.body.replaceChildren());

describe("pairing from the QR code", () => {
  it("reads the fragment's id and key and nothing else", () => {
    expect(pairingOf(HASH)).toEqual({ id: ID, key: KEY });
    for (const no of ["", "#", `#${ID}`, `#${ID}.short`, `${HASH}x`, `#x.${KEY}`, undefined])
      expect(pairingOf(no)).toBeNull();
  });

  it("takes the code out of the address bar and keeps a key of the phone's own", () => {
    const { api, storage, replaced } = apiOf(waiting(), HASH);
    expect(api.paired()).toBe(true);
    expect(api.fresh()).toBe(true);
    expect(replaced).toEqual(["/"]);
    const kept = storage.pairing();
    expect(kept?.id).toBe(ID);
    expect(pairingOf(`#${ID}.${kept?.key}`)).not.toBeNull();
    expect([...storage.kept.values()].join()).not.toContain(KEY);
    // Another phone makes another.
    expect(apiOf(waiting(), HASH).storage.pairing()?.key).not.toBe(kept?.key);
    // Opened again later, from the bookmark: paired, not fresh.
    const again = apiOf(waiting(), "", storage);
    expect(again.api.paired()).toBe(true);
    expect(again.api.fresh()).toBe(false);
    expect(again.replaced).toEqual([]);
  });

  it("names the phone, pairs with the code once and speaks with its own key", async () => {
    expect(
      deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1"),
    ).toBe("iPhone · Safari");
    expect(deviceName("Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile Safari/537.36")).toBe(
      "Android · Chrome",
    );
    const desk = waiting();
    const { api, storage, status, paths } = await run(desk, HASH);
    expect(paths).toEqual(["/api/pair", "/api/events"]);
    const own = storage.pairing()?.key;
    expect(desk.asked[0]?.body).toMatchObject({ name: "iPhone · Safari", key: own });
    expect(own).not.toBe(KEY);
    expect(api.fresh()).toBe(false);
    expect(status()).toBe("이 페이지가 다른 창에서 열렸습니다.");
  });
});

describe("a pairing that does not go straight", () => {
  it("whose answer is lost leaves the phone paired", async () => {
    const desk = waiting();
    const fetch = desk.fetch;
    let lost = false;
    desk.fetch = async (path, init) => {
      const answer = await fetch(path, init);
      if (path !== "/api/pair" || lost) return answer;
      lost = true;
      throw new TypeError("network");
    };
    const { paths, waits, storage } = await run(desk, HASH);
    // The code is used: the phone finds that the desk knows its own key.
    expect(paths).toEqual(["/api/pair", "/api/hello", "/api/events"]);
    expect(waits).toHaveLength(1);
    expect(desk.phones.get(ID)).toBe(storage.pairing()?.key);
  });

  it("is tried again until the desk is reached, each time a little later", async () => {
    const desk = waiting();
    const fetch = desk.fetch;
    let down = 3;
    desk.fetch = async (path, init) => {
      if (down-- > 0) throw new TypeError("network");
      return fetch(path, init);
    };
    const { paths, waits } = await run(desk, HASH);
    expect(paths).toEqual(["/api/pair", "/api/events"]);
    expect(waits.map(([ms]) => ms)).toEqual([1000, 2000, 5000]);
    expect(new Set(waits.map(([, said]) => said)).size).toBe(1);
  });

  it("with the code opened again goes on with the key it has", async () => {
    const desk = waiting();
    const first = await run(desk, HASH);
    const own = first.storage.pairing();
    desk.asked.length = 0;
    desk.streams = [[HELLO, { type: "bye", seq: 2, why: "replaced" }]];
    const { paths, storage, replaced } = await run(desk, HASH, first.storage);
    expect(paths).toEqual(["/api/hello", "/api/events"]);
    expect(storage.pairing()).toEqual(own);
    expect(replaced).toEqual(["/"]);
  });

  it("with a code that ended says how to pair, and keeps no key", async () => {
    const desk = waiting();
    desk.code = null;
    const { api, storage, root, paths } = await run(desk, HASH);
    expect(paths).toEqual([]);
    expect(api.paired()).toBe(false);
    expect(storage.pairing()).toBeNull();
    expect(root.querySelector(".desk-empty")?.textContent).toContain("not paired");
  });

  it("with a code that ended leaves a phone paired before as it was", async () => {
    const desk = waiting();
    desk.code = null;
    desk.phones.set(OLD.id, OLD.key);
    const storage = new Memory();
    storage.setItem("endue.phone", JSON.stringify(OLD));
    const { api, paths } = await run(desk, HASH, storage);
    expect(paths).toEqual(["/api/hello", "/api/events"]);
    expect(storage.pairing()).toEqual(OLD);
    expect(api.paired()).toBe(true);
  });

  it("holds a line typed meanwhile, and does not take the phone for one the desk forgot", async () => {
    const desk = waiting();
    const { api, storage } = apiOf(desk, HASH);
    const own = storage.pairing();
    await expect(api.tell("too soon")).rejects.toThrow("not paired yet");
    expect(desk.asked).toEqual([]);
    expect(storage.pairing()).toEqual(own);
    await api.pair("iPhone · Safari");
    await api.tell("now");
    expect(desk.asked.map((a) => a.path)).toEqual(["/api/pair", "/api/say"]);
  });
});
