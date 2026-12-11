import type { UniversalData } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import {
  type DeskUniversalActionDetail,
  type DeskUniversalCommandDetail,
  type DeskUniversalViewSpec,
  defineElements,
} from "./index";
import { press, query, queryAll, reset } from "./test-dom";

defineElements();

const NOW = Date.parse("2026-11-04T10:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const runs: UniversalData = {
  map: { author: "agent" },
  entries: [
    {
      id: "r1",
      title: "Fix the login",
      status: "waiting",
      agent: "claude",
      activeAt: ago(5),
      approval: "a-1",
      command: "git push",
      shares: ["r2"],
    },
    { id: "r2", title: "Write the docs", status: "failed", agent: "codex", result: "tests failed" },
    { id: "r3", title: "Refactor", status: "running", agent: "claude", activeAt: ago(1) },
  ],
};

const view: DeskUniversalViewSpec = {
  id: "example.runs",
  type: "attention",
  types: ["attention", "chat"],
  options: {
    rules: [
      { id: "waiting", where: [{ field: "status", op: "eq", value: "waiting" }] },
      { id: "failed", where: [{ field: "status", op: "eq", value: "failed" }] },
      { id: "running", where: [{ field: "status", op: "eq", value: "running" }], counts: false },
    ],
  },
  fields: [
    {
      value: "Waiting for your approval: {command}",
      when: [{ field: "approval", op: "exists" }],
    },
    { value: "Failed: {result}", when: [{ field: "rule", op: "eq", value: "failed" }] },
    { label: "Also writing in this folder:", value: "{shares@agent}" },
  ],
  actions: [
    {
      command: "example.runs.review",
      title: "Review",
      key: "a",
      args: { approval: "{approval}" },
      when: [{ field: "approval", op: "exists" }],
    },
    {
      command: "example.runs.dismiss",
      title: "Dismiss",
      key: "x",
      seen: true,
      when: [{ field: "rule", op: "in", value: ["failed", "done"] }],
    },
    { command: "example.runs.open", title: "Open", key: "Enter", seen: true },
  ],
  keys: [{ key: "j", command: "example.runs.next" }],
  seen: true,
};

function mount(spec: DeskUniversalViewSpec = view, data: UniversalData = runs) {
  const element = document.createElement("desk-universal-view");
  element.setAttribute("locale", "en-US");
  element.view = spec;
  element.data = data;
  document.body.append(element);
  const root = element.shadowRoot as unknown as Element;
  const all = (cls: string, under: Node = root) =>
    queryAll(under, (el) => el.getAttribute("class") === cls);
  const card = (id: string) =>
    all("entry").find((el) => el.getAttribute("data-key") === id) as HTMLElement;
  const lines = (id: string) => all("entry-line-text", card(id)).map((el) => el.textContent);
  const buttons = (id: string) => all("entry-action", card(id)).map((el) => el.textContent);
  return { element, root, all, card, lines, buttons };
}

beforeEach(() => {
  reset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("desk-universal-view attention", () => {
  it("draws each card's lines and actions", () => {
    const { element, all, card, lines, buttons } = mount();
    // The counting rules' cards in order, then the rest under a line.
    expect(all("entry").map((el) => el.getAttribute("data-key"))).toEqual(["r1", "r2", "r3"]);
    expect(all("attention-rule")).toHaveLength(1);
    expect(card("r1").getAttribute("data-rule")).toBe("waiting");
    expect(lines("r1")).toEqual(["Waiting for your approval: git push", "codex"]);
    expect(all("entry-line-label", card("r1")).map((el) => el.textContent)).toEqual([
      "Also writing in this folder:",
    ]);
    expect(lines("r2")).toEqual(["Failed: tests failed"]);
    expect(lines("r3")).toEqual([]);
    expect(buttons("r1")).toEqual(["Review", "Open"]);
    expect(buttons("r2")).toEqual(["Dismiss", "Open"]);
    expect(buttons("r3")).toEqual(["Open"]);
    expect(all("entry-agent-name", card("r2")).map((el) => el.textContent)).toEqual(["codex"]);
    expect(element.attention?.total).toBe(2);

    const heard: DeskUniversalActionDetail[] = [];
    const selected = vi.fn();
    element.addEventListener("desk-action", (event) => {
      heard.push((event as CustomEvent<DeskUniversalActionDetail>).detail);
    });
    element.addEventListener("desk-select", selected);
    (all("entry-action", card("r1"))[0] as HTMLElement).click();
    expect(heard).toHaveLength(1);
    expect(heard[0]?.action.command).toBe("example.runs.review");
    expect(heard[0]?.rule).toBe("waiting");
    expect(heard[0]?.entry.id).toBe("r1");
    expect(heard[0]?.seen).toBe(false);
    // A button runs its action and does not also select the card.
    expect(selected).not.toHaveBeenCalled();
  });

  it("redraws a relative time only when its text changes", () => {
    const spec: DeskUniversalViewSpec = {
      ...view,
      fields: [{ label: "Active", value: "{activeAt|relative}" }],
    };
    const { element, all, card } = mount(spec);
    const text = () => all("entry-line-text", card("r3"))[0] as HTMLElement;
    expect(text().textContent).toBe("1 minute ago");
    // One timer for the whole view, waiting for the earliest change: r3 turns two minutes old.
    expect(vi.getTimerCount()).toBe(1);
    const node = text();
    const writes = vi.fn();
    const own = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(Object.getPrototypeOf(node)),
      "textContent",
    );
    Object.defineProperty(node, "textContent", {
      get: () => own?.get?.call(node),
      set: (value: string) => {
        writes(value);
        own?.set?.call(node, value);
      },
      configurable: true,
    });
    vi.advanceTimersByTime(59_000);
    expect(writes).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(text().textContent).toBe("2 minutes ago");
    // The same nodes: the line was written, the card not drawn again.
    expect(text()).toBe(node);
    expect(vi.getTimerCount()).toBe(1);

    element.hidden = true;
    expect(vi.getTimerCount()).toBe(0);
    element.hidden = false;
    expect(vi.getTimerCount()).toBe(1);
    element.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs an action by its key on the entry in focus, and types in a text field", () => {
    const { element, root } = mount();
    const actions: string[] = [];
    const commands: string[] = [];
    element.addEventListener("desk-action", (event) => {
      actions.push((event as CustomEvent<DeskUniversalActionDetail>).detail.action.command);
    });
    element.addEventListener("desk-command", (event) => {
      commands.push((event as CustomEvent<DeskUniversalCommandDetail>).detail.command);
    });
    element.focusEntry("r1");
    expect(press("a")).toBe(true);
    // Dismiss is not offered on a waiting run: its key does nothing there.
    expect(press("x")).toBe(false);
    expect(press("j")).toBe(true);
    expect(press("Enter")).toBe(true);
    expect(actions).toEqual(["example.runs.review", "example.runs.open"]);
    expect(commands).toEqual(["example.runs.next"]);
    element.focusEntry("r2");
    press("x");
    expect(actions.at(-1)).toBe("example.runs.dismiss");

    // In the composer the same keys type.
    element.setAttribute("compose", "");
    element.type = "chat";
    query(root, "textarea").focus();
    actions.length = 0;
    commands.length = 0;
    expect(press("a")).toBe(false);
    expect(press("j")).toBe(false);
    expect(actions).toEqual([]);
    expect(commands).toEqual([]);
  });
});
