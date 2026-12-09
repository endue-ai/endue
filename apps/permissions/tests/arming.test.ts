// @vitest-environment jsdom
// Every new question waits again (ADR 0438, ADR 0335): once one prompt is armed, the next prompt
// that replaces it takes no key typed in its own first moment, so an Enter meant for the question
// before never answers the one after it. A pointer press still answers at once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARM_MS } from "../ui/arming.js";
import { createView } from "../ui/view.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));

const prompt = (promptId: string) => ({
  promptId,
  title: "Notes asks for permission",
  caller: { kind: "app", id: "example.notes" },
  permission: "fs:read",
  scope: "~/Notes/**",
  duration: "session",
  waiting: 0,
  preferPersistent: false,
});

function mounted() {
  document.body.innerHTML = body;
  let clock = 1000;
  const answers: string[] = [];
  const view = createView(
    document,
    {
      revoke: () => {},
      allow: () => {},
      answer: (choice: string) => void answers.push(choice),
      key: () => false,
      close: () => {},
      dismiss: () => {},
    } as never,
    say,
    { now: () => clock, setTimer: () => {} },
  );
  return { view, answers, later: (ms: number) => (clock += ms) };
}

/** Enter as a hand types it on the focused button. */
function enter() {
  const target = (document.activeElement ?? document.body) as HTMLElement;
  const down = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  target.dispatchEvent(down);
  if (!down.defaultPrevented && target instanceof HTMLButtonElement) target.click();
  target.dispatchEvent(
    new KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true }),
  );
}

describe("arming", () => {
  it("holds the keys back again for each new prompt, never a pointer press", () => {
    const m = mounted();
    m.view.prompt(prompt("p-1") as never);
    m.later(ARM_MS);
    enter();
    expect(m.answers).toEqual(["refuse"]);
    // The next question replaces it: its first moment takes no key.
    m.view.prompt(prompt("p-2") as never);
    enter();
    expect(m.answers).toEqual(["refuse"]);
    m.later(ARM_MS);
    enter();
    expect(m.answers).toEqual(["refuse", "refuse"]);
    m.view.prompt(prompt("p-3") as never);
    const allow = document.querySelector<HTMLButtonElement>("#prompt [data-answer=once]");
    allow?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(m.answers).toEqual(["refuse", "refuse", "once"]);
    m.view.prompt(null as never);
  });
});
