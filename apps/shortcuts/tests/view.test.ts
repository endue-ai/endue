// @vitest-environment jsdom
// The rows of the Shortcuts page: what a chosen shortcut stands in for is picked in one select, and
// what it does to that setting in a second one that is there only once a setting is picked. Every
// option is worded in every language, and a shortcut's own name stays text.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";
import { CONTROLS, DOES, type Row } from "../ui/shortcuts.js";
import { createView, label } from "../ui/view.js";
import { say, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const row = (more: Partial<Row> = {}): Row => ({
  id: "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9",
  name: "<b>영화 모드</b>",
  on: true,
  tier: "ask",
  phrases: [],
  ...more,
});

const heard: unknown[][] = [];
const on = {
  choose: () => {},
  tier: (...args: unknown[]) => heard.push(["tier", ...args]),
  phrases: () => {},
  try: () => {},
  refresh: () => {},
  standsIn: (...args: unknown[]) => heard.push(["standsIn", ...args]),
};

beforeEach(() => {
  heard.length = 0;
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
});

/** The select under the visible label `words`. */
const field = (words: string) => {
  const labels = [...document.querySelectorAll("label.desk-form-field")];
  const found = labels.find((node) => node.querySelector("span")?.textContent === words);
  return found?.querySelector("select") as HTMLSelectElement | null | undefined;
};

const pick = (select: HTMLSelectElement | null | undefined, value: string) => {
  if (!select) throw new Error("the select is not there");
  select.value = value;
  select.dispatchEvent(new Event("change"));
};

it("a chosen shortcut offers every setting, and what it does once one is picked", () => {
  const view = createView(document, on, say);
  view.rows([row()]);
  const control = field("Stands in for");
  expect([...(control?.options ?? [])].map((o) => o.value)).toEqual(["", ...CONTROLS]);
  expect(control?.value).toBe("");
  expect(field("What it does")).toBeUndefined();
  pick(control, "low-power");
  expect(heard).toEqual([["standsIn", row().id, "low-power", "on"]]);

  view.rows([row({ control: "low-power", does: "off" })]);
  expect(field("Stands in for")?.value).toBe("low-power");
  const does = field("What it does");
  expect([...(does?.options ?? [])].map((o) => o.value)).toEqual([...DOES]);
  expect(does?.value).toBe("off");
  pick(does, "input");
  expect(heard.at(-1)).toEqual(["standsIn", row().id, "low-power", "input"]);
  // Another setting keeps what it does; none takes the link away.
  pick(field("Stands in for"), "focus");
  expect(heard.at(-1)).toEqual(["standsIn", row().id, "focus", "off"]);
  pick(field("Stands in for"), "");
  expect(heard.at(-1)).toEqual(["standsIn", row().id, "", "off"]);
  pick(field("When Eris runs it"), "now");
  expect(heard.at(-1)).toEqual(["tier", row().id, "now"]);
});

it("one that is not chosen has no fields, and a name is never markup", () => {
  const view = createView(document, on, say);
  view.rows([row({ on: false, control: "focus", does: "on" })]);
  expect(document.querySelectorAll("select")).toHaveLength(0);
  expect(document.querySelector("#shortcuts b")).toBeNull();
  expect(document.querySelector(".desk-list-title")?.textContent).toBe("<b>영화 모드</b>");
});

it("every option has its own words in every language", () => {
  for (const language of LANGUAGES) {
    const t = sayIn(language);
    label(document, t);
    createView(document, on, t).rows([row({ control: "true-tone", does: "on" })]);
    for (const select of document.querySelectorAll("select")) {
      const words = [...select.options].map((option) => option.textContent ?? "");
      expect(new Set(words).size, `${language}: ${words}`).toBe(words.length);
      for (const said of words) expect(said, language).not.toMatch(/^$|^(control|does|tier)\./);
    }
  }
});
