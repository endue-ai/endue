// @vitest-environment jsdom
// Scene 6's search (find.js): files and folders found on this computer connect to Eris beside the
// usual sources, a second press takes one back, and a computer without the index says so.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { distance, finder, nearest, placeOf } from "../ui/find.js";
import { idMark, withIdMark } from "../ui/id-mark.js";
import { catalogWords, setWords } from "../ui/words.js";

// Under jsdom a module's URL is not a file's: read the catalog by its path.
const en = JSON.parse(
  readFileSync(join(import.meta.dirname, "../messages/en.json"), "utf8"),
) as Record<string, string>;
setWords(catalogWords(en, en), "en");

const hits = [
  { id: "h1", title: "Taxes 2026", kind: "file", detail: "~/Documents" },
  { id: "h2", title: "plan.pdf", kind: "file", detail: "~/Documents/Taxes 2026" },
  { id: "h3", title: "Notes", kind: "app" },
];

function scene(call: (method: string, params: unknown) => Promise<unknown>) {
  document.body.innerHTML =
    '<div id="root"><div id="frame"><div class="toolbar"></div></div></div>';
  const d = {
    ctx: { bridge: { call: vi.fn(call) } },
    state: { files: [] as Array<{ id: string }> },
    timeline: { time: 0 },
    move: vi.fn(),
  };
  const changed = vi.fn();
  const box = finder(d, changed);
  document.body.append(box);
  const input = box.querySelector("input") as HTMLInputElement;
  const type = async (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event("input"));
    await vi.advanceTimersByTimeAsync(300);
  };
  return { d, box, changed, type };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("finds files and folders on this computer and connects the ones picked", async () => {
  const { d, box, changed, type } = scene(async () => ({ hits }));
  await type("t");
  expect(d.ctx.bridge.call).not.toHaveBeenCalled();
  await type("tax");
  expect(d.ctx.bridge.call).toHaveBeenCalledWith("search.system", {
    query: "tax",
    scope: { permission: "search:system" },
  });
  const rows = [...box.querySelectorAll<HTMLButtonElement>(".found-item")];
  // Apps are not files: only the folder and the document show.
  expect(rows.map((row) => row.querySelector(".found-name")?.textContent)).toEqual([
    "Taxes 2026",
    "plan.pdf",
  ]);
  expect(rows[0]?.querySelector(".icon-folder")).not.toBeNull();
  expect(rows[1]?.querySelector(".icon-file")).not.toBeNull();
  rows[1]?.click();
  expect(rows[1]?.getAttribute("aria-pressed")).toBe("true");
  expect(rows[1]?.textContent).toContain("Connected");
  expect(d.state.files.map((f) => f.id)).toEqual(["h2"]);
  expect(document.querySelector('.toolbar [data-file="h2"]')).not.toBeNull();
  expect(changed).toHaveBeenCalledTimes(1);
  rows[1]?.click();
  expect(d.state.files).toEqual([]);
  expect(document.querySelector('.toolbar [data-file="h2"]')).toBeNull();
});

test("says when nothing is found, and when this computer has no search", async () => {
  const none = scene(async () => ({ hits: [] }));
  await none.type("zzz");
  expect(none.box.querySelector(".found-note")?.textContent).toBe(
    "Nothing found. Try another name.",
  );
  const off = scene(async () => {
    throw Error("unsupported");
  });
  await off.type("tax");
  expect(off.box.querySelector(".found-note")?.textContent).toBe(
    "Search isn't available on this computer.",
  );
});

