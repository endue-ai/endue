/**
 * What the person promises in one call, from the first promise to the last word (ADR 0951):
 * `preparing.ts` makes each thing while the call goes on, and `finish` asks to send them once it
 * ended (`sending.ts`). What there was nothing to make for, or could not be made, goes on to the
 * call's to-dos.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import { herVoice } from "../eris/her-voice";
import { hudFor } from "../eris/hud-mount";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { readsOf } from "../feed/reads";
import type { Answer, AskRequest } from "../propose/asker";
import type { ShellCtx } from "../shell/context";
import type { Session } from "../subtitles/session";
import { promisedText } from "./copy";
import { Preparing } from "./preparing";
import { FOLDERS } from "./related";
import { Sending } from "./sending";

type Ctx = Pick<ShellCtx, "store" | "runtime" | "bridge" | "eris" | "ticker" | "wall" | "reduced">;

export interface CallPromises {
  /** Whether anything was promised. */
  any(): boolean;
  /** What is done or on its way, in the call's own words: no to-dos of its summary. */
  done(): string[];
  /** What is left to do: nothing to make, or it could not be made. */
  left(): string[];
  /** The call ended: ask to send what is ready, once all of it is. */
  finish(after: () => string | undefined): Promise<void>;
}

/** Ask once for what the drafts are written from: the calendar's events and the earlier files. */
export async function askToRead(core: BridgeClient, lang: () => Language): Promise<void> {
  await readsOf(core, lang).allowed("event");
  await core
    .call("perm.request", {
      permission: { permission: "fs:read", paths: [...FOLDERS] },
      reason: promisedText(lang(), "files"),
    })
    // Without them a draft has only the call to go by, and leaves blank what it did not say.
    .catch(() => {});
}

/** Hear and prepare what the person promises in `session`, the subtitles of one call. */
export function promisesIn(
  ctx: Ctx,
  core: BridgeClient,
  session: Session,
  how: {
    ask(request: AskRequest): Promise<Answer>;
    theirs(): Language;
    from?: string;
  },
): CallPromises {
  const lang = (): Language => ctx.store.get().lang;
  const reads = readsOf(core, lang);
  const from = how.from ? { from: how.from } : {};
  const preparing = new Preparing({
    ctx,
    core,
    reads,
    ask: how.ask,
    theirs: how.theirs,
    ...from,
    lines: () => session.said(),
    call: () => {
      const over = session.over();
      return over && { x: over.x, y: over.y, w: over.width, h: over.height };
    },
  });
  const aloud = voiceIf(() => mannerOf(ctx.store.get()).voice, herVoice(ctx));
  const tell = (line: string, problem: boolean) => {
    ctx.eris.say(line);
    hudFor(ctx.store)?.said(line, problem);
    aloud(line, lang());
  };
  void session.listen(preparing);
  const inState = (...states: string[]) =>
    preparing.items.filter((item) => states.includes(item.state)).map((item) => item.promise.what);
  return {
    any: () => preparing.items.length > 0,
    done: () => inState("ready", "working"),
    left: () => inState("todo", "failed"),
    finish: async (after) => {
      await preparing.settled();
      new Sending({
        ctx,
        core,
        calendars: reads,
        preparing,
        theirs: how.theirs,
        ...from,
        add: (ask) => asksFor(ctx.store).add(ask),
        tell,
        after,
      }).ask();
    },
  };
}
