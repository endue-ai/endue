// @vitest-environment jsdom
// The page in another language, and following a change of it without losing what was typed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { StubError } from "../../../packages/bridge/src";
import { createView } from "../ui/view.js";
import { catalogs, mount } from "./harness";

const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const $ = (selector: string) => document.querySelector(selector) as HTMLElement;
const text = (language: "ko" | "de", id: string) => catalogs[language][id] as string;

it("shows the desk's language, and follows a change from Korean to German", async () => {
  const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? "";
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  let actions: Record<string, (...args: unknown[]) => unknown> = {};
  const view = createView(document, (action, ...args) => actions[action]?.(...args));
  const m = await mount({ language: "ko", also: view });
  actions = m.actions;
  expect(document.title).toBe(text("ko", "title"));
  expect($("#tab-chat").textContent).toBe(text("ko", "tab.chat"));
  expect($("#agents-installed").textContent).toContain(text("ko", "agents.installed"));
  expect($("#head").textContent).toContain(text("ko", "access.readOnly"));

  // Something typed in the board's form stays through the change.
  m.app.show("board");
  await m.settle();
  const prompt = $("#card-prompt") as HTMLTextAreaElement;
  prompt.value = "Summarise the README";
  prompt.focus();
  prompt.setSelectionRange(3, 9);
  m.host.language("de");
  await m.settle();
  expect(document.title).toBe(text("de", "title"));
  expect($("#tab-chat").textContent).toBe(text("de", "tab.chat"));
  expect($("#head").textContent).toContain(text("de", "access.readOnly"));
  expect($("#card-add").textContent).toBe(text("de", "card.add"));
  expect($("#card-prompt")).toBe(prompt);
  expect(prompt.value).toBe("Summarise the README");
  expect([prompt.selectionStart, prompt.selectionEnd]).toEqual([3, 9]);
});

it("a card's fault is said in the desk's language", async () => {
  const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? "";
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  let actions: Record<string, (...args: unknown[]) => unknown> = {};
  const view = createView(document, (action, ...args) => actions[action]?.(...args));
  const m = await mount({
    language: "ko",
    also: view,
    handlers: {
      "proc.spawn": () => {
        throw new StubError("unsupported", "proc.spawn is not available in this desk");
      },
    },
  });
  actions = m.actions;
  await m.settle();
  const problems = [...document.querySelectorAll(".agent .desk-error-title")].map(
    (p) => p.textContent,
  );
  expect(problems.length).toBeGreaterThan(0);
  for (const problem of problems) expect(problem).toBe(text("ko", "fault.unsupported"));
});
