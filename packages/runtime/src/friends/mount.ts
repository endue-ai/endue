/**
 * Friends' Erises on the desk (ADR 0963): Eris's tool to make an appointment with one, what theirs
 * ask of this person, who wants to be a friend, and the appointments a restart left open; and the
 * apps used together with friends (ADR 0964, `apps/`). Nothing is read and nobody is reached until
 * the person turns it on in Settings. Mounted once by the shell; a desk that cannot serve friends.*
 * mounts it to no effect.
 */
import type { BridgeClient, FriendsStatus } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import { herVoice } from "../eris/her-voice";
import { hudFor } from "../eris/hud-mount";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { trackOn } from "../eris/tasks";
import type { ShellCtx } from "../shell/context";
import { mountTogether } from "./apps/mount";
import { AskedFor } from "./asked";
import { Asker } from "./asker";
import { friendsText } from "./copy";
import { diaryOf } from "./diary";
import { mountKnowing } from "./knowing";
import { Link } from "./link";
import { Meets } from "./meets";
import { MEET, MEET_TOOL, meet } from "./tool";
import { weekOf } from "./week";

type Ctx = Pick<
  ShellCtx,
  "store" | "runtime" | "bridge" | "eris" | "ticker" | "wall" | "attention"
>;

export function mountFriends(
  ctx: Ctx,
  core: Pick<BridgeClient, "call" | "onEvent">,
  speak: Parameters<typeof voiceIf>[1] = herVoice(ctx),
): () => void {
  const { store, attention } = ctx;
  const lang = () => store.get().lang;
  const asks = asksFor(store);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, speak);
  /** Her word on it, unasked: on the desk and her island, and aloud where the room allows it. */
  const tell = (line: string, problem: boolean) => {
    if (!line) return;
    ctx.eris.say(line);
    hudFor(store)?.said(line, problem);
    if (attention && !attention.now().voice) return;
    if (aloud(line, lang())) attention?.spoke(line, ctx.wall());
  };
  const meets = new Meets(core);
  const diary = diaryOf(ctx, core);
  // Set just below: the link hears friends as soon as it is there.
  let asked: AskedFor | undefined;
  let apps: ReturnType<typeof mountTogether> | undefined;
  const link = new Link(core, (data) => {
    const to = data.message.kind.startsWith("app.") ? apps?.together : asked;
    void to?.heard(data).catch(() => {});
  });
  const asker = new Asker({ ctx, asks, link, diary, meets, week: weekOf(ctx), tell });
  // In front of the computer and not in a call or a talk: she may ask at once.
  const here = () => !attention || (attention.now().hud && attention.now().active.length === 0);
  asked = new AskedFor({
    ctx,
    asks,
    link,
    diary,
    meets,
    week: weekOf(ctx),
    here,
    track: (line) => trackOn(ctx, line, false),
    tell,
    answered: (id, from, yes) => asker.answered(id, from, yes),
  });
  apps = mountTogether({ ctx, core, asks, link, here, tell });
  const offTool = ctx.runtime.commands?.define(MEET, {
    title: () => friendsText(lang(), "tool"),
    keywords: ["friend", "appointment", "dinner", "eris", "친구", "약속", "에리스"],
    owner: "desk",
    run: (args) => meet({ ctx, link, diary, asker, tell }, args),
    agent: MEET_TOOL,
  });
  // The person is asked about their calendar once there is a friend it is read for, not later,
  // while that friend waits.
  const met = () => void diary.ready();
  const nobody = () => {
    for (const one of meets.clear()) (one.mine ? asker : asked)?.forget(one);
    void apps?.together.clear();
  };
  const status = (now: FriendsStatus) => apps?.together.known(now);
  const offKnowing = mountKnowing({ store, asks, link, tell, met, nobody, status }, core);
  void meets.load(ctx.wall()).then((left) => {
    for (const one of left) (one.mine ? asker : asked)?.resume(one);
  });
  return () => {
    offTool?.();
    offKnowing();
    apps?.dispose();
    link.dispose();
  };
}
