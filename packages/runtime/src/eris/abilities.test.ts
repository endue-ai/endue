// @vitest-environment jsdom
// What Eris can do here (#1317, ADR 0643): from what system.access answers, "뭐 할 수 있어?" says
// what works now and what one more permission would add, naming it; a feature this computer has
// not is left out. The desk's commands read and open the needs for Settings and for her line.
import type { Language, SystemAccessNeed } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import {
  ABILITIES,
  ACCESS,
  ACCESS_OPEN,
  abilitiesIntent,
  abilitiesLine,
  abilitiesOf,
  featuresOf,
  mountAbilities,
} from "./abilities";
import { erisText } from "./copy";

const LANGS: Language[] = ["en", "ko", "ja", "zh", "fr", "de"];

const SOME: SystemAccessNeed[] = [
  { need: "microphone", state: "granted" },
  { need: "speech", state: "granted" },
  { need: "accessibility", state: "denied" },
  { need: "screenRecording", state: "granted" },
  { need: "camera", state: "unsupported" },
  { need: "calendar", state: "granted" },
  { need: "reminders", state: "notAsked" },
  { need: "contacts", state: "restricted" },
  { need: "automation", state: "unknown" },
  { need: "notifications", state: "granted" },
];

const ALL: SystemAccessNeed[] = SOME.map((n) => ({ ...n, state: "granted" }));

describe("what Eris can do here", () => {
  it("each need names the features that use it", () => {
    expect(featuresOf("accessibility")).toEqual(["sees", "computer"]);
    expect(featuresOf("microphone")).toEqual(["voice"]);
    expect(featuresOf("camera")).toEqual(["gestures"]);
  });

  it("says what works now and what one more permission would add", () => {
    const line = abilitiesLine("en", SOME);
    expect(line).toContain(erisText("en", "feature.voice"));
    expect(line).toContain(erisText("en", "feature.calendar"));
    // Not asked yet: it asks the first time, so it works.
    expect(line).toContain(erisText("en", "feature.reminders"));
    expect(line).toContain(erisText("en", "need.accessibility"));
    expect(line).toContain(erisText("en", "feature.computer"));
    expect(line).toContain(erisText("en", "need.contacts"));
    // What this computer has not is left out.
    expect(line).not.toContain(erisText("en", "feature.gestures"));
    expect(line).not.toContain(erisText("en", "need.camera"));
  });

  it("with everything allowed it names no permission, in each language", () => {
    expect(abilitiesOf(ALL).more).toEqual([]);
    expect(abilitiesOf(SOME).more).toEqual([
      { need: "accessibility", features: ["sees", "computer"] },
      { need: "contacts", features: ["contacts"] },
    ]);
    for (const lang of LANGS) {
      const line = abilitiesLine(lang, ALL);
      expect(line.length, lang).toBeGreaterThan(0);
      expect(line, lang).not.toBe(abilitiesLine(lang, SOME));
      expect(line, lang).toContain(erisText(lang, "abilities.lead"));
    }
    expect(abilitiesLine("ko", SOME)).toContain(erisText("ko", "need.accessibility"));
  });

  it("hears the question in the desk's languages, and nothing longer", () => {
    for (const line of [
      "뭐 할 수 있어?",
      "넌 뭘 할 수 있어",
      "What can you do?",
      "what can you do here",
      "何ができる？",
      "你能做什么？",
      "Que peux-tu faire ?",
      "Was kannst du?",
    ])
      expect(abilitiesIntent(line), line).toBe(true);
    expect(abilitiesIntent("이거 할 수 있어?")).toBe(false);
    expect(abilitiesIntent("what can you do about this error")).toBe(false);
  });

  it("the desk's commands read the needs, open one and say what she can do", async () => {
    const store = new Store(emptyState("en"));
    const said: string[] = [];
    const commands = new Map<string, (args?: unknown) => unknown>();
    const runtime = {
      commands: {
        define: (id: string, spec: { run(args?: unknown): unknown }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
      },
    };
    const call = vi.fn(async (method: string) =>
      method === "system.access" ? { needs: SOME } : { opened: true },
    );
    const ctx = {
      store,
      runtime,
      eris: { say: (line: string) => said.push(line) },
      bridge: { voice: undefined },
    } as unknown as Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime">;
    const off = mountAbilities(ctx, { call } as never, { speak: () => null });
    expect(await commands.get(ACCESS)?.()).toEqual(SOME);
    expect(await commands.get(ACCESS_OPEN)?.({ need: "contacts" })).toEqual({ opened: true });
    expect(call).toHaveBeenCalledWith("system.accessOpen", { need: "contacts" });
    await commands.get(ABILITIES)?.();
    expect(said).toEqual([abilitiesLine("en", SOME)]);
    off();
    expect(commands.size).toBe(0);
  });
});
