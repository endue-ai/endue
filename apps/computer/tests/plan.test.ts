// endue.computer.plan (ADR 0885): several acts in one app asked once. A step is one kind only, a
// window and its act, chords or text, and a plan names a running app and at least one step.
import { describe, expect, it } from "vitest";
import { stepOf } from "../ui/plan.js";
import { mount } from "./harness";

describe("a plan", () => {
  it("takes a step of one kind, as computer.plan names it", () => {
    expect(stepOf({ window: 9, act: "close" })).toEqual({ window: 9, act: "close" });
    expect(stepOf({ keys: "cmd+w" })).toEqual({ keys: ["cmd+w"] });
    expect(stepOf({ keys: ["cmd+w", "cmd+w"] })).toEqual({ keys: ["cmd+w", "cmd+w"] });
    expect(stepOf({ text: "안녕하세요" })).toEqual({ text: "안녕하세요" });
    for (const bad of [
      {},
      null,
      { window: 9 },
      { window: "9", act: "close" },
      { keys: "w", text: "x" },
    ])
      expect(() => stepOf(bad), JSON.stringify(bad)).toThrow(/A step is/);
  });

  it("names a running app and at least one step, and answers what the card said", async () => {
    const { host, computer } = await mount();
    const steps = [{ window: 9, act: "close" }];
    await expect(host.invoke("endue.computer.plan", { app: "Pages", steps })).rejects.toThrow(
      /Pages is not running/,
    );
    await expect(
      host.invoke("endue.computer.plan", { app: "TextEdit", steps: [] }),
    ).rejects.toThrow(/at least one step/);
    expect(computer("computer.plan")).toHaveLength(0);
    const planned = await host.invoke("endue.computer.plan", { app: "TextEdit", steps });
    expect(planned).toEqual({ summary: "steps in TextEdit", steps: 1 });
  });
});
