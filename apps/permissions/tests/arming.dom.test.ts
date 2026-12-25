// @vitest-environment jsdom
// The question takes no keys typed in the moment it opens (PG-01g, ADR 0335): a person typing in an
// app when a card comes up must not answer it with the next key. For a short arming delay Space,
// Enter and Escape answer nothing and the focus stays on the safe answer; a key pressed then stays
// swallowed until it is released; after the delay the keys answer; a pointer press answers at once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ARM_MS } from "../ui/arming.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));

const model = {
  promptId: "p-1",
  title: "Shop wants to connect",
  caller: {
    kind: "app",
    id: "endue.database",
    face: { icon: "database", hue: "slate", letters: "D" },
  },
  permission: "db:connect",
  scope: "db.example:5432",
  reason: "To run SQL on Shop",
  waiting: 0,
  recommended: true,
};

/** The view of the case before: its listeners stay on the document, so its card is put away. */
let last: { prompt(model: null): void } | undefined;

function opened(recommended = true) {
  let clock = 1000;
  const answers: string[] = [];
  const keys: string[] = [];
  const view = createView(
    document,
    {
      revoke: () => {},
      allow: () => {},
      answer: (choice: string) => void answers.push(choice),
      key: (key: string) => {
        keys.push(key);
        if (key !== "Escape") return false;
        answers.push("refuse");
        return true;
      },
      close: () => {},
      dismiss: () => {},
    } as never,
    say,
    {
      now: () => clock,
      setTimer: (fn: () => void, ms: number) => void timers.push({ at: clock + ms, fn }),
    },
  );
  const timers: Array<{ at: number; fn: () => void }> = [];
  view.prompt({ ...model, recommended } as never);
  last = view;
  const later = (ms: number) => {
    clock += ms;
    for (const timer of timers.splice(0)) if (timer.at <= clock) timer.fn();
  };
  return { view, answers, keys, later };
}

const focused = () => (document.activeElement as HTMLElement | null)?.textContent;
/** A key as a hand types it: down, then up; Enter and Space on a button press it as a browser does. */
function type(key: string) {
  const target = (document.activeElement ?? document.body) as HTMLElement;
  const down = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  target.dispatchEvent(down);
  if (key === "Enter" && !down.defaultPrevented && target instanceof HTMLButtonElement)
    target.click();
  const up = new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true });
  target.dispatchEvent(up);
  if (key === " " && !up.defaultPrevented && target instanceof HTMLButtonElement) target.click();
}

