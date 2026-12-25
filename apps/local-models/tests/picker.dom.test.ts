// @vitest-environment jsdom
// The model picker: every chat model under its server and the files the built-in engine can load, in
// one list the arrow keys walk, with the row Enter takes always lit.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createState, initialState } from "../ui/state.js";
import { pickerView } from "../ui/view-picker.js";
import { words } from "./english";

// jsdom's dialog has no showModal and no close.
const proto = HTMLDialogElement.prototype;
beforeAll(() => {
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
});
afterAll(() => {
  Reflect.deleteProperty(proto, "showModal");
  Reflect.deleteProperty(proto, "close");
});
beforeEach(() => document.body.replaceChildren());

type State = ReturnType<typeof initialState>;
const model = (id: string, over: object = {}) => ({
  id,
  name: id,
  serverId: "a",
  caps: ["tools"],
  size: 4_000_000_000,
  quant: "Q4_K_M",
  ctx: 32768,
  ...over,
});
const servers = [
  { id: "a", label: "Ollama", version: "0.9", status: "online" },
  { id: "b", label: "LM Studio", status: "online" },
];
const models = [
  model("qwen3:4b", { loaded: true }),
  model("nomic-embed", { caps: ["embedding"] }),
  model("gemma3", { serverId: "b", caps: ["vision"] }),
];
const local = [
  { path: "/m/phi.gguf", file: "phi.gguf", name: "Phi 4", size: 9e9, projector: "/m/p.gguf" },
  { path: "/m/bad.gguf", file: "bad.gguf", name: "Bad", error: "cut" },
];

function open(over: object = {}) {
  const S = createState({ ...initialState(), servers, models, local, ...over } as unknown as State);
  const app = { S, choose: vi.fn(), local: { instanceOf: () => undefined, load: vi.fn() } };
  const { el } = pickerView(app as never);
  document.body.append(el);
  S.set({ picker: true });
  const input = el.querySelector("input") as HTMLInputElement;
  const rows = () => [...el.querySelectorAll<HTMLElement>(".desk-finder-row")];
  const lit = () => el.querySelector(`#${input.getAttribute("aria-activedescendant")}`);
  return {
    S,
    app,
    el,
    rows,
    lit: () => lit()?.querySelector(".lm-picker-name")?.textContent,
    type: (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    },
    key: (key: string) =>
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
  };
}

describe("the model picker", () => {
  it("lists each server's chat models and the files, and opens on the model in use", () => {
    const { el, rows, lit } = open({ selected: "b|gemma3" });
    expect(el.open).toBe(true);
    expect(
      [...el.querySelectorAll("[role=group]")].map((g) => g.getAttribute("aria-label")),
    ).toEqual(["Ollama", "LM Studio", words["picker.files"]]);
    // No embedding model, and no file that cannot be read.
    expect(rows().map((row) => row.querySelector(".lm-picker-name")?.textContent)).toEqual([
      "qwen3:4b",
      "gemma3",
      "Phi 4",
    ]);
    expect(lit()).toBe("gemma3");
    expect(el.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
  });

  it("walks through the files too, round the ends, and Enter takes the lit one", () => {
    const { app, key, lit, S } = open();
    expect(lit()).toBe("qwen3:4b");
    key("ArrowUp");
    expect(lit()).toBe("Phi 4");
    key("Enter");
    expect(app.local.load).toHaveBeenCalledWith(expect.objectContaining({ path: "/m/phi.gguf" }));
    expect(S.get().picker).toBe(false);
    S.set({ picker: true });
    key("ArrowDown");
    key("Enter");
    expect(app.choose).toHaveBeenCalledWith("b|gemma3");
  });

  it("lights the first match as the person types, and says when there is none", () => {
    const { el, key, app, type, lit, rows } = open();
    key("ArrowDown");
    type("PHI");
    expect([rows().length, lit()]).toEqual([1, "Phi 4"]);
    type("claude");
    expect(rows()).toHaveLength(0);
    expect(el.querySelector(".desk-finder-none")?.textContent).toBe("No model matches “claude”.");
    key("Enter");
    key("ArrowDown");
    expect(app.choose).not.toHaveBeenCalled();
  });

  it("says that no server has a chat model, whatever is typed", () => {
    const { el, type } = open({ models: [model("e", { caps: ["embedding"] })], local: [] });
    const none = () => el.querySelector(".desk-finder-none")?.textContent;
    expect(none()).toBe(words["picker.none"]);
    type("qwen");
    expect(none()).toBe(words["picker.none"]);
  });

  it("closes on Escape and on a press beside it, and forgets what was typed", () => {
    const { el, S, type, rows } = open();
    type("phi");
    // The browser closes a dialog on Escape.
    el.close();
    expect(S.get().picker).toBe(false);
    S.set({ picker: true });
    expect(rows()).toHaveLength(3);
    el.querySelector(".desk-finder-list")?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true }),
    );
    expect(el.open).toBe(true);
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(el.open).toBe(false);
  });
});
