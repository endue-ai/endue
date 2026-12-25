// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { all, render } from "./render.js";
import { desktop, notebook } from "./reports.js";

const catalog = (language: string): Record<string, string> =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8"));
const [en, ko] = [catalog("en"), catalog("ko")];
const blanks = (text = "") => (text.match(/\{\w+\}/g) ?? []).sort();

it("has the same messages in both languages, with the same blanks to fill", () => {
  expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());
  for (const [key, text] of Object.entries(en)) expect(blanks(ko[key]), key).toEqual(blanks(text));
});

const writer = { "field-notes": "p320\ncFinder\nf12\naw\ntREG\np512\ncTerminal\nf3\nau\ntREG\n" };
const cases = {
  notebook,
  desktop,
  "a drive that is written to, and no router": { ...notebook, services: "", files: writer },
  "a Mac that tells nothing": {},
};

it.each(Object.entries(cases))("has every message it shows for %s", async (_, reports) => {
  const missing = new Set<string>();
  const t = (key: string, params: Record<string, unknown> = {}) => {
    const text = en[key];
    if (text === undefined || blanks(text).some((blank) => !(blank.slice(1, -1) in params)))
      missing.add(key);
    return key;
  };
  const page = await render(reports, { t });
  for (const { dataset } of all("#scene [data-spot]")) {
    all("#scene [data-spot]")
      .find((button) => button.dataset.spot === dataset.spot)
      ?.click();
  }
  // Open every branch of the list: an item that opens shows the next ones.
  const opened = new Set<string | undefined>(["computer"]);
  for (let next = true as boolean; next; ) {
    const item = all("#hierarchy [role=treeitem]").find((row) => !opened.has(row.dataset.id));
    next = Boolean(item);
    opened.add(item?.dataset.id);
    item?.click();
    if (item?.getAttribute("aria-expanded") === "true") item.click();
  }
  expect(opened.size).toBeGreaterThan(7);
  expect([...missing]).toEqual([]);
  page.dispose();
});