describe("the question's arming delay (PG-01g)", () => {
  beforeEach(() => {
    last?.prompt(null);
    document.body.innerHTML = body;
    label(document, say);
  });

  it("keys typed in the moment the question opens answer nothing", () => {
    const t = opened();
    expect(focused()).toBe("Don't allow");
    for (const key of [" ", "Enter", "Escape", "a"]) type(key);
    expect(t.answers).toEqual([]);
    expect(focused()).toBe("Don't allow");
    expect(document.getElementById("prompt")?.hasAttribute("data-armed")).toBe(false);

    t.later(ARM_MS);
    expect(document.getElementById("prompt")?.hasAttribute("data-armed")).toBe(true);
    type("Enter");
    expect(t.answers).toEqual(["refuse"]);
  });

  it("a key pressed in the delay stays swallowed until it is released", () => {
    const t = opened();
    const button = document.activeElement as HTMLElement;
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
    );
    t.later(ARM_MS);
    const up = new KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true });
    button.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    if (!up.defaultPrevented) button.click();
    expect(t.answers).toEqual([]);
  });

  it("a pointer press answers at once", () => {
    const t = opened();
    const allow = document.querySelector<HTMLButtonElement>("#prompt [data-answer=always]");
    allow?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(t.answers).toEqual(["always"]);
  });

  it("offers two answers, Allow marked recommended and Don't allow, and leaves refusal focused", () => {
    const t = opened(true);
    const shown = () =>
      [...document.querySelectorAll<HTMLButtonElement>("#prompt button")].filter(
        (choice) => !choice.hidden,
      );
    const choices = shown();
    expect(choices.map((choice) => choice.dataset.answer)).toEqual(["always", "refuse"]);
    expect(choices.map((choice) => choice.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Allow Recommended",
      "Don't allow",
    ]);
    expect(document.querySelector("#prompt [data-answer=once]")).toBeNull();
    expect(choices[0]?.classList.contains("desk-btn-primary")).toBe(true);
    // Allow lasts, so every card says where it is taken back (ADR 0917).
    const note = document.getElementById("prompt-revoke");
    expect(note?.hidden).toBe(false);
    expect(note?.textContent).toBe("It stays allowed until you revoke it in Permissions.");
    expect(focused()).toBe("Don't allow");
    choices[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(t.answers).toEqual(["always"]);

    // A broad request is never nudged: the same two answers, Allow plain and not recommended.
    t.view.prompt({ ...model, promptId: "p-2", recommended: false } as never);
    expect(shown().map((choice) => choice.dataset.answer)).toEqual(["always", "refuse"]);
    expect(choices[0]?.classList.contains("desk-btn-primary")).toBe(false);
    expect(choices[0]?.querySelector<HTMLElement>(".recommended")?.hidden).toBe(true);
    expect(note?.hidden).toBe(false);
    expect(focused()).toBe("Don't allow");
  });

  it("offers an agent's call two answers: Allow, recommended, and Deny, focused (ADR 0941)", () => {
    const t = opened();
    const card = {
      kind: "approval",
      approvalId: "a-1",
      title: "Agent eris wants to run a program",
      caller: {
        id: "agent:eris",
        name: "Eris",
        kind: "Agent",
        face: { hue: "eris", letters: "E" },
      },
      action: "Run a program",
      target: "git push",
      preview: null,
      size: "",
      lasts: "Allow lasts: it no longer asks before this (Run programs: git).",
      waiting: 0,
      same: [],
    };
    t.view.approval(card as never);
    const shown = () =>
      [...document.querySelectorAll<HTMLButtonElement>("#approval button:not([hidden])")].map(
        (choice) => choice.textContent?.replace(/\s+/g, " ").trim(),
      );
    expect(shown()).toEqual(["Allow Recommended", "Deny"]);
    expect(document.querySelector("#approval [data-answer=allow]")?.classList).toContain(
      "desk-btn-primary",
    );
    expect(document.getElementById("approval-lasts")?.textContent).toBe(card.lasts);
    expect(document.querySelector("#approval .actions")?.textContent).not.toMatch(
      /Always allow|Allow once|this conversation/,
    );
    expect(focused()).toBe("Deny");
    // A call asked every time: still the one Allow, and the line says it covers this call only.
    const once = "This is asked every time: Allow covers this call only.";
    t.view.approval({ ...card, approvalId: "a-2", lasts: once } as never);
    expect(shown()).toEqual(["Allow Recommended", "Deny"]);
    expect(document.getElementById("approval-lasts")?.textContent).toBe(once);
    t.view.approval(null);
  });

  it("lists why a command line waits under it, and leaves the list off the next card (ADR 0892)", () => {
    const t = opened();
    const card = {
      kind: "approval",
      approvalId: "a-1",
      title: "Eris wants to run a command in ~/src/shop",
      caller: {
        id: "agent:eris",
        name: "Eris",
        kind: "Agent",
        face: { hue: "eris", letters: "E" },
      },
      action: "Run a program",
      target: "npm",
      preview: { kind: "command", lines: [{ text: "npm ci", change: "same" }], truncated: false },
      size: "",
      notes: ["It connects to registry.npmjs.org.", "Why: <b>To build it.</b>"],
      lasts: "",
      waiting: 0,
      same: [],
    };
    t.view.approval(card as never);
    const notes = document.getElementById("approval-notes");
    expect(notes?.hidden).toBe(false);
    expect([...(notes?.children ?? [])].map((note) => note.textContent)).toEqual(card.notes);
    expect(document.getElementById("approval-preview")?.dataset.kind).toBe("command");
    t.view.approval({ ...card, approvalId: "a-2", notes: [], preview: null } as never);
    expect([notes?.hidden, notes?.childElementCount]).toEqual([true, 0]);
    t.view.approval(null);
  });

  it("explains what each answer permits for an agent's write scope", () => {
    const t = opened();
    t.view.prompt({
      ...model,
      promptId: "p-agent",
      caller: { kind: "Agent", id: "agent:eris", face: { hue: "eris", letters: "E" } },
      permissionKind: "fs:write",
    } as never);
    const effects = document.getElementById("prompt-effects");
    expect(effects?.hidden).toBe(false);
    expect(effects?.textContent).toMatch(/^Allow permits reversible writes.*until.*revoke/i);
    expect(effects?.textContent).not.toMatch(/once|session/i);
    expect(effects?.textContent).toMatch(/non-reversible writes still ask/i);
  });

  it("a click a key makes in the delay answers nothing", () => {
    const t = opened();
    const refuse = document.querySelector<HTMLButtonElement>("#prompt [data-answer=refuse]");
    refuse?.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
    );
    refuse?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    expect(t.answers).toEqual([]);
  });
});