test("endue ID is drawn with its hand-written ID mark wherever the sign-in names it", () => {
  const mark = idMark();
  expect(mark.textContent).toBe("endue ID");
  expect(mark.dataset.product).toBe("id");
  expect(mark.querySelector("svg.desk-product-mark")?.getAttribute("aria-hidden")).toBe("true");
  expect(mark.querySelector(".desk-product-word")?.textContent).toBe("ID");
  const parts = withIdMark("Sign in with endue ID");
  expect(parts).toHaveLength(1);
  const line = parts[0] as HTMLElement;
  expect(line.textContent).toBe("Sign in with endue ID");
  expect(line.childNodes[0]?.textContent).toBe("Sign in with ");
  expect((line.childNodes[1] as HTMLElement).classList.contains("endue-id")).toBe(true);
  expect(withIdMark("No name here")).toEqual(["No name here"]);
});

test("what a person keeps comes before what the system keeps, and the system's own only when nothing else was found", () => {
  const file = (id: string, detail: string) => ({ id, title: "README.md", kind: "file", detail });
  const system = file("s1", "/System/Library/Frameworks/Ruby.framework/README.md");
  const usr = file("s2", "/usr/share/doc/README.md");
  const buried = file("b1", "/Users/me/Library/Caches/pkg/README.md");
  const hidden = file("b2", "~/.config/tool/README.md");
  const modules = file("b3", "~/work/app/node_modules/x/README.md");
  const disk = file("d1", "/Volumes/Backup/README.md");
  const own = file("o1", "~/Documents/README.md");
  const home = file("o2", "/Users/me/work/README.md");
  expect([system, usr, buried, hidden, modules, disk, own, home].map(distance)).toEqual([
    3, 3, 2, 2, 2, 1, 0, 0,
  ]);
  // Nearest first, the index's own order kept within a distance, and no system file among them.
  expect(nearest([system, buried, disk, own, usr, home]).map((hit) => hit.id)).toEqual([
    "o1",
    "o2",
    "d1",
    "b1",
  ]);
  // Only the system has one: it shows, since nothing nearer does.
  expect(nearest([system, usr]).map((hit) => hit.id)).toEqual(["s1", "s2"]);
  // An app is no file; no hit, a hit with no place and more than fit.
  expect(nearest([{ id: "a", title: "Notes", kind: "app" }])).toEqual([]);
  expect(nearest([])).toEqual([]);
  expect(distance({})).toBe(1);
  const many = Array.from({ length: 9 }, (_, i) => file(`m${i}`, "~/Documents"));
  expect(nearest(many)).toHaveLength(5);
});

test("a found file's folder is read without its own name, the home as ~", () => {
  const at = (title: string, detail?: string) => placeOf({ title, detail });
  expect(at("plan.pdf", "/Users/me/Documents/Taxes 2026/plan.pdf")).toBe("~/Documents/Taxes 2026");
  expect(at("plan.pdf", "~/Documents/Taxes 2026")).toBe("~/Documents/Taxes 2026");
  expect(at("보고서.hwp", "/Users/me/문서/보고서.hwp")).toBe("~/문서");
  expect(at("Users", "/Users")).toBe("");
  expect(at("README.md", "/Users/me")).toBe("~");
  expect(at("README.md")).toBe("");
});

test("the results open as a list of their own and go when the search does, so nothing under them moves", async () => {
  const { box, type } = scene(async () => ({ hits }));
  const list = box.querySelector(".found") as HTMLElement;
  expect(list.hidden).toBe(true);
  expect(list.className).toContain("desk-popover");
  await type("tax");
  expect(list.hidden).toBe(false);
  // Each result is a row to press: its whole name, its folder after it, its state.
  const first = list.querySelector(".found-item") as HTMLElement;
  expect(first.className).toContain("desk-row");
  expect(first.querySelector(".found-place")?.textContent).toBe("~/Documents");
  expect(first.querySelector(".desk-badge")?.textContent).toBe("Connect");
  // Escape puts the results away and keeps what was typed; a shorter search empties them.
  const input = box.querySelector("input") as HTMLInputElement;
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(list.hidden).toBe(true);
  expect(input.value).toBe("tax");
  await type("tax");
  expect(list.hidden).toBe(false);
  await type("t");
  expect(list.hidden).toBe(true);
  expect(list.childElementCount).toBe(0);
});
