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
  const store = new Store(emptyState("en"));
  const ctx = {
    store,
    ticker: { now: () => 0 },
    bridge: { brain: { stop }, studio: { open } },
    eris: { setState },
    runtime: {
      commands: {
        watchRuns: (w: Watcher) => {
          watchers.push(w);
          return () => undefined;
        },
      },
    },
  } as unknown as ShellCtx;
  const t = mountTurns(ctx);
  document.body.append(t.card.el);
  /** The desk runs `id` as her call and answers it with `result`. */
  const runs = (id: string, result: unknown) => {
    for (const w of watchers) w({ id, args: {}, caller: "agent:eris" })?.(result);
  };
  return { t, stop, setState, store, runs, open };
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
  it("follows_the_receipt_after_the_turn_ends_and_leaves_with_the_next_turn", () => {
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
        { ...row, state: "failed", text: "The run timed out.", conversationUrl: "u" },
        older,
      ],
    });
    expect(names()).toEqual(["Hardware=failed"]);
    expect(t.card.el.querySelector(".turn-helper-note")?.textContent).toBe("The run timed out.");
    t.card.el.querySelector<HTMLButtonElement>('.turn-helper [data-act="conversation"]')?.click();
    expect(open).toHaveBeenCalledExactlyOnceWith("u");
    t.begin("thanks");
    store.set({ helpers: [{ ...row, state: "done", text: "Hi!" }, older] });
    expect(names()).toEqual([]);
  });
});
