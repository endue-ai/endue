// @vitest-environment jsdom
// The Views app speaks the desk's language and follows a change of it while a view is open: the
// state lines of its components, a proposed view's bar and its buttons, with what was typed kept.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { View } from "../../../packages/bridge/src/index";
import { createScreen } from "../ui/render.js";
import { mount } from "./harness";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const week: View = {
  id: "test.week",
  version: "0.1.0",
  title: "Week",
  layout: {
    type: "tabs",
    children: [
      { type: "calendar", binding: { kinds: ["event"] } },
      { type: "list", title: "Tasks", binding: { kinds: ["task"], sources: ["$tasks"] } },
    ],
  },
  requires: { tasks: { kinds: ["task"], title: "Tasks" } },
};

// The desk's elements are not loaded here: the menu is the one the screen calls.
customElements.define(
  "desk-menu",
  class extends HTMLElement {
    open = false;
    show() {}
    close() {}
  },
);

it("words the open view's states and its preview bar again when the language changes, keeping what was typed", async () => {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  const m = await mount({
    language: "ko",
    views: [week],
    handlers: { "connector.list": () => ({ connectors: [] }) },
    screen: (engine, preview, t) => createScreen(document, engine, preview, t),
  });
  const text = (selector: string) => document.querySelector(selector)?.textContent;
  const say = sayIn("ko");

  await m.open({ id: "test.week" });
  expect(text(".status")).toBe(say("later.calendar"));
  expect(document.querySelector('[role="tablist"] button')?.textContent).toBe(say("tab", { n: 1 }));

  // A proposed view over it: the bar's field, typed in.
  const answer = m.host.invoke("desk.views.preview", {
    view: { ...week, id: "eris.week" },
    note: "Mine",
  });
  await m.settle();
  const field = document.querySelector(".correction") as HTMLElement & { value?: string };
  expect(field.getAttribute("placeholder")).toBe(say("preview.example"));
  field.value = "Make it wider";
  const bar = document.querySelector(".preview-bar") as HTMLElement;

  m.host.language("de");
  await m.settle();
  const de = sayIn("de");
  expect(text(".status")).toBe(de("later.calendar"));
  expect(document.querySelector('[role="tablist"] button')?.textContent).toBe(de("tab", { n: 1 }));
  expect(document.querySelector(".preview-bar")).toBe(bar);
  expect(field.value).toBe("Make it wider");
  expect(field.getAttribute("placeholder")).toBe(de("preview.example"));
  expect(bar.getAttribute("aria-label")).toBe(de("preview"));
  expect(bar.querySelector('[data-choice="retry"]')?.textContent).toBe(de("preview.retry"));
  expect(bar.querySelector(".note")?.textContent).toBe("Mine");
  expect(document.getElementById("actions")?.getAttribute("label")).toBe(de("menu.label"));
  m.preview.choose("discard");
  await answer;
});
