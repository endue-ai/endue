// @vitest-environment jsdom
// Stop reaches her turn in the core (ER-04): before the core has named the turn, the stop waits for
// its name and goes then; with nothing running, there is nothing to stop. The working line's Stop is
// that Stop, and one card belongs to one turn (ER-01): an older turn's late news leaves it alone.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrainStep } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { mountTurns } from "./turn";

type Watcher = (run: {
  id: string;
  args: unknown;
  caller: string;
}) => ((result: unknown) => void) | undefined;

function turns() {
  const stop = vi.fn(async () => ({ stopped: true }));
  const open = vi.fn();
  const setState = vi.fn();
  const watchers: Watcher[] = [];
  /** An app's commands are heard apart from the desk's own (`Commands.watchApps`). */
  const apps: Watcher[] = [];
  const heard = (id: string) => (id.startsWith("desk.") ? watchers : apps);
  const store = new Store(emptyState("en"));
  const ctx = {
    store,
    platform: "mac",
    ticker: { now: () => 0 },
    bridge: { brain: { stop }, studio: { open } },
    eris: { setState },
    runtime: {
      commands: {
        watchRuns: (w: Watcher) => {
          watchers.push(w);
          return () => undefined;
        },
        watchApps: (w: Watcher) => {
          apps.push(w);
          return () => undefined;
        },
      },
    },
  } as unknown as ShellCtx;
  const t = mountTurns(ctx);
  document.body.append(t.card.el);
  /** The desk runs `id` as her call and answers it with `result`. */
  const runs = (id: string, result: unknown) => {
    for (const w of heard(id)) w({ id, args: {}, caller: "agent:eris" })?.(result);
  };
  /** The desk starts `id` as her call with `args`; the returned function answers it. */
  const start = (id: string, args: unknown, caller = "agent:eris") => {
    const answers = heard(id).map((w) => w({ id, args, caller }));
    return (result: unknown) => {
      for (const answer of answers) answer?.(result);
    };
  };
  return { t, stop, setState, store, runs, start, open };
}

const tool = (callId: string, title: string): BrainStep => ({
  kind: "tool",
  callId,
  command: "endue.mail.latest",
  provider: "endue.mail",
  title,
});

afterEach(() => document.body.replaceChildren());

describe("stopping her turn", () => {
  it("a_stop_before_the_turn_is_named_goes_once_it_is", () => {
    const { t, stop } = turns();
    expect(t.stop()).toBe(false);
    const turn = t.begin("write me a long plan");
    expect(t.stop()).toBe(true);
    expect(stop).not.toHaveBeenCalled();
    turn.hooks.started?.("turn-1");
    expect(stop).toHaveBeenCalledExactlyOnceWith("turn-1");
  });

  it("a_stop_after_the_turn_is_named_goes_at_once_and_a_new_turn_starts_clean", () => {
    const { t, stop } = turns();
    const first = t.begin("one");
    first.hooks.started?.("turn-1");
    t.stop();
    expect(stop).toHaveBeenCalledExactlyOnceWith("turn-1");
    first.end({ text: "Stopped.", reason: "stopped" });
    // The next turn is not stopped by the last one's Stop.
    const next = t.begin("two");
    next.hooks.started?.("turn-2");
    expect(stop).toHaveBeenCalledOnce();
  });

  it("stop_on_the_working_line_stops_the_turn", () => {
    const { t, stop } = turns();
    const turn = t.begin("check my mail");
    turn.step(tool("c1", "Latest mail"));
    const press = () =>
      t.card.el.querySelector<HTMLButtonElement>(".turn-working:not([hidden]) .turn-stop")?.click();
    // Before the core named the turn: it goes once named.
    press();
    expect(stop).not.toHaveBeenCalled();
    turn.hooks.started?.("turn-1");
    expect(stop).toHaveBeenCalledExactlyOnceWith("turn-1");
    // After: at once.
    press();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenLastCalledWith("turn-1");
  });

  it("a_turn_that_ends_after_a_newer_one_began_leaves_its_card_alone", () => {
    const { t, stop, setState } = turns();
    const old = t.begin("one");
    old.step(tool("c1", "Old mail"));
    const next = t.begin("two");
    next.step(tool("c2", "New mail"));
    const says = () =>
      [...t.card.el.querySelectorAll(".turn-say")].map((el) => el.textContent).join(" | ");
    // The older turn's late news: a step, its answer, its name, its end.
    old.step(tool("c3", "Old mail again"));
    old.hooks.answer?.("The old answer.");
    old.hooks.started?.("turn-1");
    old.end({ text: "", reason: "failed" });
    expect(t.card.running()).toBe(true);
    expect(says()).toBe("New mail");
    expect(t.card.el.querySelector(".turn-answer")?.textContent).toBe("");
    expect(setState).not.toHaveBeenCalled();
    // Stop is for the newer turn, once the core names it.
    t.stop();
    expect(stop).not.toHaveBeenCalled();
    next.hooks.started?.("turn-2");
    expect(stop).toHaveBeenCalledExactlyOnceWith("turn-2");
    next.hooks.answer?.("The new answer.");
    next.end({ text: "The new answer." });
    expect(t.card.running()).toBe(false);
    expect(t.card.el.querySelector(".turn-answer")?.textContent).toBe("The new answer.");
  });
});

