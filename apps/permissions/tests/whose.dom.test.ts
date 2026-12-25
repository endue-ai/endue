// @vitest-environment jsdom
// Whose question it is (ADR 0944): the caller's mark stands beside the question's title and over their
// grants, and their kind and id stand in words with it, since a mark or a name alone proves nothing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { AppInfo } from "../../../packages/bridge/src/index";
import { grantList, promptModel } from "../ui/model.js";
import { createView } from "../ui/view.js";
import { appInfo } from "./harness";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));

const notes = appInfo("example.notes", "Notes", "ui");
const apps = [
  { ...notes, manifest: { ...notes.manifest, icon: "note" } },
  appInfo("example.git", "Git tools", "tool"),
] as AppInfo[];
const permission = { permission: "fs:read", paths: ["~/Notes/**"] } as const;
const asks = (caller: string, promptId = caller) =>
  promptModel({ promptId, caller, permission, duration: "always" } as never, apps, 0, say);
const byId = (id: string) => document.getElementById(id) as HTMLElement;
/** What a mark shows: its icon or its letters, and its colour. */
const marks = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(".desk-app-mark")].map((mark) => [
    mark.querySelector("svg")?.getAttribute("data-icon") ?? mark.textContent,
    mark.dataset.hue,
  ]);

let view: ReturnType<typeof createView>;

beforeEach(() => {
  document.body.innerHTML = body;
  view = createView(document, { key: () => false } as never, say);
});

describe("whose question it is", () => {
  it("is the caller's mark beside the title, one at a time, with their kind and id in words", () => {
    view.prompt(asks("example.notes"));
    const prompt = byId("prompt");
    expect(marks(prompt)).toEqual([["note", "amber"]]);
    expect(prompt.querySelector(".desk-app-mark")?.className).toContain("is-md");
    expect(byId("prompt-who").textContent).toBe("UI app · example.notes");
    // The next question in the same card is someone else's: an app with no icon has letters.
    view.prompt(asks("example.git"));
    expect(marks(prompt)).toEqual([["GT", undefined]]);
    view.prompt(asks("agent:eris"));
    expect(marks(prompt)).toEqual([["sparkle", "eris"]]);
    view.prompt(asks("desk"));
    expect(marks(prompt)).toEqual([["shield", undefined]]);
  });

  it("is read out: the title names the dialog, and who asks begins its description", () => {
    for (const [box, id] of [
      ["prompt", "prompt"],
      ["approval", "approval"],
    ] as const) {
      expect(byId(box).getAttribute("aria-labelledby")).toBe(`${id}-title`);
      expect(byId(box).getAttribute("aria-describedby")).toBe(`${id}-who ${id}-body`);
    }
  });

  it("stands over each caller's grants, and adds nothing to the heading's words", () => {
    const grant = { grantId: "g1", permission, duration: "always" };
    const held = ["example.notes", "agent:mira"].map((caller) => ({ caller, grant }));
    view.grants(grantList(held as never, apps, say));
    expect(marks(byId("grants-groups"))).toEqual([["note", "amber"]]);
    expect(marks(byId("agents-groups"))).toEqual([["user", undefined]]);
    const heading = byId("grants-groups").querySelector("h2");
    expect(heading?.textContent).toBe("Notes UI app · example.notes");
    expect(heading?.querySelector(".desk-app-mark")?.getAttribute("aria-hidden")).toBe("true");
  });
});
