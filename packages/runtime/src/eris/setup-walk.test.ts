// @vitest-environment jsdom
// "Eris 설정" (JV-20b, ADR 0644): she walks through each permission this computer has that is not
// allowed, one at a time, each said with what it is for and answered in words: yes opens it (or
// asks for one never asked), no or skip goes on, later stops. The first time Listening is on with
// the microphone allowed, she offers the walk once.
import type { SystemAccessNeed } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { erisText } from "./copy";
import { HEY_SETTING } from "./hey";
import { answerOffer } from "./offer";
import { mountSetupWalk, SETUP, SETUP_OFFERED_KEY, setupIntent } from "./setup-walk";

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const SOME: SystemAccessNeed[] = [
  { need: "microphone", state: "denied" },
  { need: "speech", state: "granted" },
  { need: "accessibility", state: "granted" },
  { need: "screenRecording", state: "granted" },
  { need: "camera", state: "unsupported" },
  { need: "calendar", state: "granted" },
  { need: "reminders", state: "granted" },
  { need: "contacts", state: "notAsked" },
  { need: "automation", state: "unknown" },
  { need: "notifications", state: "unknown" },
];

function desk(needs: SystemAccessNeed[] = SOME) {
  const store = new Store(emptyState("ko"));
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const said: string[] = [];
  const kept = new Map<string, unknown>();
  const commands = new Map<string, (args?: unknown) => unknown>();
  let answer = needs;
  const call = vi.fn(async (method: string, _params?: unknown) =>
    method === "system.access" ? { needs: answer } : { opened: true },
  );
  const ctx = {
    store,
    wall: () => 1_000_000,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {
      settings,
      commands: {
        define: (id: string, spec: { run(args?: unknown): unknown }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
      },
    },
  } as unknown as Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;
  const off = mountSetupWalk(ctx, { call } as never, { speak: () => null });
  const reply = (line: string) => answerOffer(ctx as never, line);
  return {
    said,
    kept,
    call,
    off,
    settings,
    reply,
    run: () => commands.get(SETUP)?.(),
    next: (n: SystemAccessNeed[]) => {
      answer = n;
    },
  };
}

describe('"Eris 설정": a walk through what is not allowed', () => {
  it("hears the ask in the desk's languages, and nothing longer", () => {
    for (const line of [
      "Eris 설정",
      "에리스 설정해 줘",
      "set up Eris",
      "Eris setup",
      "Erisの設定",
      "设置 Eris",
      "configurer Eris",
      "Eris einrichten",
    ])
      expect(setupIntent(line), line).toBe(true);
    expect(setupIntent("Eris 설정에서 목소리 바꿔 줘")).toBe(false);
  });

  it("offers one permission at a time: skip goes on, yes opens it, then what she can do", async () => {
    const d = desk();
    await d.run();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).toContain(erisText("ko", "need.microphone"));
    expect(d.said[0]).toContain(erisText("ko", "feature.voice"));
    // Not on this computer, or unknown: not in the walk.
    expect(d.said[0]).not.toContain(erisText("ko", "need.camera"));
    const second = await d.reply("건너뛰어");
    expect(second).toContain(erisText("ko", "need.contacts"));
    expect(d.call).not.toHaveBeenCalledWith("system.accessOpen", expect.anything());
    d.next(SOME.map((n) => (n.need === "contacts" ? { ...n, state: "granted" } : n)));
    const done = await d.reply("응");
    expect(d.call).toHaveBeenCalledWith("system.accessOpen", { need: "contacts" });
    expect(done).toContain(erisText("ko", "setup.done"));
    expect(done).toContain(erisText("ko", "abilities.lead"));
    // Nothing waits any more.
    expect(d.reply("응")).toBeUndefined();
  });

  it("later stops the walk", async () => {
    const d = desk();
    await d.run();
    expect(await d.reply("나중에")).toBe(erisText("ko", "setup.later"));
    expect(d.reply("응")).toBeUndefined();
  });

  it("with everything allowed she says what she can do", async () => {
    const d = desk(SOME.map((n) => ({ ...n, state: "granted" })));
    await d.run();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).toContain(erisText("ko", "abilities.all"));
  });

  it("the first time listening is on, she offers the walk once", async () => {
    const d = desk(SOME.map((n) => (n.need === "microphone" ? { ...n, state: "granted" } : n)));
    d.settings.set(HEY_SETTING, true);
    await settle();
    expect(d.said).toEqual([erisText("ko", "setup.offer")]);
    expect(d.kept.get(SETUP_OFFERED_KEY)).toBe(true);
    const first = await d.reply("응");
    expect(first).toContain(erisText("ko", "need.contacts"));
    d.settings.set(HEY_SETTING, false);
    d.settings.set(HEY_SETTING, true);
    await settle();
    expect(d.said).toHaveLength(1);
    d.off();
  });
});
