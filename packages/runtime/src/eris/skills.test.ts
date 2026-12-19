// @vitest-environment jsdom
// Skills (ADR 0833): "watch this" starts watching and "done" ends it, the card shows what she saw
// with its guessed blanks and keeps it under a name; said by name, the skill runs through
// computer.steps.run with its blanks filled; a gone step is found again by her turn and the skill
// is fixed; after a turn of hers that acted well she offers to remember how she did it.
import type { ComputerStep } from "@endue-ai/bridge";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { takeLine } from "./line-hooks";
import { useLines } from "./lines";
import { mountProtocols } from "./protocol-run";
import { PROTOCOLS, protocolsOf } from "./protocols";
import { mountSkills } from "./skills";

beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === "function") return;
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  return () => {
    Reflect.deleteProperty(proto, "showModal");
    Reflect.deleteProperty(proto, "close");
  };
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
  document.body.replaceChildren();
});

const NUMBERS = { app: "com.apple.Numbers", name: "Numbers" };
const open: ComputerStep = { act: "open", ...NUMBERS };
const note: ComputerStep = {
  act: "set",
  ...NUMBERS,
  role: "AXTextField",
  title: "Title",
  value: "Weekly report",
};
const week: ComputerStep = {
  act: "set",
  ...NUMBERS,
  role: "AXTextField",
  title: "Week",
  value: "W51",
};
const exportIt: ComputerStep = { act: "press", ...NUMBERS, role: "AXButton", title: "Export" };

type Answer = (params: unknown) => unknown;

async function skillDesk(answers: Record<string, Answer> = {}, settings = {}) {
  const d = askDesk({ settings });
  const base = d.call.getMockImplementation();
  d.call.mockImplementation(async (method: string, params?: unknown) => {
    const answer = answers[method];
    return answer ? answer(params) : base?.(method, params);
  });
  offs.push(
    d.off,
    mountProtocols(d.ctx, d.core as never),
    mountSkills(document.body, d.ctx, d.core as never),
  );
  await settle(d);
  return { ...d, take: (line: string) => takeLine(d.ctx, line) };
}

const pick = <T extends Element>(key: string) =>
  document.querySelector(`[data-key="${key}"]`) as T | null;

describe("watching the person", () => {
  it("watch this starts, done ends it, and the card keeps what she saw under a name", async () => {
    const d = await skillDesk();
    await expect(d.take("watch this")).resolves.toContain("I’m watching.");
    expect(d.calls("computer.watch.start")).toEqual([{ scope: { permission: "computer:see" } }]);
    await expect(d.take("done")).resolves.toBe("");
    expect(d.calls("computer.watch.stop")).toEqual([
      { keep: true, scope: { permission: "computer:see" } },
    ]);
    d.emit({
      event: "computer.watched",
      data: { steps: [open, note, week, exportIt], left: 1, seconds: 40 },
    });
    await settle(d);
    expect(d.said.at(-1)).toBe("I saw 4 steps. Check them on the card before I keep them.");
    expect(document.querySelectorAll(".eris-skill-steps li")).toHaveLength(4);
    expect(pick<HTMLInputElement>("eris-skill-changes-2")?.checked).toBe(true);
    expect(pick<HTMLInputElement>("eris-skill-changes-1")?.checked).toBe(false);
    expect(pick<HTMLElement>("eris-skill-left")?.hidden).toBe(false);

    const name = pick<HTMLInputElement>("eris-skill-name");
    if (name) name.value = "weekly report";
    pick<HTMLButtonElement>("eris-skill-keep")?.click();
    await settle(d);
    const [kept] = protocolsOf(d.setting(PROTOCOLS));
    expect(kept?.phrase).toBe("weekly report");
    expect(kept?.blanks).toEqual([{ name: "Week", kind: "week", example: "W51" }]);
    expect(kept?.steps[2]).toMatchObject({ kind: "act", title: "Week", blank: "Week" });
    expect(d.said.at(-1)).toBe("Kept. Say “weekly report” any time.");
  });

  it("never mind drops what was seen, and lines about it are nothing while she does not watch", async () => {
    const d = await skillDesk();
    expect(d.take("done")).toBeUndefined();
    await d.take("watch this");
    await expect(d.take("never mind")).resolves.toBe("All right, I forgot what I saw.");
    expect(d.calls("computer.watch.stop")).toEqual([
      { keep: false, scope: { permission: "computer:see" } },
    ]);
    expect(d.take("done")).toBeUndefined();
  });
});

