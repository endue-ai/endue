// What the page of an app Eris makes keeps, and under which key (ADR 0807): a name in Korean is a
// key of its own, a name in Latin letters the key it always was, and what a page made before kept a
// Korean name under is read until something is saved.
import { describe, expect, it } from "vitest";
import { DESK_OBJECT } from "./page";
import { TOGETHER_SCRIPT } from "./page-together";

type Desk = {
  load(name: string, fallback?: unknown): Promise<unknown>;
  save(name: string, value: unknown): Promise<void>;
  keyOf(name: string): string;
  connect(ctx: unknown): void;
};
/** specs/bridge/v0: a store key. */
const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** A page over a store that already holds `store`. */
function page(store: Record<string, unknown> = {}) {
  const win: { desk?: Desk } = {};
  new Function("window", DESK_OBJECT.replace(/<\/?script>/g, ""))(win);
  const call = async (method: string, { key, value }: { key: string; value?: unknown }) => {
    if (method === "store.set") store[key] = value;
    return method === "store.get" ? { value: store[key] } : {};
  };
  const desk = win.desk as Desk;
  desk.connect({ appId: "local.todo", bridge: { call } });
  return { desk, store };
}

describe("what a made app's page keeps", () => {
  it("keeps two names in Korean apart", async () => {
    const { desk, store } = page();
    await desk.save("할 일", ["우유"]);
    await desk.save("장보기", ["달걀"]);
    expect(await desk.load("할 일", [])).toEqual(["우유"]);
    expect(await desk.load("장보기", [])).toEqual(["달걀"]);
    expect(Object.keys(store)).toHaveLength(2);
    for (const key of Object.keys(store)) expect(key).toMatch(KEY);
  });

  it("keeps a name in Latin letters under the key it always had", () => {
    const { keyOf } = page().desk;
    expect(["items", "My List", "a/b", "_x", ""].map(keyOf)).toEqual([
      "items",
      "my-list",
      "a-b",
      "x",
      "data",
    ]);
    for (const name of ["할 일", "목록 v2", "목록 v3", "日記", "café", "😀", "가".repeat(200)])
      expect(keyOf(name)).toMatch(KEY);
    expect(keyOf("목록 v2")).not.toBe(keyOf("목록 v3"));
    // One name, however its letters are put together.
    expect(keyOf("할 일".normalize("NFD"))).toBe(keyOf("할 일"));
  });

  it("reads what the page made before kept, until it saves", async () => {
    const { desk, store } = page({ data: ["우유"] });
    expect(await desk.load("할 일", [])).toEqual(["우유"]);
    await desk.save("할 일", []);
    expect(await desk.load("할 일", ["none"])).toEqual([]);
    expect(store.data).toEqual(["우유"]);
  });

  it("leaves alone a key the page itself names", async () => {
    const { desk } = page({ data: { theme: "dark" } });
    await desk.load("data");
    expect(await desk.load("할 일", [])).toEqual([]);
  });

  it("is told of a friend's change under the key the page itself uses", () => {
    expect(TOGETHER_SCRIPT).toContain("desk.keyOf ||");
  });
});