describe("the work her turn handed on", () => {
  const TALK = "https://endue.ai/agents/ag_hw/conversations/cv_1";
  it("follows_the_receipt_after_the_turn_ends_and_leaves_with_the_next_turn", async () => {
    const { t, store, runs, open } = turns();
    const turn = t.begin("say hello to my agents");
    turn.step({ kind: "tool", callId: "c1", command: "desk.eris.delegate", provider: "desk" });
    const row = {
      id: "batch-2-1",
      batch: "batch-2",
      source: "endue" as const,
      agent: "ag_hw",
      task: "Hello",
      name: "Hardware",
      state: "queued" as const,
      text: "",
    };
    const older = { ...row, id: "batch-1-1", batch: "batch-1", name: "Earlier" };
    store.set({ helpers: [row, older] });
    runs("desk.eris.delegate", { batch: "batch-2", tasks: [{ id: "batch-2-1" }] });
    turn.step({
      kind: "tool-result",
      callId: "c1",
      command: "desk.eris.delegate",
      provider: "desk",
      ok: true,
    });
    turn.end({ text: "Sent. They are queued." });
    const names = () =>
      [...t.card.el.querySelectorAll<HTMLElement>(".turn-helper")].map(
        (li) => `${li.querySelector("strong")?.textContent}=${li.dataset.state}`,
      );
    expect(names()).toEqual(["Hardware=queued"]);
    store.set({
      helpers: [
        { ...row, state: "failed", text: "The run timed out.", conversationUrl: TALK },
        older,
      ],
    });
    expect(names()).toEqual(["Hardware=failed"]);
    expect(t.card.el.querySelector(".turn-helper-note")?.textContent).toBe("The run timed out.");
    // ⌘ opens its conversation on endue.ai in the system browser (ADR 0774).
    t.card.el
      .querySelector<HTMLButtonElement>('.turn-helper [data-act="conversation"]')
      ?.dispatchEvent(new MouseEvent("click", { metaKey: true, bubbles: true }));
    await vi.waitFor(() => expect(open).toHaveBeenCalledExactlyOnceWith(TALK));
    t.begin("thanks");
    store.set({ helpers: [{ ...row, state: "done", text: "Hi!" }, older] });
    expect(names()).toEqual([]);
  });
});

