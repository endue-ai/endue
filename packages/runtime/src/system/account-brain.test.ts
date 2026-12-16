// @vitest-environment jsdom
// The brain in the avatar's popover with the person's connections (ADR 0712): each listed
// after Eris's own brains, the chosen one marked, chosen through desk.brain.role; and "Brain
// settings…" opening Settings › Brain.
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserBridge } from "../bridge/browser";
import type { ShellCtx } from "../shell/context";
import { h, render } from "../shell/dom";
import { Store, sampleState } from "../shell/state";
import { brainChoice } from "./account-brain";

function setup() {
  const bridge = browserBridge({ now: () => 0 });
  const store = new Store(sampleState("en", 0));
  const ran: [string, unknown][] = [];
  const commands = new Map<string, (args?: unknown) => unknown>([
    [
      "desk.brain.list",
      () => ({
        connections: [
          { id: "lab", name: "LM Studio", model: "qwen3", onThisComputer: true },
          { id: "router", name: "OpenRouter", model: "qwen/qwen3", onThisComputer: false },
        ],
      }),
    ],
  ]);
  const ctx = {
    store,
    bridge,
    tr: (key: string) => key,
    runtime: {
      commands: {
        run: async (id: string, args?: unknown) => {
          ran.push([id, args]);
          return commands.get(id)?.(args);
        },
      },
    },
  } as unknown as ShellCtx;
  const root = document.createElement("div");
  document.body.append(root);
  const draw = () => render(root, () => [h("div", {}, brainChoice(ctx, store.get()))]);
  return { ctx, store, root, ran, draw, bridge };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("the brain popover's connections", () => {
  it("lists connections among the brains and opens Brain settings", async () => {
    const { store, root, ran, draw, bridge } = setup();
    store.set({ brain: { mode: "local", model: "qwen3", brain: "custom", connection: "lab" } });
    draw();
    const radios = () =>
      [...root.querySelectorAll<HTMLButtonElement>(".brain-connections [role=radio]")].map((b) => [
        b.textContent,
        b.getAttribute("aria-checked"),
      ]);
    await vi.waitFor(() =>
      expect(radios()).toEqual([
        ["LM Studio", "true"],
        ["OpenRouter", "false"],
      ]),
    );
    bridge.brain.status = async () => ({
      mode: "cloud",
      credits: 0,
      brain: "custom",
      connection: "router",
    });
    root.querySelector<HTMLButtonElement>("[data-key=brain-connection-router]")?.click();
    await vi.waitFor(() => expect(store.get().brain).toMatchObject({ connection: "router" }));
    expect(ran).toContainEqual(["desk.brain.role", { role: "talk", brain: "connection:router" }]);
    root.querySelector<HTMLButtonElement>("[data-key=brain-settings]")?.click();
    expect(ran.at(-1)).toEqual(["desk.brain.open", undefined]);
  });
});
