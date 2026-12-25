// @vitest-environment jsdom
// What a page does while its app is used together (ADR 0964), run as the desk runs it: the script
// after a `desk` object, in a window whose parent is the desk.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DESK_OBJECT, pageOf } from "./page";
import { TOGETHER_SCRIPT, withTogether } from "./page-together";

type Change = { by?: string; touched: Array<number | string> };
type Desk = {
  load(name: string, fallback?: unknown): Promise<unknown>;
  watch(name: string, handler: (value: unknown, change: Change) => unknown): () => void;
  light(element: Element | null, by?: string, isNew?: boolean): void;
};
const js = TOGETHER_SCRIPT.replace(/<\/?script>/g, "");
const said: unknown[] = [];
const settle = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((done) => setTimeout(done, 0));
};
const hears: Array<[string, EventListener, unknown]> = [];
let desk: Desk;

beforeEach(() => {
  document.body.innerHTML = "<ul><li>우유</li></ul>";
  said.length = 0;
  vi.spyOn(window.parent, "postMessage").mockImplementation((message) => void said.push(message));
  desk = { load: async (_, fallback) => fallback } as Desk;
  const add = window.addEventListener.bind(window);
  const spy = vi
    .spyOn(window, "addEventListener")
    .mockImplementation((type: string, listener: unknown, how?: unknown) => {
      hears.push([type, listener as EventListener, how]);
      add(type, listener as EventListener, how as boolean);
    });
  new Function("window", "reportError", js)(Object.assign(window, { desk }), (why: unknown) =>
    said.push(String(why)),
  );
  spy.mockRestore();
});
afterEach(() => {
  for (const [type, listener, how] of hears.splice(0))
    window.removeEventListener(type, listener, how as boolean);
  vi.restoreAllMocks();
});

const told = (data: unknown, source: unknown = window.parent) =>
  window.dispatchEvent(new MessageEvent("message", { data, source: source as Window }));
const stored = (n: number, value: unknown, more: object = {}) =>
  told({ type: "desk:stored", n, key: "items", value, touched: [0], ...more });

it("draws what a friend changed, then says which state it has", async () => {
  const drawn: unknown[] = [];
  const off = desk.watch("Items", (value, change) => drawn.push([value, change, said.length]));
  stored(3, ["우유"], { by: "민지" });
  await settle();
  expect(drawn).toEqual([[["우유"], { by: "민지", touched: [0] }, 0]]);
  expect(said).toEqual([{ type: "desk:seen", n: 3 }]);
  off();
  stored(4, []);
  await settle();
  expect(drawn).toHaveLength(1);
});

it("draws one at a time, the newest of those that came meanwhile, and goes on after one that fails", async () => {
  const drawn: unknown[] = [];
  let finish = () => {};
  desk.watch("items", async (value) => {
    drawn.push(value);
    if (value === "one") await new Promise<void>((done) => (finish = done));
    if (value === "three") throw new Error("no such row");
  });
  stored(1, "one");
  await settle();
  stored(2, "two");
  stored(3, "three");
  await settle();
  expect(drawn).toEqual(["one"]);
  finish();
  await settle();
  expect(drawn).toEqual(["one", "three"]);
  stored(4, "four");
  await settle();
  expect(drawn.at(-1)).toBe("four");
  expect(said).toEqual([
    { type: "desk:seen", n: 1 },
    "Error: no such row",
    { type: "desk:seen", n: 3 },
    { type: "desk:seen", n: 4 },
  ]);
});

it("waits while a letter is being put together", async () => {
  const drawn: unknown[] = [];
  desk.watch("items", (value) => drawn.push(value));
  window.dispatchEvent(new Event("compositionstart"));
  stored(1, "귤");
  await settle();
  expect(drawn).toHaveLength(0);
  window.dispatchEvent(new Event("compositionend"));
  await settle();
  expect([drawn, said]).toEqual([["귤"], [{ type: "desk:seen", n: 1 }]]);
});

it("hears only the desk, and leaves alone a key the page does not use", async () => {
  const drawn: unknown[] = [];
  desk.watch("items", (value) => drawn.push(value));
  told({ type: "desk:stored", n: 1, key: "items", value: "x" }, null);
  told({ type: "desk:stored", n: 2, key: "other", value: "x" });
  told(null);
  await settle();
  expect([drawn, said]).toEqual([[], []]);
});

it("says who uses it, over the page or where the page has a place for it", () => {
  const line = () => document.querySelector("[data-desk-together]");
  told({ type: "desk:together", line: "하늘 · 민지 함께 쓰는 중" });
  expect(document.body.firstElementChild).toBe(line());
  expect([line()?.className, line()?.textContent]).toEqual([
    "desk-together",
    "하늘 · 민지 함께 쓰는 중",
  ]);
  told({ type: "desk:together", line: "하늘 · 지민 함께 쓰는 중" });
  expect(document.querySelectorAll("[data-desk-together]")).toHaveLength(1);
  told({ type: "desk:together" });
  expect(line()).toBeNull();
  document.body.innerHTML = "<h1>목록</h1><small data-desk-together></small>";
  told({ type: "desk:together", line: "<b>하늘</b>" });
  expect(document.querySelector("small")?.textContent).toBe("<b>하늘</b>");
  // The page's own place for it is there for the next time.
  told({ type: "desk:together" });
  expect(document.querySelector("small")?.textContent).toBe("");
  told({ type: "desk:together", line: "하늘 · 민지" });
  expect(document.body.innerHTML).toBe(
    '<h1>목록</h1><small data-desk-together="">하늘 · 민지</small>',
  );
});

it("lights an element once and puts one name at its end", () => {
  const row = document.querySelector("li");
  desk.light(row, "민지", true);
  desk.light(row, "지민");
  expect(row?.className).toBe("desk-lit");
  expect([...(row?.querySelectorAll(".desk-by") ?? [])].map((b) => b.textContent)).toEqual([
    "지민",
  ]);
  const over = Object.assign(new Event("animationend"), { animationName: "desk-lit" });
  row?.dispatchEvent(over);
  expect(row?.className).toBe("");
  desk.light(null, "민지");
});

it("comes with every page, and into one made before", () => {
  const page = pageOf({ title: "목록", lang: "ko", html: "<ul></ul>" });
  expect(page.split(TOGETHER_SCRIPT)).toHaveLength(2);
  expect(withTogether(page)).toBe(page);
  const old = page.replace(`${TOGETHER_SCRIPT}\n`, "");
  expect(old).not.toBe(page);
  expect(withTogether(old)).toBe(page);
  expect(withTogether("<h1>no page of hers</h1>")).toBe("<h1>no page of hers</h1>");
  expect(DESK_OBJECT.endsWith("})();\n</script>")).toBe(true);
});