describe("asking her endue AI agents", () => {
  const ASK = "desk.endue.ask";
  const ask = (callId: string): BrainStep => ({
    kind: "tool",
    callId,
    command: ASK,
    provider: "desk",
    title: "Ask an endue AI agent",
  });
  const back = (callId: string): BrainStep => ({
    kind: "tool-result",
    callId,
    command: ASK,
    provider: "desk",
    ok: true,
  });
  const listed = (store: Store) =>
    store.set({
      endue: {
        ...store.get().endue,
        agents: [
          {
            id: "ag_life",
            slug: "life",
            name: " Life tips ",
            status: "active",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    });
  const rows = (t: ReturnType<typeof turns>["t"]) =>
    [...t.card.el.querySelectorAll<HTMLElement>(".turn-row")].map((li) => ({
      name: li.querySelector(".turn-name")?.textContent,
      state: li.dataset.state,
      // What failed, then why, on the line under it.
      say: [...li.querySelectorAll(".turn-say, .turn-why")].map((e) => e.textContent).join(" "),
    }));

  it("an_endue_agents_row_is_named_as_the_desk_lists_it", () => {
    const { t, store, start } = turns();
    listed(store);
    const turn = t.begin("ask my agents what they can do");
    turn.step(ask("c1"));
    start(ASK, { agentId: "ag_life", question: "What can you do?" })({
      state: "done",
      text: "Tips.",
    });
    turn.step(back("c1"));
    // An agent the desk does not list keeps its ID: there is no other name to show.
    turn.step(ask("c2"));
    start(ASK, { agentId: "ag_unlisted", question: "Hello" });
    expect(rows(t).map((r) => r.name)).toEqual(["Life tips", "ag_unlisted"]);
  });

  it("an_ask_endue_ai_refused_reads_as_failed_with_why", () => {
    const why = "This week's usage is used up. It resets on Monday.";
    for (const answerFirst of [true, false]) {
      const { t, store, start } = turns();
      listed(store);
      const turn = t.begin("ask Life tips what it can do");
      turn.step(ask("c1"));
      const answer = start(ASK, { agentId: "ag_life", question: "What can you do?" });
      const refused = {
        agentId: "ag_life",
        conversationId: "cnv_1",
        state: "failed",
        message: why,
      };
      // The command answers, and the brain's tool result is ok either way: the call returned.
      if (answerFirst) answer(refused);
      turn.step(back("c1"));
      if (!answerFirst) answer(refused);
      const [row] = rows(t);
      expect(row, `answer first: ${answerFirst}`).toMatchObject({
        name: "Life tips",
        state: "failed",
      });
      expect(row?.say).toContain(why);
      expect(t.card.el.querySelector(".turn-row svg")).toBeNull();
    }
  });
});

// #1322 (JV-25): whoever follows how far along she is hears the turn, and her word on it is no row.
describe("her turn and its progress", () => {
  it("tells the watcher each turn, her answer and the end, and keeps desk.eris.progress off the rows", () => {
    const heard: string[] = [];
    const store = new Store(emptyState("en"));
    const ctx = {
      store,
      ticker: { now: () => 0 },
      bridge: { brain: {} },
      eris: { setState: vi.fn() },
      runtime: { commands: { watchRuns: () => () => undefined } },
    } as unknown as ShellCtx;
    const t = mountTurns(ctx, undefined, () => ({
      begin: (spoken) => heard.push(`begin:${spoken}`),
      answering: () => heard.push("answering"),
      end: () => heard.push("end"),
      work: (rows) => heard.push(`work:${rows.length}`),
    }));
    document.body.append(t.card.el);
    const turn = t.begin("sort my mail", [], true);
    turn.step({ kind: "tool", callId: "p1", command: "desk.eris.progress", provider: "desk" });
    expect(t.card.el.querySelectorAll(".turn-row")).toHaveLength(0);
    turn.step(tool("c1", "Latest mail"));
    expect(t.card.el.querySelectorAll(".turn-row")).toHaveLength(1);
    turn.hooks.answer?.("");
    turn.hooks.answer?.("Sorted.");
    turn.end({ text: "Sorted." });
    expect(heard).toEqual(["begin:true", "answering", "end"]);
  });
});

describe("each task keeps its own runs (ADR 0758)", () => {
  it("gives her plan and handed work to the turn whose call it was, not to the newest", () => {
    const { t, store, start } = turns();
    const older = t.begin("plan my week");
    const newer = t.begin("hand the tests to Codex");
    const progress = (callId: string): BrainStep => ({
      kind: "tool",
      callId,
      command: "desk.eris.progress",
      provider: "desk",
    });
    // The older turn tells its plan while the newer one is on her card.
    older.step(progress("p1"));
    start("desk.eris.progress", { total: 3, done: 1, step: "reading the calendar" })({});
    older.step({ ...progress("p1"), kind: "tool-result", ok: true });
    // The newer turn hands work off; the run is heard before its step this time.
    const answer = start("desk.eris.delegate", { tasks: [] });
    newer.step({ kind: "tool", callId: "d1", command: "desk.eris.delegate", provider: "desk" });
    answer({ batch: "batch-9" });
    const [a, b] = store.get().erisTasks;
    expect(a?.plan).toEqual({ total: 3, done: 1, step: "reading the calendar" });
    expect(a?.steps).toEqual([]);
    expect(a?.batches).toBeUndefined();
    expect(b?.plan).toBeUndefined();
    expect(b?.batches).toEqual(["batch-9"]);
  });
});

describe("her lines of work (ADR 0779)", () => {
  it("sends a line that says it comes after a task after that task's last turn", () => {
    const { t, store } = turns();
    const mail = t.begin("메일 정리해 줘");
    mail.hooks.started?.("t1");
    const other = t.begin("창 정리해 줘");
    other.hooks.started?.("t2");
    const next = t.begin("1번 끝나면 요약해서 보내 줘");
    expect(next.hooks.after).toBe("t1");
    next.hooks.started?.("t3");
    // The one after it waits for the last turn in the line.
    const last = t.begin("1번 끝나면 그다음 창도 닫아 줘");
    expect(last.hooks.after).toBe("t3");
    expect(store.get().erisTasks.map((x) => [x.n, x.follows])).toEqual([
      [1, undefined],
      [2, undefined],
      [1, 1],
      [1, 1],
    ]);
    // A line that comes after nothing runs as it comes.
    expect(t.begin("날씨 알려 줘").hooks.after).toBeUndefined();
  });

  it("joins her task to the line of the request she waits for", () => {
    const { t, store, start } = turns();
    const mail = t.begin("메일 정리해 줘");
    mail.hooks.started?.("t1");
    const ask = t.begin("중요한 것만 요약해 줘");
    ask.hooks.started?.("t2");
    ask.step({ kind: "tool", callId: "a1", command: "desk.eris.after", provider: "desk" });
    start("desk.eris.after", { turn: "t1" });
    const joined = store.get().erisTasks.find((x) => x.turnId === "t2");
    expect(joined).toMatchObject({ n: 1, follows: 1 });
  });
});

describe("a computer call in another app", () => {
  it("is that app's row once the desk runs it, as her Mac commands are (ADR 0790)", () => {
    const { t, start } = turns();
    const turn = t.begin("Reply to Mina in Mail");
    const call = (callId: string, command: string, provider: string): BrainStep => ({
      kind: "tool",
      callId,
      command,
      provider,
      title: command,
    });
    turn.step(call("c1", "desk.apple-mail.find", "desk"));
    turn.step(call("c2", "endue.computer.click", "endue.computer"));
    start("endue.computer.click", { app: "com.apple.mail", window: 31, x: 10, y: 20 });
    const names = [...t.card.el.querySelectorAll(".turn-row .turn-name")].map((n) => n.textContent);
    expect(names).toEqual(["Mail"]);
  });

  it("is the app its answer reached when the call named none (ADR 0792)", () => {
    const { t, start } = turns();
    const turn = t.begin("Press Send in Safari");
    turn.step({
      kind: "tool",
      callId: "c1",
      command: "endue.computer.click",
      provider: "endue.computer",
      title: "Computer: Click",
    });
    const answer = start("endue.computer.click", { element: { pid: 412, path: [0, 2] } });
    const names = () =>
      [...t.card.el.querySelectorAll(".turn-row .turn-name")].map((n) => n.textContent);
    const before = names();
    answer({ summary: "AXPress in Safari", app: { name: "Safari", pid: 412 } });
    expect(names()).not.toEqual(before);
    expect(names()).toEqual(["Safari"]);
  });

  it("on the iPhone is the iPhone's row, and what its tool is at is her task's (ADR 0954)", () => {
    const { t, start, store } = turns();
    const says = (step: string, caller?: string) => start("desk.eris.progress", { step }, caller);
    const plan = () => store.get().erisTasks[0]?.plan;
    const turn = t.begin("배달한끼에서 지난번 김치찌개 다시 담아 줘");
    // Before her own run, an app's word on how far it is belongs to no task of hers.
    says("iPhone 미러링 여는 중", "endue.computer");
    const phone = "endue.computer.phone";
    turn.step({
      kind: "tool",
      callId: "c1",
      command: phone,
      provider: "endue.computer",
      title: "",
    });
    const answer = start(phone, { app: "배달한끼" });
    expect(plan()).toBeUndefined();
    says("배달한끼에서 찾는 중", "endue.computer");
    expect(plan()).toEqual({ step: "배달한끼에서 찾는 중" });
    says("장난", "example.other");
    expect(plan()).toEqual({ step: "배달한끼에서 찾는 중" });
    answer({ app: { name: "iPhone 미러링", bundleId: "com.apple.ScreenContinuity" } });
    const names = [...t.card.el.querySelectorAll(".turn-row .turn-name")].map((n) => n.textContent);
    expect(names).toEqual(["iPhone"]);
  });
});
