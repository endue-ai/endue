// @vitest-environment jsdom
// Scene 6's search (find.js): files and folders found on this computer connect to Eris beside the
// usual sources, a second press takes one back, and a computer without the index says so.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { finder } from "../ui/find.js";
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