describe("a kept skill", () => {
  const skill = {
    phrase: "weekly report",
    steps: [
      { kind: "act", ...open },
      { kind: "act", ...week, blank: "Week" },
      { kind: "act", ...exportIt },
    ],
    blanks: [{ name: "Week", kind: "week", example: "W51" }],
  };

  it("runs by name through computer.steps.run, its week filled from today", async () => {
    const d = await skillDesk(
      { "computer.steps.run": (p) => ({ done: (p as { steps: unknown[] }).steps.length }) },
      { [PROTOCOLS]: [skill] },
    );
    await d.take("weekly report");
    await settle(d);
    await settle(d);
    const runs = d.calls("computer.steps.run") as { steps: ComputerStep[]; task: string }[];
    expect(runs.map((r) => r.steps[0]?.act)).toEqual(["open", "set", "press"]);
    expect(runs[1]?.steps[0]?.value).toMatch(/^W\d{2}$/);
    expect(new Set(runs.map((r) => r.task)).size).toBe(1);
    expect(d.said.at(-1)).toBe("weekly report is done (3/3).");
  });

  it("a gone step is found again by her turn, and the skill is fixed for next time", async () => {
    const renamed: ComputerStep = { ...exportIt, title: "Export…" };
    const d = await skillDesk(
      {
        "computer.steps.run": (p) =>
          (p as { steps: ComputerStep[] }).steps[0]?.act === "press"
            ? { done: 0, failed: { at: 0, gone: true, code: "not_found", message: "gone" } }
            : { done: 1 },
        "computer.steps.trail": () => ({ steps: [open, renamed], left: 0 }),
      },
      { [PROTOCOLS]: [{ ...skill, steps: [skill.steps[0], skill.steps[2]], blanks: [] }] },
    );
    const lines: string[] = [];
    offs.push(
      useLines(d.store, async (text) => {
        lines.push(text);
        d.store.set((s) => ({
          erisTasks: [
            ...s.erisTasks,
            {
              key: 7,
              n: 1,
              line: text,
              turnId: "t7",
              spoken: false,
              state: "done",
              startedAt: 0,
              calls: 2,
            },
          ],
        }));
        return { text: "Pressed Export…" };
      }),
    );
    await d.take("weekly report");
    for (let i = 0; i < 4; i++) await settle(d);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Numbers");
    expect(d.calls("computer.steps.trail")).toEqual([
      { turn: "t7", scope: { permission: "computer:see" } },
    ]);
    const [fixed] = protocolsOf(d.setting(PROTOCOLS));
    expect(fixed?.steps[1]).toMatchObject({ act: "press", title: "Export…" });
    expect(d.said).toContain("I found step 2 again and fixed weekly report for next time.");
  });
});

describe("a way of hers", () => {
  it("is offered after a turn that acted well, and a yes opens the card", async () => {
    const d = await skillDesk({
      "computer.steps.trail": () => ({ steps: [open, week, exportIt], left: 0 }),
    });
    d.emit({ event: "brain.turn", data: { turnId: "t3", kind: "completed", text: "Exported." } });
    await settle(d);
    expect(d.said.at(-1)).toBe("That worked. Shall I remember how I did this?");
    await d.take("yes");
    await settle(d);
    expect(document.querySelectorAll(".eris-skill-steps li")).toHaveLength(3);
  });

  it("is not offered after a turn with a failed call, nor when the trail left something out", async () => {
    const d = await skillDesk({
      "computer.steps.trail": () => ({ steps: [open, week, exportIt], left: 1 }),
    });
    d.emit({
      event: "brain.turn",
      data: {
        turnId: "t4",
        kind: "tool-result",
        tool: { callId: "c", command: "x", provider: "desk", ok: false },
      },
    });
    d.emit({ event: "brain.turn", data: { turnId: "t4", kind: "completed" } });
    d.emit({ event: "brain.turn", data: { turnId: "t5", kind: "completed" } });
    await settle(d);
    expect(d.calls("computer.steps.trail")).toEqual([
      { turn: "t5", scope: { permission: "computer:see" } },
    ]);
    expect(d.said).not.toContain("That worked. Shall I remember how I did this?");
  });
});
