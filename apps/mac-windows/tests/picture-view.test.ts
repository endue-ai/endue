// @vitest-environment jsdom
// The picture page (ui/index.html + ui/picture-view.js): the picture fills the page in place of the
// cards, names its window, a press lifts it, the strip opens the list, and a closed window is said.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { createPictureView } from "../ui/picture-view.js";
import { label } from "../ui/view.js";
import type { MacWindow } from "../ui/windows.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const done: string[] = [];
let view: ReturnType<typeof createPictureView>;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const notes = { window: 9, app: "Notes", title: "Plan" };
const window: MacWindow = {
  id: 9,
  pid: 9,
  app: "Notes",
  title: "Plan",
  bounds: { x: 0, y: 0, width: 800, height: 600 },
  layer: 0,
  onScreen: false,
};

beforeEach(() => {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  done.length = 0;
  label(document, say);
  view = createPictureView(
    document,
    { lift: () => done.push("lift"), list: () => done.push("list") },
    say,
  );
});

it("is the page's mode, and names the window it shows", () => {
  expect(document.body.dataset.mode).toBe("picture");
  view.show(notes, window);
  const name = say("picture.name", { app: "Notes", title: "Plan" });
  expect($("picture-name").textContent).toBe(name);
  expect($("picture").getAttribute("aria-label")).toBe(say("picture.press", { name }));
  expect($("picture").dataset.away).toBe("true");
  expect(document.title).toBe(name);
  view.show({ ...notes, title: "" }, undefined);
  expect($("picture-name").textContent).toBe("Notes");
});

it("shows each new picture, and a press lifts the real window", () => {
  view.show(notes, undefined);
  view.shot("data:image/png;base64,AAA");
  const img = $("picture-img") as HTMLImageElement;
  expect(img.hidden).toBe(false);
  expect(img.getAttribute("src")).toBe("data:image/png;base64,AAA");
  expect($("picture-blank").hidden).toBe(true);
  $("picture").click();
  $("picture-list").click();
  expect(done).toEqual(["lift", "list"]);
});

it("a closed window can't be pressed, and the strip says so", () => {
  view.gone(true);
  expect(($("picture") as HTMLButtonElement).disabled).toBe(true);
  expect($("picture-hint").textContent).toBe(say("picture.gone"));
  view.gone(false);
  expect($("picture-hint").textContent).toBe(say("picture.hint"));
  view.status({ text: say("lift.gone", { app: "Notes" }), tone: "warning" });
  expect($("picture-status").querySelector(".desk-error-panel")?.textContent).toBe(
    say("lift.gone", { app: "Notes" }),
  );
});

it("the picture's box is its element's, with its size once it is known", () => {
  expect(view.box()).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  expect(view.strip()).toBe(0);
});
