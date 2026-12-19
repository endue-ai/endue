// @vitest-environment jsdom
// Agents and Local agents are a pair: each opens the other from a quiet button in its header,
// through desk.apps.open as the launcher does (#1763).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createView } from "../ui/view.js";
import "./english";
import { mount, say } from "./harness";

const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

/** The app on the page's DOM view, as main.js mounts it; desk.apps.open answered by `opens`. */
async function wired(opens?: (args: unknown) => unknown) {
  const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? "";
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  let actions: Record<string, (...args: unknown[]) => unknown> = {};
  const view = createView(document, (action, ...args) => actions[action]?.(...args));
  const opened: unknown[] = [];
  const m = await mount({
    also: view,
    commands: {
      "desk.apps.open": (args) => {
        opened.push(args);
        return opens?.(args);
      },
    },
  });
  actions = m.actions;
  return { ...m, opened };
}

/** The header's button named `name`, which must be there and shown. */
function headerButton(name: string) {
  const buttons = [
    ...document.querySelectorAll<HTMLButtonElement>("header .desk-header-actions button"),
  ];
  const button = buttons.find((b) => b.textContent?.trim() === name);
  if (!button) throw new Error(`no header button named ${name}`);
  expect(button.hidden).toBe(false);
  return button;
}

const shown = () =>
  [...document.querySelectorAll<HTMLElement>("main > .view:not([hidden])")].map((v) => v.id);

describe("the pair's button", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("opens Agents from the header", async () => {
    const m = await wired();
    const button = headerButton("Open Agents");
    expect(button.classList.contains("desk-btn")).toBe(true);
    expect(button.classList.contains("desk-btn-quiet")).toBe(true);
    button.click();
    await m.settle();
    expect(m.opened).toEqual([{ app: "endue.agents" }]);
    expect(m.host.ran.filter((r) => r.name === "desk.apps.open")).toHaveLength(1);
    expect(m.view.said).toEqual([]);
    expect(say("pair.open")).toBe("Open Agents");
  });

  it("says why Agents did not open", async () => {
    const m = await wired(() => {
      throw new Error("Agents is not installed");
    });
    m.app.show("board");
    await m.settle();
    expect(shown()).toEqual(["view-board"]);
    headerButton("Open Agents").click();
    await m.settle();
    expect(m.opened).toHaveLength(1);
    const status = document.getElementById("status")?.textContent ?? "";
    expect(status).toContain(say("fault.pairFailed", { why: "" }).trim());
    expect(status).toContain("Agents is not installed");
    // The view shown stays.
    expect(shown()).toEqual(["view-board"]);
  });
});
