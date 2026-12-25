import { describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import { emptyState, Store } from "../shell/state";
import type { Helper } from "./delegation";
import {
  added,
  type ErisTask,
  freeNumber,
  isOpen,
  KEPT_ENDED,
  REPLY_MAX,
  trackTask,
} from "./tasks";

const task = (key: number, n: number, state: ErisTask["state"] = "running"): ErisTask => ({
  key,
  n,
  line: `line ${key}`,
  spoken: false,
  state,
  startedAt: key,
  calls: 0,
});

const helper = (id: string, batch: string, state: Helper["state"], follows?: string): Helper => ({
  id,
  batch,
  source: "endue",
  agent: "a1",
  name: "Researcher",
  task: "Read the guide",
  state,
  text: "",
  ...(follows ? { follows: { task: follows, how: "hand" as const } } : {}),
});

const tool = (command: string, title?: string): BrainStep => ({
  kind: "tool",
  callId: `c-${command}`,
  command,
  provider: "example.mail",
  ...(title ? { title } : {}),
});

describe("her tasks (ADR 0728)", () => {
  it("numbers a new task with the smallest number no open task has", () => {
    expect(freeNumber([])).toBe(1);
    expect(freeNumber([task(1, 1), task(2, 2)])).toBe(3);
    expect(freeNumber([task(1, 1, "done"), task(2, 2)])).toBe(1);
    expect(freeNumber([task(1, 1), task(3, 3)])).toBe(2);
  });

  it("keeps a number while the work its task handed to agents still goes (ADR 0800)", () => {
    const handed = { ...task(1, 1, "done"), batches: ["b1"] };
    const going = [helper("h1", "b1", "running")];
    expect(freeNumber([handed], going)).toBe(2);
    expect(freeNumber([handed], [helper("h1", "b1", "queued")])).toBe(2);
    // Work handed over from it (ADR 0764) still holds the number.
    const over = [helper("h1", "b1", "failed"), helper("h2", "b2", "running", "h1")];
    expect(freeNumber([handed], over)).toBe(2);
    expect(freeNumber([handed], [helper("h1", "b1", "done")])).toBe(1);
    // A new request takes the next number while that work goes.
    const store = new Store({ ...emptyState("en"), erisTasks: [handed], helpers: going });
    trackTask(store, "Draft the reply", false, () => 10);
    expect(store.get().erisTasks.map((t) => t.n)).toEqual([1, 2]);
  });

  it("keeps the last few ended tasks and every open one", () => {
    let list: ErisTask[] = [];
    for (let k = 1; k <= KEPT_ENDED + 3; k++) list = added(list, task(k, k, "done"));
    list = added(list, task(99, 1));
    expect(list.filter(isOpen).map((t) => t.key)).toEqual([99]);
    expect(list.filter((t) => !isOpen(t))).toHaveLength(KEPT_ENDED);
    expect(list.at(0)?.key).toBe(4);
    // The first task of a line whose handed work still goes stays too: the line is named by it.
    const going = [helper("h1", "b1", "running")];
    let busy: ErisTask[] = [{ ...task(1, 1, "done"), batches: ["b1"] }];
    for (let k = 2; k <= KEPT_ENDED + 3; k++) busy = added(busy, task(k, k, "done"), going);
    expect(busy.at(0)?.key).toBe(1);
    expect(busy.filter((t) => t.key !== 1)).toHaveLength(KEPT_ENDED);
  });

  it("follows a turn from its line to its end", () => {
    const store = new Store(emptyState("en"));
    let clock = 1000;
    const one = trackTask(store, "  Tidy my inbox ", true, () => clock);
    const two = trackTask(store, "Write the blog draft", false, () => clock);
    expect(store.get().erisTasks.map((t) => [t.n, t.line, t.state])).toEqual([
      [1, "Tidy my inbox", "running"],
      [2, "Write the blog draft", "running"],
    ]);
    one.named("t7");
    one.step(tool("example.mail.latest", "Latest mail"));
    one.step({ ...tool("example.mail.latest"), kind: "tool-result", ok: true });
    two.needs("a1", true);
    clock = 5000;
    one.end({ text: "Done.\nThree moved." });
    const [a, b] = store.get().erisTasks;
    expect(a).toMatchObject({
      turnId: "t7",
      calls: 1,
      state: "done",
      endedAt: 5000,
      answer: "Done.",
    });
    expect(a?.now).toContain("Latest mail");
    expect(b?.state).toBe("waiting");
    two.needs("a1", false);
    two.end({ text: "", reason: "stopped" });
    expect(store.get().erisTasks.at(1)?.state).toBe("stopped");
    // A third takes number 1 again, now that both ended.
    trackTask(store, "Open the calendar", false, () => clock);
    expect(store.get().erisTasks.at(-1)?.n).toBe(1);
  });

  it("keeps how it goes: where it went, her plan, her check, the work it handed off (ADR 0758)", () => {
    const store = new Store(emptyState("en"));
    let clock = 0;
    const one = trackTask(store, "Send Mina the notes", false, () => clock);
    const get = () => store.get().erisTasks[0] as ErisTask;
    const find = {
      ...tool("example.contacts.find", "Find a contact"),
      provider: "example.contacts",
    };
    one.step({ ...find, callId: "c1" });
    clock = 400;
    one.step({ ...find, callId: "c1", kind: "tool-result", ok: true });
    // Her word on her plan is not a place she went to.
    one.step({ ...tool("desk.eris.progress", "Tell progress"), callId: "c2", provider: "desk" });
    one.plan({ total: 3, done: 1, step: "writing the mail" });
    one.step({ ...tool("example.mail.send", "Send mail"), callId: "c3" });
    one.needs("a1", true);
    one.needs("a2", true);
    one.needs("a1", false);
    expect(get().state).toBe("waiting");
    expect(get().steps?.map((r) => [r.key, r.state])).toEqual([
      ["app:example.contacts", "done"],
      ["app:example.mail", "needs"],
    ]);
    one.needs("a2", false);
    expect(get()).toMatchObject({ state: "running", calls: 2, plan: { total: 3, done: 1 } });
    expect(get().now).toContain("Send mail");
    one.handed("b1");
    one.handed("b1");
    one.checked([{ part: "The notes went", state: "met" }]);
    one.url("endue:a7", "https://example.invalid/c/1");
    one.answering();
    expect(get()).toMatchObject({
      batches: ["b1"],
      checked: [{ part: "The notes went", state: "met" }],
      urls: { "endue:a7": "https://example.invalid/c/1" },
      answering: true,
    });
    one.end({ text: `Sent.\n${"x".repeat(REPLY_MAX + 10)}` });
    expect(get().answer).toBe("Sent.");
    expect(get().reply?.endsWith("…")).toBe(true);
    expect([...(get().reply ?? "")].length).toBe(REPLY_MAX + 1);
    expect(get().steps?.find((r) => r.key === "app:example.mail")?.state).toBe("failed");
  });

  it("counts her calls under way that open a window for the person (ADR 0800)", () => {
    const store = new Store(emptyState("en"));
    const one = trackTask(store, "Open my calendar", true, () => 1000);
    const shows = () => store.get().erisTasks[0]?.shows ?? 0;
    one.step(tool("example.mail.latest"));
    expect(shows(), "a tool that needs an app is her own work").toBe(0);
    one.step(tool("desk.apps.open"));
    one.step(tool("example.calendar.open"));
    expect(shows()).toBe(2);
    one.step({ ...tool("desk.apps.open"), kind: "tool-result", ok: true });
    expect(shows()).toBe(1);
    one.end({ text: "Opened." });
    expect(shows()).toBe(0);
  });

  it("marks the rows where a call of hers may have made something (ADR 0802)", () => {
    const store = new Store(emptyState("en"));
    const looks = (command: string) => command.endsWith(".latest");
    const one = trackTask(store, "Answer the latest mail", false, () => 0, undefined, looks);
    one.step(tool("example.mail.latest"));
    one.step({ ...tool("example.notes.create"), provider: "example.notes" });
    const rows = store.get().erisTasks[0]?.steps ?? [];
    expect(rows.map((r) => [r.key, r.made ?? false])).toEqual([
      ["app:example.mail", false],
      ["app:example.notes", true],
    ]);
    // With no word on which commands only look, no row is marked.
    const two = trackTask(store, "Write a note", false, () => 0);
    two.step(tool("example.notes.create"));
    expect(store.get().erisTasks[1]?.steps?.[0]).not.toHaveProperty("made");
  });

  it("marks a row by what a call names, even once the turn ended", () => {
    const store = new Store(emptyState("en"));
    const one = trackTask(store, "Ask Mina's agent", false, () => 0);
    const ask = { ...tool("desk.endue.ask", "Ask"), callId: "c1", provider: "desk" };
    one.step(ask);
    one.hint("desk.endue.ask", { agent: { id: "a7", name: "Mina's agent" } });
    one.step({ ...ask, kind: "tool-result", ok: true });
    one.end({ text: "Asked." });
    one.hint("desk.endue.ask", { agent: { id: "a7", name: "Mina's agent" }, failed: "No credit" });
    const row = store.get().erisTasks[0]?.steps?.[0];
    expect(row).toMatchObject({ key: "endue:a7", name: "Mina's agent", state: "failed" });
  });

  it("puts a task that follows in its line, with the line's number (ADR 0779)", () => {
    const store = new Store(emptyState("en"));
    const clock = 0;
    const first = trackTask(store, "Tidy my inbox", false, () => clock);
    trackTask(store, "Write the blog draft", false, () => clock);
    const next = trackTask(store, "Then summarise it", false, () => clock, {
      line: first.key,
      n: 1,
    });
    const later = trackTask(store, "Check the calendar", false, () => clock);
    const byKey = (key: number) => store.get().erisTasks.find((t) => t.key === key);
    expect(byKey(next.key)).toMatchObject({ n: 1, follows: first.key });
    expect(byKey(later.key)?.n).toBe(3);
    // She follows a request herself: her task joins its line and takes its number.
    later.join(first.key, 1);
    expect(byKey(later.key)).toMatchObject({ n: 1, follows: first.key });
    // A task never joins its own line.
    first.join(first.key, 1);
    expect(byKey(first.key)?.follows).toBeUndefined();
  });

  it("puts the parts of a request she split in its line, the sum after them (ADR 0781)", () => {
    const store = new Store(emptyState("en"));
    const first = trackTask(store, "Tidy three folders", false, () => 0);
    first.split(2);
    const part = trackTask(store, "Documents", false, () => 0, { line: first.key, n: 1, part: 2 });
    const sum = trackTask(store, "Sum up", false, () => 0, { line: first.key, n: 1, sums: true });
    const byKey = (key: number) => store.get().erisTasks.find((t) => t.key === key);
    expect(byKey(first.key)?.parts).toBe(2);
    expect(byKey(part.key)).toMatchObject({ n: 1, part: { of: first.key, i: 2 } });
    expect(byKey(part.key)?.follows).toBeUndefined();
    expect(byKey(sum.key)).toMatchObject({ n: 1, follows: first.key, sums: true });
  });

  it("keeps the first task of a line that still runs, however many ended after it", () => {
    let list: ErisTask[] = [task(1, 1, "done"), { ...task(2, 1), part: { of: 1, i: 1 } }];
    for (let k = 3; k <= KEPT_ENDED + 5; k++) list = added(list, task(k, k, "done"));
    expect(list.some((t) => t.key === 1)).toBe(true);
    expect(list.filter((t) => !isOpen(t) && t.key !== 1)).toHaveLength(KEPT_ENDED);
  });
});
