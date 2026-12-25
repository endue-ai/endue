// The person's desk with a telephone (ADR 0966), for this folder's tests: her real questions, her
// island and her calls over one manual clock, and a stand-in for the core that rings, carries what is
// said both ways and gives the brain's moves in order. Not a test file itself.
import type { BridgeEvent, EventItem, Language } from "@endue-ai/bridge";
import { vi } from "vitest";
import type { Attention } from "../attention/state";
import { ManualClock } from "../clock";
import { answerAsk, mountAsks } from "../eris/ask-mount";
import type { HudAct, HudView } from "../eris/hud";
import { mountHud } from "../eris/hud-mount";
import { useLines } from "../eris/lines";
import { trackOn } from "../eris/tasks";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { mountCalls } from "./mount";
import { CALL } from "./tool";

type Params = Record<string, unknown>;
type Handler = (args: unknown) => unknown;

/** Thursday, 24 December 2026, 14:24. */
export const NOW = new Date(2026, 11, 24, 14, 24).getTime();
/** How long a line of hers takes to say. */
export const SAYING = 1500;

const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const usual = {
  id: "1",
  kind: "event",
  title: "주간 회의",
  source: { connector: "desk.calendar", instance: "mac" },
  updatedAt: "2026-12-20T00:00:00Z",
  start: "2026-12-21T06:00:00Z",
  end: "2026-12-21T07:00:00Z",
  raw: { calendarId: "home" },
} as EventItem;

export class Desk {
  readonly clock = new ManualClock();
  readonly store: Store;
  readonly ctx: ShellCtx;
  /** Every view of her island, the last one now. */
  readonly island: (HudView | null)[] = [];
  /** What the call heard of her, in order. */
  readonly spoken: string[] = [];
  /** What the bridge was called with, but the voice's pieces. */
  readonly calls: { method: string; params: Params }[] = [];
  readonly ran: { id: string; args: Params }[] = [];
  /** The brain's next moves. */
  readonly moves: Params[] = [];
  readonly prompts: string[] = [];
  /** Lines the desk told after her turn was over. */
  readonly told: string[] = [];
  /** What call.check answers, and what fails. */
  check: Params = { needs: [], shown: "02-1234-5678" };
  readonly fails = new Set<string>();
  signedIn = true;
  /** Why endue AI does not say a line. */
  mute: string | undefined;
  contacts: unknown[] = [];
  #commands = new Map<string, Handler>();
  readonly #listeners = new Set<(event: BridgeEvent) => void>();
  readonly #acts = new Set<(act: HudAct) => void>();
  readonly #offs: (() => void)[] = [];
  #line = 0;
  #turn = 0;
  #task: ReturnType<typeof trackOn> | undefined;

