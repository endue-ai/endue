// @vitest-environment jsdom
// The page (ui/index.html + ui/view.js): a card per window grouped by app, kept by window id so a
// new list keeps each card and its picture, the OS permission notes, and the problems.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { aspectOf, createView, label } from "../ui/view.js";
import type { Card, Group } from "../ui/windows.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const pressed: number[] = [];
const pinned: number[] = [];
const asked: string[] = [];
let view: ReturnType<typeof createView>;

beforeEach(() => {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  pressed.length = 0;
  pinned.length = 0;
  asked.length = 0;
  const actions = {
    press: (id: number) => pressed.push(id),
    pin: (id: number) => pinned.push(id),
    keep: () => asked.push("keep"),
    putBack: () => asked.push("putBack"),
    allow: () => asked.push("allow"),
    askOs: (permission: string) => asked.push(permission),
  };
  label(document, say);
  view = createView(document, actions, say);
});

const card = (id: number, app: string, title: string, away = false): Card => ({
  id,
  app,
  title,
  bounds: { x: 0, y: 0, width: 1200, height: 800 },
  away,
});
const groups = (): Group[] => [
  { key: "com.apple.mail", app: "Mail", cards: [card(7, "Mail", "Inbox"), card(8, "Mail", "")] },
  { key: "com.apple.notes", app: "Notes", cards: [card(9, "Notes", "Plan", true)] },
];
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>(".mw-card")];

it("draws a card per window under its app, and a press passes the window's id", () => {
  view.cards(groups(), new Map());
  const headers = [...document.querySelectorAll(".mw-group h2")].map((h) => h.textContent);
  expect(headers).toEqual(["Mail2", "Notes1"]);
  expect(buttons().map((b) => b.querySelector(".mw-title")?.textContent)).toEqual([
    "Inbox",
    say("card.untitled"),
    "Plan",
  ]);
  expect(buttons()[2]?.querySelector(".mw-meta")?.textContent).toBe(say("card.away"));
  buttons()[1]?.click();
  expect(pressed).toEqual([8]);
  expect((document.getElementById("empty") as HTMLElement).hidden).toBe(true);
});

it("beside each card, a button keeps its window on the desk", () => {
  view.cards(groups(), new Map());
  const pins = [...document.querySelectorAll<HTMLButtonElement>(".mw-pin")];
  expect(pins.map((b) => b.textContent)).toEqual([say("pin"), say("pin"), say("pin")]);
  expect(pins[2]?.getAttribute("aria-label")).toBe(
    say("pin.label", { title: "Plan", app: "Notes" }),
  );
  expect(pins[0]?.closest(".mw-card")).toBeNull();
  pins[2]?.click();
  expect(pinned).toEqual([9]);
  expect(pressed).toEqual([]);
});

it("keeps each card and its picture across lists", () => {
  view.cards(groups(), new Map());
  const first = buttons()[0];
  view.shot(7, "data:image/png;base64,AAA");
  view.cards(groups(), new Map([[7, "data:image/png;base64,AAA"]]));
  expect(buttons()[0]).toBe(first);
  const img = first?.querySelector("img") as HTMLImageElement;
  expect(img.hidden).toBe(false);
  expect(img.getAttribute("src")).toBe("data:image/png;base64,AAA");
  view.cards([groups()[1] as Group], new Map());
  expect(buttons().map((b) => b.dataset.window)).toEqual(["9"]);
});

it("an empty list says no other windows are open", () => {
  view.cards([], new Map());
  expect((document.getElementById("empty") as HTMLElement).hidden).toBe(false);
});

it("the OS notes and their buttons, and a refusal's Allow", () => {
  view.os({ screen: false, access: true });
  expect((document.getElementById("screen") as HTMLElement).hidden).toBe(false);
  expect((document.getElementById("access") as HTMLElement).hidden).toBe(true);
  (document.getElementById("screen-allow") as HTMLButtonElement).click();
  const problem = document.getElementById("problem") as HTMLElement;
  view.problem("denied", new StubError("permission_denied", "no grant covers the scope"));
  expect(problem.querySelector(".desk-error-title")?.textContent).toBe(say("problem.denied"));
  expect(problem.dataset.tone).toBe("attention");
  problem.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  view.problem("unsupported");
  expect(problem.dataset.tone).toBe("warning");
  expect(problem.querySelector("button")).toBeNull();
  view.problem(undefined);
  expect(problem.hidden).toBe(true);
  (document.getElementById("keep") as HTMLButtonElement).click();
  (document.getElementById("put-back") as HTMLButtonElement).click();
  expect(asked).toEqual(["screen-recording", "allow", "keep", "putBack"]);
});

it("a picture keeps the window's shape, never a sliver", () => {
  expect(aspectOf({ x: 0, y: 0, width: 1200, height: 800 })).toBe("1.500");
  expect(aspectOf({ x: 0, y: 0, width: 4000, height: 200 })).toBe("4.000");
  expect(aspectOf({ x: 0, y: 0, width: 200, height: 4000 })).toBe("0.500");
});
