// How often the terminal hands its state to the desk: the whole of it goes each time, up to 32 KiB of
// output per terminal, and a program that prints would send it four times a second.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPace } from "../ui/keep.js";
import { mount } from "./harness";

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

const mounted = async (after = 10_000) => {
  const m = await mount({ snapshotMs: 250, restMs: 5000 });
  await vi.advanceTimersByTimeAsync(after);
  const tail = () =>
    (m.host.state as { sessions: Array<{ tail: Array<{ data: string }> }> }).sessions[0]?.tail
      .map((c) => c.data)
      .join("");
  const print = (data: string) =>
    m.host.emit({
      event: "proc.output",
      data: { procId: "p1", stream: "stdout", data, encoding: "utf8" },
    });
  return { ...m, tail, print };
};

describe("keeping what a terminal shows", () => {
  it("is done at most once in five seconds while a program prints and renames its tab", async () => {
    const { app, print, saves, tail } = await mounted();
    const before = saves();
    for (let i = 0; i < 100; i++) {
      print(`${i} `);
      app.retitle("t-1", `working ${i}`);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(saves() - before).toBeLessThanOrEqual(3);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(saves() - before).toBeLessThanOrEqual(4);
    expect(tail()).toMatch(/ 98 99 $/u);
  });

  it("is done at once for what the person does meanwhile", async () => {
    const { app, host, print, saves } = await mounted();
    print("a");
    await vi.advanceTimersByTimeAsync(1_000);
    print("b");
    const before = saves();
    app.rename("t-1", "Build");
    await vi.advanceTimersByTimeAsync(500);
    expect(saves() - before).toBe(1);
    expect(host.state).toMatchObject({ sessions: [{ title: "Build", named: true }] });
  });

  it("is done at once for the prompt a terminal starts with, though one was just written", async () => {
    const { print, saves, tail } = await mounted(1_000);
    const before = saves();
    print("$ ");
    await vi.advanceTimersByTimeAsync(500);
    expect(saves() - before).toBe(1);
    expect(tail()).toBe("$ ");
  });

  it("loses no output when the desk puts the page to sleep", async () => {
    const { host, print, saves, tail } = await mounted();
    print("a");
    await vi.advanceTimersByTimeAsync(1_000);
    const before = saves();
    print("b");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(saves()).toBe(before);
    await host.surfaceState();
    expect(saves()).toBe(before + 1);
    expect(tail()).toBe("ab");
  });

  it("writes nothing over what was kept when the page goes before its terminals came back", () => {
    const write = vi.fn();
    createPace(write, 0, 0).flush();
    expect(write).not.toHaveBeenCalled();
  });
});
