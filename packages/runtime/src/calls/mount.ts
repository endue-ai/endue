/**
 * Telephone calls Eris makes for the person (ADR 0966): her tool to make one and the command that
 * hangs up. "Stop everything" hangs up too. Mounted once by the shell; on a desk that cannot call,
 * the tool says what is missing.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import { herVoice } from "../eris/her-voice";
import { hudFor } from "../eris/hud-mount";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import type { Decode } from "../eris/voice-out";
import { createAsker } from "../propose/asker";
import type { ShellCtx } from "../shell/context";
import { Caller } from "./caller";
import { callsText } from "./copy";
import { save } from "./diary";
import { CALL, CALL_TOOL, call, HANG_UP, HANG_UP_TOOL } from "./tool";
import { CallVoice } from "./voice";

type Ctx = Pick<
  ShellCtx,
  "store" | "runtime" | "bridge" | "eris" | "ticker" | "wall" | "attention"
>;

export function mountCalls(
  ctx: Ctx,
  core: BridgeClient,
  options: { speak?: Parameters<typeof voiceIf>[1]; decode?: Decode } = {},
): () => void {
  const { store, attention } = ctx;
  const { speak = herVoice(ctx), decode } = options;
  const lang = () => store.get().lang;
  const cloud = ctx.bridge.voice?.cloud;
  const asker = createAsker(core);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, speak);
  /** What came of a call her turn no longer waits for. */
  const tell = (line: string, problem: boolean) => {
    if (!line) return;
    ctx.eris.say(line);
    hudFor(store)?.said(line, problem);
    if (attention && !attention.now().voice) return;
    if (aloud(line, lang())) attention?.spoke(line, ctx.wall());
  };
  const caller = new Caller({
    ctx,
    core,
    asks: asksFor(store),
    cloud,
    voice: cloud && new CallVoice(cloud, decode),
    ask: (request) => asker.ask(request),
    save: (errand, booking) => save(ctx, core, errand, booking),
  });
  const { commands } = ctx.runtime;
  const keywords = ["call", "phone", "book", "reserve", "eris", "전화", "예약", "통화"];
  const offs = [
    commands?.define(CALL, {
      title: () => callsText(lang(), "tool"),
      keywords,
      owner: "desk",
      run: (args) => call({ ctx, commands, caller, tell }, args),
      agent: CALL_TOOL,
    }),
    commands?.define(HANG_UP, {
      title: () => callsText(lang(), "hangUp"),
      keywords,
      owner: "desk",
      run: () => ({ ended: caller.stop() }),
      agent: HANG_UP_TOOL,
    }),
    core.onEvent((event) => {
      if (event.event === "brain.halted" && event.data.halted) caller.stop();
    }),
  ];
  return () => {
    caller.stop();
    for (const off of offs) off?.();
  };
}
