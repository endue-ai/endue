// @vitest-environment jsdom
/**
 * A line typed to her on her island, over other apps (`typeLine`), and what reaches it once the
 * desk is mounted with a shell that has one (`mountHud`): it goes the way the talk line's do, the
 * answer to her question first; it ends when its turn does, and fails when the brain never
 * answered, so the island can say so; the talk line keeps the words it holds.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { mountAsks } from "../eris/ask-mount";
import { asksFor } from "../eris/asks";
import type { HudAct, HudView } from "../eris/hud";
import { mountHud } from "../eris/hud-mount";
import { typeLine } from "../eris/lines";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { Store, sampleState } from "./state";

describe("a line typed on her island", () => {
  const brainSay = vi.fn();
  const erisSay = vi.fn();
  const run = vi.fn();
  const sent: Array<HudView | null> = [];
  /** Who hears the island's presses: more than one, as on the desk. */
  const heard = new Set<(act: HudAct) => void>();
  const press = (act: HudAct) => {
    for (const listener of [...heard]) listener(act);
  };
  let store: Store;
  let root: HTMLDivElement;
  let ctx: ShellCtx;
  let end: Array<() => void> = [];

  beforeEach(() => {
    sent.length = 0;
    heard.clear();
    brainSay.mockReset().mockResolvedValue({ text: "안녕하세요" });
    run.mockReset().mockResolvedValue(undefined);
    erisSay.mockReset();
    store = new Store({ ...sampleState("ko", 0), agents: [], localAgents: [] });
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    root = document.body.appendChild(document.createElement("div"));
    root.className = "shell";
    const clock = new ManualClock();
    ctx = {
      store,
      wm,
      runtime: {
        commands: { list: () => [], has: () => false, define: () => () => {}, run },
        settings: {
          get: (_key: string, fallback: unknown) => fallback,
          onChange: () => () => {},
        },
        notify: () => {},
        shortcuts: { focused: null },
      },
      bridge: {
        brain: { say: brainSay },
        hud: {
          show: (view: HudView | null) => sent.push(view),
          acts: (listener: typeof press) => {
            heard.add(listener);
            return () => heard.delete(listener);
          },
        },
      },
      eris: {
        say: erisSay,
        setState: (state: Parameters<ShellCtx["eris"]["setState"]>[0]) =>
          store.set((s) => ({ eris: { ...s.eris, state } })),
      },
      ticker: Object.assign(clock, { animate: () => Promise.resolve() }),
      reduced: () => true,
      wall: () => 0,
      keyOf: () => undefined,
      tr: (key: string) => `ko:${key}`,
    } as unknown as ShellCtx;
    const dispose = mountComposer(root, ctx);
    const { hud, dispose: letGo } = mountHud(ctx, () => {});
    const core = {
      onEvent: () => () => {},
      call: async () => ({ approvals: [], routines: [], held: [] }),
    };
    const asking = mountAsks(ctx, core as never, { speak: () => null });
    erisSay.mockImplementation((line: string) => hud.said(line));
    end = [dispose, asking, letGo];
  });

  afterEach(() => {
    for (const off of end) off();
    root.remove();
  });

  const held = () => root.querySelector("input") as HTMLInputElement;

  it("reaches the brain whole and shows her answer there, the talk line left as it is", async () => {
    held().value = "쓰다 만 말";
    press({ act: "say", text: " 3개 에이전트에게 인사남겨줘? " });
    expect(sent.at(-1)).toMatchObject({ ring: "working", rest: true });
    await vi.waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ line: "안녕하세요", typed: true, ring: "done" }),
    );
    expect(brainSay.mock.calls[0]?.[0]).toBe("3개 에이전트에게 인사남겨줘?");
    expect(held().value).toBe("쓰다 만 말");
    expect(store.get().composer.open).toBe(false);
  });

  it("says it did not work when the brain never answers, and takes the next line", async () => {
    brainSay.mockRejectedValueOnce(new Error("offline"));
    press({ act: "say", text: "안녕" });
    await vi.waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ ring: "problem", line: "ko:brainFailed" }),
    );
    press({ act: "say", text: "다시 안녕" });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ line: "안녕하세요" }));
  });

  it("answers her waiting question first, as a line typed on the desk does", async () => {
    const yes = vi.fn();
    const asks = asksFor(store);
    asks.add({ id: "approval:a1", kind: "approval", line: "보낼까요?", tier: 2, yes });
    asks.put(asks.list()[0] as never);
    expect(sent.at(-1)?.ring).toBe("asking");
    press({ act: "say", text: "응" });
    await vi.waitFor(() => expect(yes).toHaveBeenCalledOnce());
    expect(brainSay).not.toHaveBeenCalled();
  });

  it("runs a gesture as the talk line does, with no turn of the brain", async () => {
    await typeLine(store, "모두 멈춰");
    expect(run).toHaveBeenCalledOnce();
    expect(brainSay).not.toHaveBeenCalled();
  });

  it("turns Listening on once the microphone is allowed, and off, and says which", async () => {
    let allowed = false;
    (ctx.bridge as { perm?: unknown }).perm = { request: async () => allowed };
    press({ act: "listen" });
    await new Promise((done) => setTimeout(done, 0));
    expect(store.get().listening).toBe(false);
    expect(sent.at(-1)?.ear).toBe("off");
    allowed = true;
    press({ act: "listen" });
    await vi.waitFor(() => expect(sent.at(-1)?.ear).toBe("hearing"));
    press({ act: "listen" });
    expect(sent.at(-1)?.ear).toBe("off");
  });

  it("tells the desk that a line begins, on the talk line and on the island (ADR 0982)", () => {
    const begin = vi.fn();
    const bridge = ctx.bridge as { foresee?: { begin(): void } };
    const line = (open: boolean) => store.set({ composer: { open, text: "", selected: 0 } });
    // A desk whose core reads no line takes one all the same.
    line(true);
    line(false);
    press({ act: "type" });
    bridge.foresee = { begin };
    held().focus();
    expect(store.get().composer.open).toBe(true);
    expect(begin).toHaveBeenCalledOnce();
    held().value = "메일 보내줘";
    held().dispatchEvent(new Event("input", { bubbles: true }));
    expect(store.get().composer.text).toBe("메일 보내줘");
    line(false);
    expect(begin).toHaveBeenCalledOnce();
    line(true);
    press({ act: "type" });
    expect(begin).toHaveBeenCalledTimes(3);
    expect(brainSay).not.toHaveBeenCalled();
  });

  it("lists her tasks as they start and end", () => {
    const task = { key: 1, n: 1, line: "PDF 내보내기", spoken: false, startedAt: 0, calls: 0 };
    store.set({ erisTasks: [{ ...task, state: "running" } as never] });
    expect(sent.at(-1)?.work?.[0]?.what).toBe("PDF 내보내기");
    store.set({ erisTasks: [{ ...task, state: "done" } as never] });
    expect(sent.at(-1)?.work).toBeUndefined();
  });

  it("ends with the talk line: none is there to take a line", async () => {
    end.shift()?.();
    await expect(typeLine(store, "안녕")).rejects.toThrow();
    press({ act: "say", text: "안녕" });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ ring: "problem" }));
  });
});
