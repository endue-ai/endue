/**
 * The person's line to Eris, once the talk line sent it to her (`Composer.ts`): stopped on the way
 * when it is an answer, a promise, a protocol, her running task or one of the desk's own gestures,
 * else her turn, run through `brain.say` with the desk the person sees, its hand-offs drawn as
 * errands and its answer on her card. A line typed on her island over other apps goes the same way
 * (`typeLine`), and so does one the person wrote from away (`farLine`, ADR 0960): there her words go
 * back where it was written, what she asks at the desk is not answered by it, and what only draws on
 * the desk is left to the brain, which knows that nobody looks at it.
 */
import type { BrainDeskAfar } from "@endue-ai/bridge";
import { erisText } from "../eris/copy";
import type { mountErrands } from "../eris/errand";
import { type FarHow, type FarReply, farFor } from "../eris/far";
import { haltIntent, STOP_ALL } from "../eris/halt-intent";
import { takeLine, useLines } from "../eris/line-hooks";
import { answerProgress, tellProgress } from "../eris/progress-mount";
import { controlTask } from "../eris/task-control";
import { undoIntent } from "../eris/undo-intent";
import { runGesture } from "../gesture";
import { answerAboutMe } from "../keeps/answer";
import { GESTURES, type Route } from "../propose/route";
import { type Attachment, type Attachments, sayWith } from "./attachments";
import type { ShellCtx } from "./context";
import { deskSnapshot } from "./desk-view";
import type { DeskState } from "./state";

/** What a line the brain never answered ends with. */
const UNSENT = Symbol("unsent");
/** A failed turn her card offers to send again: one that could not finish as it was. */
const AGAIN = new Set<string>(["failed", "too_many_steps"]);
/** What a line went with, so Try again sends it as it was. */
type Sent = { context: DeskState["sweep"]["context"]; files: Attachment[] };
const NOTHING: Sent = { context: null, files: [] };

const afarOf = (how: FarHow): BrainDeskAfar => ({
  via: "messenger",
  ...(how.locked ? { locked: true } : {}),
});

export interface ToHerParts {
  errands: ReturnType<typeof mountErrands>;
  attached: Attachments;
  /** Where a sentence goes: a gesture of the desk's, or her conversation (`propose/route.ts`). */
  route(text: string): Route;
  /** A line that went nowhere back in the talk line. */
  giveBack(text: string): void;
}

export interface ToHer {
  /** The person's line, `arrived` once it is in her on the desk. */
  line(text: string, arrived?: Promise<void>): Promise<unknown>;
  /** Past the hooks, as her turn. */
  converse(text: string): Promise<unknown>;
  dispose(): void;
}