  constructor(lang: Language = "ko") {
    const sample = sampleState(lang, 0);
    this.store = new Store({ ...sample, agents: [], localAgents: [], erisTasks: [] });
    const core = {
      call: (method: string, params: Params) => this.#call(method, params),
      onEvent: (listener: (event: BridgeEvent) => void) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    };
    const run = async (id: string, args: Params = {}) => {
      this.ran.push({ id, args });
      if (this.fails.has(id)) throw new Error(`${id} failed`);
      if (id === "desk.contacts.find") return { people: this.contacts, more: 0 };
      return this.#commands.get(id)?.(args) ?? {};
    };
    this.ctx = {
      store: this.store,
      platform: "mac",
      attention: {
        now: () => ({ voice: true, hud: true, active: [] }),
        watch: () => () => {},
        holds: () => false,
        spoke: vi.fn(),
      } as unknown as Attention,
      runtime: {
        commands: {
          list: () => [],
          has: () => true,
          define: (id: string, spec: { run: Handler }) => {
            this.#commands.set(id, spec.run);
            return () => this.#commands.delete(id);
          },
          run,
        },
        settings: { get: (_: string, fallback: unknown) => fallback, onChange: () => () => {} },
        notify: vi.fn(),
      },
      bridge: {
        hud: {
          show: (view: HudView | null) => this.island.push(view),
          acts: (listener: (act: HudAct) => void) => {
            this.#acts.add(listener);
            return () => this.#acts.delete(listener);
          },
        },
        voice: {
          cloud: {
            ready: async () => this.signedIn,
            speech: async (text: string) =>
              this.mute
                ? { ok: false, reason: this.mute }
                : { ok: true, format: "mp3", data: btoa(encodeURIComponent(text)) },
          },
        },
      },
      eris: { say: (line: string) => this.told.push(line), setState: vi.fn() },
      ticker: Object.assign(this.clock, { animate: () => Promise.resolve(), add: () => () => {} }),
      reduced: () => true,
      wall: () => NOW + this.clock.now(),
      keyOf: () => undefined,
      tr: (key: string) => key,
    } as unknown as ShellCtx;
    const decode = async (bytes: ArrayBuffer) => {
      this.spoken.push(decodeURIComponent(new TextDecoder().decode(bytes)));
      return { samples: new Float32Array(24).fill(0.1), sampleRate: 24_000 };
    };
    this.#offs.push(
      mountHud(this.ctx, () => {}).dispose,
      mountAsks(this.ctx, core as never, { speak: () => null, random: () => 0.5 }),
      mountCalls(this.ctx, core as never, { speak: () => null, decode }),
      useLines(this.store, async (line) => answerAsk(this.ctx, line)),
    );
  }

  get now(): HudView {
    return this.island.at(-1) as HudView;
  }

  /** The two lines of the call her island shows. */
  get lines(): string[] {
    return (this.now?.subtitles?.lines ?? []).map((l) => `${l.who}: ${l.text}`);
  }

  /** The calls of `method`. */
  of(method: string): Params[] {
    return this.calls.filter((c) => c.method === method).map((c) => c.params);
  }

  /** The person asks for it, and her turn calls the tool. */
  ask(args: Params): Promise<Params> {
    this.#task ??= trackOn(this.ctx, "토요일 저녁 7시, 소담 네 명 예약해 줘. 룸이면 좋고", true);
    this.#task.step({ kind: "tool", callId: "c1", command: CALL, provider: "desk" } as never);
    return this.run(CALL, args);
  }

  async run(id: string, args: Params = {}): Promise<Params> {
    return (await this.ctx.runtime.commands.run(id, args)) as Params;
  }

  async say(line: string): Promise<void> {
    await answerAsk(this.ctx, line);
    await settle();
  }

  async press(act: HudAct): Promise<void> {
    for (const listener of [...this.#acts]) listener(act);
    await settle();
  }

  /** The call goes on. */
  async changes(state: string, more: Params = {}): Promise<void> {
    await this.tell({ event: "call.changed", data: { call: "call-1", state, ...more } });
  }

  /** They say `text`. */
  async they(text: string): Promise<void> {
    const data = { captureId: "cap-1", text, final: true, line: this.#line++ };
    await this.tell({ event: "audio.heard", data });
    await this.pass(600);
  }

  async tell(event: { event: string; data: Params }): Promise<void> {
    for (const listener of [...this.#listeners]) listener(event as unknown as BridgeEvent);
    await settle();
  }

  /** Time passes, a tenth of a second at a time. */
  async pass(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 100) {
      this.clock.advance(Math.min(100, left));
      await settle();
    }
  }

  dispose(): void {
    for (const off of this.#offs) off();
  }

  async #call(method: string, params: Params): Promise<unknown> {
    if (method !== "call.say") this.calls.push({ method, params });
    if (this.fails.has(method)) throw Object.assign(new Error(`${method} failed`), { code: "x" });
    switch (method) {
      case "call.check":
        return this.check;
      case "call.start":
        return { call: "call-1" };
      case "call.say": {
        const { line, last } = params;
        if (last)
          this.clock.after(SAYING, () => {
            void this.tell({ event: "call.said", data: { call: "call-1", line, hushed: false } });
          });
        return {};
      }
      case "audio.capture.start":
        return { captureId: "cap-1" };
      case "brain.ask": {
        this.prompts.push(params.prompt as string);
        const turnId = `t-${++this.#turn}`;
        const structured = this.moves.shift();
        this.clock.after(300, () => {
          const data = { turnId, kind: "completed", ...(structured ? { structured } : {}) };
          void this.tell({ event: "brain.turn", data });
        });
        return { turnId };
      }
      case "perm.request":
        return { granted: true };
      case "data.query":
        return { items: [usual] };
      case "store.get":
        return { value: null };
      default:
        return { approvals: [], routines: [], held: [] };
    }
  }
}
