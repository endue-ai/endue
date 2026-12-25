/**
 * An order on the person's iPhone, looked after once Eris stopped at its payment (ADR 0954):
 * `desk.eris.phone-order` follows the mirror until the person's own press placed it, she says so, and
 * a promise of hers (ADR 0650) counts down to its arrival on her island and tells of it a little
 * before. The computer app calls it; agents do not get it.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { herVoice } from "../eris/her-voice";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { lengthText } from "../promise/copy";
import { hubFor } from "../promise/hub";
import { MINUTE } from "../promise/types";
import type { ShellCtx } from "../shell/context";
import { iphoneText } from "./copy";
import { type FollowDeps, follow } from "./follow";
import type { Line } from "./words";

export const ORDER = "desk.eris.phone-order";
const MIRROR = "com.apple.ScreenContinuity";
const SEE = { permission: "computer:see" } as const;
/** She tells of it this long before it arrives. */
export const BEFORE_MS = 5 * MINUTE;
/** The longest name an order goes by. */
const NAME = 60;

type Ctx = Pick<ShellCtx, "store" | "eris" | "wall" | "runtime" | "bridge">;
type Core = Pick<BridgeClient, "call" | "onEvent">;

export interface IphoneOptions {
  later?: FollowDeps["later"];
  /** Say a line aloud; her voice on this desk by default. */
  speak?: Parameters<typeof voiceIf>[1];
}

const timer: FollowDeps["later"] = (ms, run) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

/** The lines in the mirror's window; undefined while there is none. */
async function phoneLines(core: Core): Promise<Line[] | undefined> {
  const { apps } = await core.call("computer.apps.list", { scope: SEE });
  const mirror = apps.find((app) => app.bundleId === MIRROR);
  if (!mirror) return undefined;
  const { windows } = await core.call("computer.windows", { scope: SEE });
  const [window] = windows
    .filter((w) => w.pid === mirror.pid)
    .sort((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height);
  if (!window) return undefined;
  const read = await core.call("computer.screen.text", {
    target: { window: window.id },
    scope: SEE,
  });
  return read.lines;
}

export function mountIphone(ctx: Ctx, core: Core, options: IphoneOptions = {}): () => void {
  const { store } = ctx;
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));
  const hub = hubFor(store);
  let stop: (() => void) | undefined;

  const tell = (line: string) => {
    ctx.eris.say(line);
    // On her island whether Listening is on or not: the person looks at their phone's window.
    hub.show(line, ctx.wall(), true);
    aloud(line, lang());
  };

  /** It was placed: say so, and keep the time it arrives. */
  const placed = (about: string, at: number | undefined) => {
    const [said, now] = [lang(), ctx.wall()];
    const wait = at === undefined ? 0 : at - now;
    const early = wait > BEFORE_MS + MINUTE;
    const length = lengthText(said, early ? BEFORE_MS : wait, false);
    const here = iphoneText(said, "here", { about });
    const made =
      at === undefined
        ? undefined
        : hub.keeper?.add({
            kind: "timer",
            about,
            name: iphoneText(said, "arrives", { about }),
            lang: said,
            at,
            length: wait,
            say: early ? iphoneText(said, "near", { about, length }) : here,
            ...(early ? { before: BEFORE_MS, over: here } : {}),
          });
    // What was not taken is not promised.
    if (!made || !("pledge" in made)) tell(iphoneText(said, "ordered"));
    else tell(iphoneText(said, early ? "orderedBefore" : "orderedSoon", { length }));
  };

  const end = () => {
    stop?.();
    stop = undefined;
    hub.setTheirs(false);
  };
  const offs = [
    ctx.runtime.commands.define(ORDER, {
      title: () => iphoneText(lang(), "command"),
      owner: "desk",
      run: (args) => {
        const { about } = (args ?? {}) as { about?: unknown };
        const name = typeof about === "string" ? about.trim().slice(0, NAME) : "";
        if (!name) return { following: false };
        end();
        stop = follow({
          read: () => phoneLines(core),
          now: ctx.wall,
          later: options.later ?? timer,
          placed: (at) => placed(name, at),
          ended: end,
        });
        hub.setTheirs(true);
        return { following: true };
      },
    }),
    // The person stopped her: she does not look on either.
    core.onEvent((event) => {
      if (event.event === "computer.activity" && event.data.state === "stopped") end();
    }),
    end,
  ];
  return () => {
    for (const off of offs) off();
  };
}
