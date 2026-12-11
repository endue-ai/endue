// @vitest-environment jsdom
// The shell's Eris reads the core's store instead of a history of its own (#1156, ADR 0575): "Show
// what Eris said" opens her conversations in the Eris app at the current one, which the core keeps
// (ADR 0506), and her card keeps no lines of its own to bring back.
import { describe, expect, it } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { erisText } from "./copy";
import { mountSaid, SAID } from "./said";

function desk(refuse = false) {
  document.body.replaceChildren();
  const commands = new Map<string, () => unknown>();
  const ran: Array<[string, unknown]> = [];
  const ctx = {
    store: new Store(emptyState("en")),
    runtime: {
      commands: {
        define: (id: string, spec: { run: () => unknown }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: (id: string, args?: unknown) => {
          ran.push([id, args]);
          return refuse ? Promise.reject(new Error(`${id}: no such command`)) : Promise.resolve();
        },
      },
    },
  } as unknown as ShellCtx;
  const soul = document.createElement("div");
  const said = mountSaid(document.body, ctx, soul);
  const card = () => document.querySelector<HTMLElement>(".eris-said");
  const text = () => card()?.querySelector<HTMLElement>(".eris-said-text");
  const recall = async () => {
    await commands.get(SAID)?.();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    said.update(false);
  };
  return { said, card, text, ran, recall };
}

describe("what Eris said", () => {
  it("Show what Eris said opens her conversations at the current one", async () => {
    const d = desk();
    d.said.say("a long answer ".repeat(10).trim());
    d.said.say("Short.");
    d.card()?.querySelector<HTMLButtonElement>(".eris-said-close")?.click();
    await d.recall();
    expect(d.ran).toEqual([
      ["desk.apps.open", { app: "endue.eris" }],
      ["endue.eris.conversations", { conversation: "current" }],
    ]);
    // Her card brings back nothing of its own: the conversation is read where the core keeps it.
    expect(d.text()?.hidden).toBe(true);
    expect(d.card()?.hidden).toBe(true);
    d.said.dispose();
  });

  it("says where her conversations are when the Eris app cannot show them", async () => {
    const d = desk(true);
    d.said.say("Short.");
    await d.recall();
    expect(d.text()?.hidden).toBe(false);
    expect(d.text()?.textContent).toBe(erisText("en", "said.noApp"));
    expect(d.text()?.textContent).not.toContain("Short.");
    d.said.dispose();
  });
});