export function mountToHer(ctx: ShellCtx, parts: ToHerParts): ToHer {
  const { errands, attached, route, giveBack } = parts;
  /** Turns to the brain in flight; Try again waits for none. */
  let inFlight = 0;

  /** The person's words to her, from here or from her island over other apps (`typeLine`). */
  const line = async (text: string, arrived?: Promise<void>): Promise<unknown> => {
    // An answer, a promise, how she did or a protocol is no new line (line-hooks.ts, ADR 0622),
    // nor is a question about what she keeps (ADR 0667).
    const answered = takeLine(ctx, text) ?? answerAboutMe(ctx, text);
    if (answered) return answered.then((back) => back && ctx.eris.say(back));
    // "2번 멈춰", "메일 거 어디까지 했어?": one of her running tasks, stopped or told (ADR 0728).
    const controlled = controlTask(ctx, text);
    if (controlled) return controlled.then((back) => ctx.eris.say(back));
    // "How far along?" while she works is answered without stopping it (ADR 0670).
    if (tellProgress(ctx, text)) return;
    const to = route(text);
    const gesture = GESTURES[to.to];
    if (gesture) return runGesture(ctx.runtime, gesture);
    if (to.to === "look" || to.to === "design") {
      const design = to.to === "design";
      ctx.eris.say(erisText(ctx.store.get().lang, design ? "look.design" : "look.desk"));
      const args = { text: text.trim(), from: "eris" };
      const command = design ? "desk.design.describe" : "desk.theme.describe";
      void runGesture(ctx.runtime, command, args);
      return;
    }
    // "Set up GitHub": the pack for the service, on Eris's card (ADR 0108).
    if (to.to === "pack")
      return runGesture(ctx.runtime, "desk.pack.setup", { service: to.service });
    if (to.to === "propose") {
      // "make …", "build …", "show me …" and "/make …": Eris makes it, and says her line when done.
      ctx.eris.setState("thinking");
      if (!(await runGesture(ctx.runtime, "desk.propose", to.args))) ctx.eris.setState("idle");
      return;
    }
    return (await converse(text, arrived)) ?? UNSENT;
  };

  /** Her task for the line that came from away is the newest: begun with its turn. */
  const beganFar = (how: FarHow) => {
    const key = Math.max(0, ...ctx.store.get().erisTasks.map((t) => t.key));
    if (!key) return;
    farFor(ctx.store).begin(key);
    how.began?.(key);
  };

  /** Run the conversation and show its tool calls in the turn card (ADR 0275). */
  const converse = async (
    text: string,
    arrived: Promise<void> = Promise.resolve(),
    first?: Sent,
    how?: FarHow,
  ) => {
    ctx.eris.setState("thinking");
    errands.ask(arrived);
    inFlight += 1;
    let reply: Awaited<ReturnType<typeof ctx.bridge.brain.say>>;
    // What a sweep or the person handed her goes with this line once (ADR 0296, ED-12); again, again.
    const context = first ? first.context : ctx.store.get().sweep.context;
    if (!first && context) ctx.store.set((s) => ({ sweep: { ...s.sweep, context: null } }));
    const sent: Sent = { context, files: first ? first.files : attached.take() };
    // Its turn's card (FT-06): a row per component she goes to, her answer as it comes, Stop.
    const turn = ctx.eris.turn?.(text);
    if (how) beganFar(how);
    try {
      const desk = { ...(await deskSnapshot(ctx)), ...(how ? { afar: afarOf(how) } : {}) };
      const said = context ? `${context.text}\n\n${text}` : text;
      const step = (s: Parameters<typeof errands.step>[0]) => {
        errands.step(s);
        turn?.step(s);
      };
      reply = await sayWith(ctx.bridge.brain, [said, step, desk, turn?.hooks], sent);
    } catch {
      inFlight -= 1;
      turn?.end({ text: "", reason: "failed" });
      // An errand left out comes home.
      await errands.finish();
      ctx.eris.setState("idle");
      // The line comes back to the talk line, with what went with it, so nothing is lost (ER-08).
      if (context && !ctx.store.get().sweep.context)
        ctx.store.set((s) => ({ sweep: { ...s.sweep, context } }));
      if (!first) attached.restore(sent.files);
      // Written from away, it is told there (ADR 0960).
      if (how) return;
      giveBack(text);
      ctx.runtime.notify({ caller: "desk", title: ctx.tr("brainFailed"), level: "error" });
      return;
    }
    inFlight -= 1;
    turn?.end(reply);
    await errands.finish();
    if (reply.reason && ctx.eris.fail) {
      // A turn that could not finish can be sent again as it was, once no other turn runs; one the
      // person stopped, or that waits for a brain or a sign-in, has its own way on.
      const again = AGAIN.has(reply.reason)
        ? () => {
            if (inFlight === 0) void converse(text, undefined, sent);
          }
        : undefined;
      ctx.eris.fail(reply.text, reply.reason, again);
    } else ctx.eris.say(reply.text, reply.words);
    return reply;
  };

  /** The person's line from away, and what she says back. */
  const far = async (text: string, how: FarHow): Promise<FarReply> => {
    const told =
      takeLine(ctx, text, { far: true }) ??
      answerAboutMe(ctx, text) ??
      controlTask(ctx, text) ??
      answerProgress(ctx, text)?.line;
    if (told !== undefined) return { text: await told };
    const { commands } = ctx.runtime;
    const halt = haltIntent(text);
    if (halt) {
      await commands.run(halt);
      const stops = halt === STOP_ALL;
      return { text: erisText(ctx.store.get().lang, stops ? "far.stopped" : "halt.resumed") };
    }
    const undo = undoIntent(text);
    if (undo && commands.has(undo)) {
      const done = (await commands.run(undo, { quiet: true })) as { said?: string } | undefined;
      return { text: done?.said ?? "" };
    }
    const reply = await converse(text, undefined, NOTHING, how);
    if (!reply) throw new Error("The brain did not answer.");
    return { text: reply.text, ...(reply.reason ? { failed: true } : {}) };
  };

  // A protocol's line step (ADR 0622), what is typed on her island over other apps, and what the
  // person writes from away.
  const dispose = useLines(
    ctx.store,
    (text) => converse(text),
    async (text) => {
      if ((await line(text)) === UNSENT) throw new Error("The brain did not answer.");
    },
    far,
  );
  return { line, converse: (text) => converse(text), dispose };
}
