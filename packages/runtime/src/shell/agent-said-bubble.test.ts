// @vitest-environment jsdom
// The answer bubble as the person reads it (ADR 0796): a dot while it is not seen, here and on the
// agent's avatar; under the pointer it opens in place with the whole reply and its actions, and is
// seen; left, it folds to its chip; its close button puts it away until the next answer; Reply
// sends the talk line to the agent following that answer; Copy takes the whole reply; its time
// reads again as minutes pass.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { heldWindows } from "../wm/host";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountAgentFloats } from "./agent-floats";
import { windowShowing } from "./agent-ref";
import { LEAVE_MS, PEEK_MS } from "./agent-said-bubble";
import { saidUnread, unreadViews } from "./agent-said-marks";
import { FOLD_MS } from "./agent-said-mount";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const ANSWER = [
  "좋아요, 살펴볼게요.",
  "",
  "원인은 토큰 만료를 초 단위로 비교한 거예요.",
  "",
  "- `auth/session.ts` 48행",
  "- 재현 테스트 1개 추가",
].join("\n");

function setup() {
  const shell = document.createElement("div");
  shell.className = "shell";
  document.body.append(shell);
  const store = new Store({
    ...emptyState("ko"),
    localAgents: [{ id: "codex", name: "Codex" } as LocalAgent],
  });
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const clock = new ManualClock();
  const ticker = new Ticker(clock);
  const ctx = {
    store,
    wm,
    held: heldWindows(),
    ticker,
    reduced: () => true,
    tr: (key: string) => key,
    runtime: { shortcuts: { focused: null }, focusSurface: () => {}, followSurface: () => {} },
    bridge: { agents: { card: async () => ({}) } },
  } as unknown as ShellCtx;
  cleanups.push(mountAgentFloats(shell, ctx), () => ticker.dispose());
  const bubble = () => shell.querySelector<HTMLElement>(".agent-float-said");
  const part = (selector: string) => bubble()?.querySelector<HTMLElement>(selector);
  const answer = (at: number, text = ANSWER) =>
    store.set({
      floats: [{ view: "local:codex" }],
      agentSends: [
        {
          view: "local:codex",
          line: "왜?",
          state: "working",
          at,
          runId: `r${at}`,
          sessionId: "s-7",
        },
      ],
      localRuns: [
        {
          runId: `r${at}`,
          agent: "codex",
          state: "done",
          text,
          sessionId: "s-7",
          startedAt: "2026-12-17T00:00:00.000Z",
          endedAt: "2026-12-17T00:00:42.000Z",
        } as LocalAgentRun,
      ],
    });
  const advance = async (ms: number) => {
    clock.advance(ms);
    await settle();
  };
  return { shell, store, bubble, part, answer, advance };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const fire = (el: HTMLElement | null | undefined, type: string) =>
  el?.dispatchEvent(new Event(type, { bubbles: false }));

describe("an agent's answer bubble", () => {
  it("is new until the pointer rests on it, opens in place there, and folds once left", async () => {
    const { store, bubble, part, answer, advance } = setup();
    answer(0);
    await settle();
    expect(part(".agent-float-said-line")?.textContent).toBe(
      "원인은 토큰 만료를 초 단위로 비교한 거예요.",
    );
    expect(bubble()?.hasAttribute("data-unread")).toBe(true);
    expect(saidUnread(store.get(), "local:codex")).toBe(true);
    expect(unreadViews(store.get())).toEqual(["local:codex"]);
    fire(bubble(), "pointerenter");
    await advance(PEEK_MS);
    expect(bubble()?.hasAttribute("data-peek")).toBe(true);
    // The whole reply, in its shape: its paragraphs and its list.
    expect([...(part(".agent-float-said-full")?.querySelectorAll("li") ?? [])].length).toBe(2);
    expect(part(".agent-float-said-full code")?.textContent).toBe("auth/session.ts");
    expect(bubble()?.hasAttribute("data-unread")).toBe(false);
    expect(unreadViews(store.get())).toEqual([]);
    fire(bubble(), "pointerleave");
    await advance(LEAVE_MS);
    expect(bubble()?.hasAttribute("data-peek")).toBe(false);
    expect(bubble()?.dataset.mode, "whole a moment after it was left").toBe("full");
    await advance(FOLD_MS + 100);
    expect(bubble()?.dataset.mode).toBe("folded");
    // The next answer is new again.
    answer(5_000, "다 고쳤어요.");
    await settle();
    expect(bubble()?.dataset.mode).toBe("full");
    expect(bubble()?.hasAttribute("data-unread")).toBe(true);
  });

  it("goes with its close button, until the next answer", async () => {
    const { store, bubble, part, answer } = setup();
    answer(0);
    await settle();
    part(".agent-float-said-close")?.click();
    await settle();
    expect(bubble()?.hidden).toBe(true);
    expect(store.get().agentSaidMarks["local:codex"]).toEqual({ id: "send:0", gone: true });
    expect(store.get().agentSends, "nothing opened, the line is still there").toHaveLength(1);
    answer(9);
    await settle();
    expect(bubble()?.hidden).toBe(false);
  });

  it("replies into the session the answer is in, with the talk line open on the agent", async () => {
    const { store, part, answer } = setup();
    answer(0);
    await settle();
    part('[data-act="reply"]')?.click();
    await settle();
    const s = store.get();
    expect(s.talkTo).toBe("local:codex");
    expect(s.composer.open).toBe(true);
    expect(s.talkReply).toEqual({
      view: "local:codex",
      id: "send:0",
      gist: "원인은 토큰 만료를 초 단위로 비교한 거예요.",
      sessionId: "s-7",
    });
    expect(windowShowing(s, "local:codex"), "no window opened").toBeUndefined();
  });

  it("copies the whole reply", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { part, answer } = setup();
    answer(0);
    await settle();
    part('[data-act="copy"]')?.click();
    await settle();
    expect(writeText).toHaveBeenCalledWith(ANSWER);
    expect(part('[data-act="copy"]')?.title).toBe("복사했어요");
    expect(part('[data-act="copy"] svg')?.dataset.icon).toBe("check");
  });

  it("says how long ago it came, again as the minutes pass", async () => {
    const { part, answer, advance } = setup();
    answer(0);
    await settle();
    expect(part(".agent-float-said-meta")?.textContent).toBe("방금 · 42.0초");
    await advance(150_000);
    expect(part(".agent-float-said-meta")?.textContent).toBe("2분 전 · 42.0초");
  });
});
