// A desk whose person writes from their messenger (ADR 0960), for this folder's tests: the real talk
// line, her questions and her island on a manual clock; a core that records what goes to the chat and
// says what comes from it; a brain whose turn the test drives. Not a test file itself.
import type { BridgeEvent, MessengerLineData, PermApprovalData } from "@endue-ai/bridge";
import { vi } from "vitest";
import type { Attention } from "../attention/state";
import type { BrainReply, BrainStep, BrainTurnHooks } from "../bridge/types";
import { ManualClock } from "../clock";
import { mountAsks } from "../eris/ask-mount";
import type { HudAct, HudView } from "../eris/hud";
import { mountHud } from "../eris/hud-mount";
import { trackOn } from "../eris/tasks";
import { mountComposer } from "../shell/Composer";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountMessenger } from "./mount";

export interface Turn {
  text: string;
  desk: { afar?: { via: string; locked?: boolean } };
  step(step: Partial<BrainStep> & { command: string }): void;
  hooks: BrainTurnHooks;
  end(reply: BrainReply): Promise<void>;
  fail(): Promise<void>;
}
type Sent = { method: string; params: Record<string, unknown> };

export interface ChatDesk {
  ctx: ShellCtx;
  store: Store;
  clock: ManualClock;
  /** What went to the chat, in order: messenger.send and messenger.edit. */
  chat: Sent[];
  /** The words of her messages, in order. */
  words(): string[];
  /** How often she showed that she writes. */
  typing(): number;
  /** Every view of her island, the last one now. */
  island: (HudView | null)[];
  turns: Turn[];
  answers: { approvalId: string; answer: string }[];
  /** The person writes, or presses a button of hers. */
  write(text: string, more?: Partial<MessengerLineData>): Promise<number>;
  press(message: number, choice: string): Promise<void>;
  tell(event: BridgeEvent): Promise<void>;
  /** A call of `turn` held for approval. */
  hold(id: string, data: Partial<PermApprovalData>): Promise<void>;
  advance(ms: number): Promise<void>;
  fails: Set<string>;
  replay?: { seconds: number; frames: number };
  dispose(): void;
}

export const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

export function chatDesk(options: { lang?: "ko" | "en"; listen?: boolean } = {}): ChatDesk {
  const lang = options.lang ?? "ko";
  const store = new Store({ ...sampleState(lang, 0), agents: [], localAgents: [], erisTasks: [] });
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const root = document.body.appendChild(document.createElement("div"));
  root.className = "shell";
  const clock = new ManualClock();
  const listeners = new Set<(event: BridgeEvent) => void>();
  const acts = new Set<(act: HudAct) => void>();
  const desk = {
    chat: [] as Sent[],
    island: [] as (HudView | null)[],
    turns: [] as Turn[],
    answers: [] as { approvalId: string; answer: string }[],
    fails: new Set<string>(),
  } as unknown as ChatDesk;
  let typing = 0;
  let message = 100;
  const call = async (method: string, params: Record<string, unknown>) => {
    if (desk.fails.has(method)) throw new Error(`${method} failed`);
    if (method === "messenger.typing") typing += 1;
    if (method === "messenger.send" || method === "messenger.edit")
      desk.chat.push({ method, params });
    if (method === "messenger.send") {
      if (params.film && desk.fails.has("film")) throw new Error("no video");
      message += 1;
      return { messageId: message };
    }
    if (method === "perm.approve") {
      const { approvalId, answer } = params as { approvalId: string; answer: string };
      desk.answers.push({ approvalId, answer });
      return {};
    }
    if (method === "computer.replays.get") {
      if (!desk.replay) throw new Error("not_found");
      return { replay: { id: params.id, ...desk.replay }, steps: [], frames: [] };
    }
    return { approvals: [], routines: [], held: [], delivered: 0 };
  };
  const core = {
    call,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const say = (
    text: string,
    onStep: ((step: BrainStep) => void) | undefined,
    seen: Turn["desk"],
    hooks: BrainTurnHooks,
  ) =>
    new Promise<BrainReply>((resolve, reject) => {
      let calls = 0;
      hooks.started?.(`t${desk.turns.length + 1}`);
      desk.turns.push({
        text,
        desk: seen,
        hooks,
        step: (step) => {
          const callId = step.callId ?? `c${++calls}`;
          onStep?.({ kind: "tool", provider: "desk.apple-mail", ...step, callId });
        },
        end: async (reply) => {
          resolve(reply);
          await settle();
        },
        fail: async () => {
          reject(new Error("offline"));
          await settle();
        },
      });
    });
  const state = { listen: options.listen ?? true, active: [] };
  const attention = {
    now: () => state,
    watch: () => () => {},
    holds: () => false,
  } as unknown as Attention;
  const ctx = {
    store,
    wm,
    platform: "mac",
    attention,
    runtime: {
      commands: { list: () => [], has: () => false, define: () => () => {}, run: vi.fn() },
      settings: { get: (_: string, fallback: unknown) => fallback, onChange: () => () => {} },
      notify: vi.fn(),
      shortcuts: { focused: null },
    },
    bridge: {
      brain: { say },
      hud: {
        show: (view: HudView | null) => desk.island.push(view),
        acts: (listener: (act: HudAct) => void) => {
          acts.add(listener);
          return () => acts.delete(listener);
        },
      },
    },
    eris: {
      say: vi.fn(),
      fail: vi.fn(),
      setState: (to: Parameters<ShellCtx["eris"]["setState"]>[0]) =>
        store.set((s) => ({ eris: { ...s.eris, state: to } })),
      turn: (line: string) => {
        const task = trackOn(ctx, line, false);
        return {
          step: task.step,
          hooks: { started: task.named, needs: task.needs },
          end: task.end,
        };
      },
    },
    ticker: Object.assign(clock, {
      animate: () => Promise.resolve(),
      add: () => () => {},
    }),
    reduced: () => true,
    wall: () => clock.now(),
    keyOf: () => undefined,
    tr: (key: string) => key,
  } as unknown as ShellCtx;
  const offs = [
    mountComposer(root, ctx),
    mountHud(ctx, () => {}).dispose,
    mountAsks(ctx, core as never, { speak: () => null, random: () => 0.5 }),
    mountMessenger(ctx, core as never),
  ];
  const tell = async (event: BridgeEvent) => {
    for (const listener of [...listeners]) listener(event);
    await settle();
  };
  return Object.assign(desk, {
    ctx,
    store,
    clock,
    typing: () => typing,
    words: () => desk.chat.filter((c) => c.method === "messenger.send").map((c) => c.params.text),
    tell,
    write: async (text: string, more: Partial<MessengerLineData> = {}) => {
      message += 1;
      const messageId = message;
      const data = { kind: "text", messageId, text, ...more } as MessengerLineData;
      await tell({ event: "messenger.line", data });
      return messageId;
    },
    press: (at: number, choice: string) =>
      tell({ event: "messenger.line", data: { kind: "choice", messageId: at, choice } }),
    hold: async (id: string, data: Partial<PermApprovalData>) => {
      desk.turns.at(-1)?.hooks.needs?.(id, true);
      await tell({
        event: "perm.approval",
        data: {
          approvalId: id,
          caller: "agent:eris",
          action: "cmd.invoke",
          target: "desk.apple-mail.send",
          risk: "send",
          turn: `t${desk.turns.length}`,
          ...data,
        } as PermApprovalData,
      });
    },
    advance: async (ms: number) => {
      clock.advance(ms);
      await settle();
    },
    dispose: () => {
      for (const off of offs) off();
      root.remove();
    },
  }) as ChatDesk;
}
