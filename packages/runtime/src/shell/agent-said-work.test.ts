// @vitest-environment jsdom
// The bubble while an agent works on a line the talk line sent it, and when it asks (ADR 0797):
// the line sent, how long it has worked, the tools it used and the line it writes, changed at most
// once a second, with Stop; what an endue agent asks comes with its card's answers as buttons,
// "answer in my words" where words answer it, and a hint once Eris has asked it too.
import type { LocalAgent, LocalAgentRun, StudioAgent, StudioQuestion } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { asksFor } from "../eris/asks";
import { heldWindows } from "../wm/host";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountAgentFloats } from "./agent-floats";
import { WRITING_MS } from "./agent-said-bubble";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { saidIdOf } from "./talk-sends";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

const MIRA = "endue-agent:a_mira";

function setup() {
  const shell = document.createElement("div");
  shell.className = "shell";
  document.body.append(shell);
  const store = new Store({
    ...emptyState("ko"),
    localAgents: [{ id: "codex", name: "Codex" } as LocalAgent],
  });
  store.set((s) => ({
    endue: { ...s.endue, agents: [{ id: "a_mira", name: "Mira" } as StudioAgent] },
  }));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const clock = new ManualClock();
  const ticker = new Ticker(clock);
  const run = vi.fn().mockResolvedValue({ runId: "r1", state: "stopped" });
  const answer = vi.fn(async (r: { conversationId: string }) => ({
    conversationId: r.conversationId,
  }));
  const ctx = {
    store,
    wm,
    held: heldWindows(),
    ticker,
    reduced: () => true,
    tr: (key: string) => key,
    runtime: {
      shortcuts: { focused: null },
      focusSurface: () => {},
      followSurface: () => {},
      commands: { run },
    },
    bridge: {
      agents: { card: async () => ({}) },
      studio: { thread: { answer, stop: vi.fn(), onEvent: () => () => {} } },
    },
  } as unknown as ShellCtx;
  cleanups.push(mountAgentFloats(shell, ctx), () => ticker.dispose());
  const bubble = () => shell.querySelector<HTMLElement>(".agent-float-said");
  const part = (selector: string) => bubble()?.querySelector<HTMLElement>(selector);
  const texts = (selector: string) =>
    [...(bubble()?.querySelectorAll<HTMLElement>(selector) ?? [])].map((el) => el.textContent);
  return { store, clock, run, answer, bubble, part, texts };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

const running = (text: string, tools: number) =>
  ({
    runId: "r1",
    agent: "codex",
    state: "running",
    text,
    tools,
    startedAt: "2026-12-17T00:00:00.000Z",
  }) as LocalAgentRun;

describe("the bubble while an agent works", () => {
  it("shows the line sent, how long, the tools used, the line it writes, and Stop", async () => {
    const { store, clock, run, bubble, part, texts } = setup();
    store.set({
      floats: [{ view: "local:codex" }],
      agentSends: [
        {
          view: "local:codex",
          line: "로그인이 가끔 풀리는 버그 원인 찾아줘",
          state: "working",
          at: 0,
          runId: "r1",
        },
      ],
      localRuns: [running("좋아요.\n`auth/session.ts`에서 토큰을 갱신하는 부분을 보고", 6)],
    });
    await settle();
    expect(bubble()?.dataset.state).toBe("working");
    expect(bubble()?.hasAttribute("data-unread"), "work is not an answer").toBe(false);
    expect(part(".agent-float-said-sent")?.textContent).toBe(
      "↳ 로그인이 가끔 풀리는 버그 원인 찾아줘",
    );
    expect(part(".agent-float-said-chip")?.textContent).toBe("일하는 중");
    expect(part(".agent-float-said-meta")?.textContent).toBe("0초");
    expect(texts(".agent-float-said-tool")).toEqual(["도구 6번"]);
    expect(part(".agent-float-said-stop")?.textContent, "an icon alone").toBe("");
    expect(part(".agent-float-said-stop")?.title).toBe("멈추기");
    expect(part(".agent-float-said-stop")?.getAttribute("aria-label")).toBe("멈추기");
    expect(part(".agent-float-said-line")?.textContent).toBe(
      "auth/session.ts에서 토큰을 갱신하는 부분을 보고",
    );
    expect(part('[data-act="reply"]')?.hidden, "nothing to reply to yet").toBe(true);
    clock.advance(18_000);
    expect(part(".agent-float-said-meta")?.textContent).toBe("18초");
    // What it writes changes at most once a second.
    store.set({ localRuns: [running("첫 줄", 7)] });
    await settle();
    expect(part(".agent-float-said-line")?.textContent).toBe("첫 줄");
    store.set({ localRuns: [running("첫 줄\n둘째 줄", 7)] });
    await settle();
    expect(part(".agent-float-said-line")?.textContent).toBe("첫 줄");
    clock.advance(WRITING_MS);
    expect(part(".agent-float-said-line")?.textContent).toBe("둘째 줄");
    part(".agent-float-said-stop")?.click();
    await settle();
    expect(run).toHaveBeenCalledWith("desk.agents.stop", { runId: "r1" });
    expect(store.get().agentSends).toEqual([]);
    expect(bubble()?.hidden).toBe(true);
  });
});

const APPROVAL: StudioQuestion = {
  correlationId: "call_1",
  kind: "approval",
  text: "fix/session-expiry 브랜치로 PR을 열까요?",
  options: [
    { value: "approve", label: "PR 열어줘" },
    { value: "deny", label: "아직 두기" },
  ],
  multi: false,
  approve: "approve",
  safe: "deny",
  always: true,
};

const asking = (question: StudioQuestion) => ({
  floats: [{ view: MIRA }],
  agentSends: [
    {
      view: MIRA,
      line: "PR 올려줘",
      state: "asks" as const,
      at: 0,
      said: question.text,
      conversationId: "c1",
      question,
    },
  ],
});

describe("the bubble when an agent asks", () => {
  it("answers with its card's buttons, and shows the run the answer resumes", async () => {
    const { store, answer, bubble, part, texts } = setup();
    store.set(asking(APPROVAL));
    await settle();
    expect(bubble()?.dataset.state).toBe("asks");
    expect(bubble()?.hasAttribute("data-unread")).toBe(true);
    expect(texts(".agent-float-said-choice")).toEqual(["PR 열어줘", "아직 두기"]);
    expect(part(".agent-float-said-choice")?.classList.contains("btn-primary")).toBe(true);
    part('.agent-float-said-choice[data-value="approve"]')?.click();
    await settle();
    expect(answer).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "c1",
        correlationId: "call_1",
        selected: "approve",
      }),
    );
    expect(bubble()?.dataset.state).toBe("working");
    expect(part(".agent-float-said-sent")?.textContent).toBe("↳ PR 열어줘");
    expect(part(".agent-float-said-choices")?.hidden).toBe(true);
  });

  it("answers in my words on the talk line, and says Eris asks it too once she has", async () => {
    const { store, part, texts } = setup();
    const choice: StudioQuestion = {
      ...APPROVAL,
      kind: "choice",
      text: "어느 캘린더에 넣을까요?",
      options: [
        { value: "work", label: "업무" },
        { value: "home", label: "개인" },
      ],
      recommended: "work",
    };
    store.set(asking(choice));
    await settle();
    expect(texts(".agent-float-said-choice")).toEqual(["업무", "개인"]);
    expect(part(".agent-float-said-own")?.title).toBe("직접 답하기…");
    expect(part(".agent-float-said-hint")?.hidden).toBe(true);
    const asks = asksFor(store);
    const mine = asks.list()[0];
    if (!mine) throw new Error("Eris does not ask it");
    asks.put(mine);
    await settle();
    expect(part(".agent-float-said-hint")?.textContent).toBe("Eris에게 말로 답해도 돼요.");
    part(".agent-float-said-own")?.click();
    const send = store.get().agentSends[0];
    expect(store.get().talkTo).toBe(MIRA);
    expect(store.get().talkReply).toMatchObject({ view: MIRA, id: send && saidIdOf(send, "asks") });
    expect(store.get().composer.open).toBe(true);
  });
});
