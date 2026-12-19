/**
 * Bottom centre: the line you talk on. A 2 px line with a hint until focused, then a 48 px input that
 * doubles as the command palette; `@` lists who the next line goes to (talk-choices.ts, ADR 0729),
 * and its Send button does what Enter does. A sent line fades where it stands while a trail carries it to
 * the agent it goes to, a floating profile, or into Eris wherever she floats (eris/trail.ts, ADR
 * 0408, ADR 0460); she reads it, and her hand-offs to apps while she answers are drawn as errands
 * once it is in her (eris/errand.ts, ADR 0089, ADR 0275). A request to change the look goes to the
 * theme studio's Describe tab instead (eris/look.ts, TS-07), and one to make something to
 * desk.propose (ADR 0073); propose/route.ts decides which.
 */

import type { BridgeClient } from "@endue-ai/bridge";
import { clamp01, easeOutExpo } from "../ease";
import { erisText } from "../eris/copy";
import { mountErrands } from "../eris/errand";
import { centre, erisAt } from "../eris/errand-targets";
import type { Point } from "../eris/errand-thread";
import { takeLine, useLines } from "../eris/line-hooks";
import { SAY_TO_ERIS } from "../eris/look";
import { keptFor } from "../eris/marks";
import { tellProgress } from "../eris/progress-mount";
import { controlTask } from "../eris/task-control";
import { trailsOf, type Way } from "../eris/trail";
import { runGesture } from "../gesture";
import { answerAboutMe } from "../keeps/answer";
import { GESTURES, routeOf } from "../propose/route";
import { bend } from "./agent-links";
import { agentOfView } from "./agent-ref";
import { type Attachment, Attachments, mountAttachments, sayWith } from "./attachments";
import type { ShellCtx } from "./context";
import { deskSnapshot } from "./desk-view";
import { h, listen } from "./dom";
import type { DeskState } from "./state";
import { currentAddress, type TalkAddress } from "./talk-address";
import { addressName } from "./talk-chip";
import { sendControl, whoLead } from "./talk-choices";
import { mountTalkList, type OwnChoice } from "./talk-list";
import { sendToAgent } from "./talk-send";
import { mountTalkTry } from "./talk-try";
import { inLanguage, labelled } from "./words";

/** The sent line fades where it stands. */
const GHOST_MS = 200;
/** A failed turn her card offers to send again: one that could not finish as it was. */
const AGAIN = new Set<string>(["failed", "too_many_steps"]);
/** What a line went with, so Try again sends it as it was. */
type Sent = { context: DeskState["sweep"]["context"]; files: Attachment[] };

/** The middle of agent `view`'s floating profile, if it floats on screen. */
export function floatAt(host: HTMLElement, view: string): Point | undefined {
  const all = host.querySelectorAll<HTMLElement>(".agent-float[data-view]");
  const float = [...all].find((el) => el.dataset.view === view);
  const face = float?.querySelector(".agent-float-anchor");
  return face?.getClientRects().length ? centre(face, host) : undefined;
}

/**
 * Where a sent line flies: to the agent it goes to, its floating profile read again on every frame
 * so a profile dragged meanwhile keeps the trail on it; else into Eris where she floats.
 */
export function wayOf(host: HTMLElement, view: string | undefined, from: Point): Way {
  return (t) => bend(from, (view && floatAt(host, view)) || erisAt(host), t);
}

export function mountComposer(
  root: HTMLElement,
  ctx: ShellCtx,
  attached = new Attachments(),
  core?: BridgeClient,
) {
  const input = h("input", {
    class: "composer-input",
    id: "composer-input",
    type: "text",
    autocomplete: "off",
    spellcheck: "false",
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-controls": "composer-list",
    "aria-expanded": "false",
    "aria-label": ctx.tr("composerLabel"),
    placeholder: ctx.tr("composerLabel"),
  });
  const hint = h(
    "label",
    { class: "composer-hint", for: "composer-input" },
    ctx.tr("composerHint"),
  );
  const field = h("div", { class: "composer-field" }, input);
  const list = h("ul", {
    class: "popover composer-list",
    id: "composer-list",
    role: "listbox",
    hidden: true,
  });
  // What Enter does, for the pointer: shown while the field holds words (ADR 0729).
  const sendButton = sendControl(ctx.tr("send"), () => submit());
  const el = h("div", { class: "composer" }, list, hint, field, sendButton);
  root.append(el);
  const offAttachments = mountAttachments(el, input, ctx, attached);
  let height = 2;
  let animation = 0;
  // Errands fly over the whole desk, so they live on the shell, as the sent line does.
  const shell = () => (root.closest(".shell") as HTMLElement | null) ?? document.body;
  const errands = mountErrands(shell, ctx);

  const fold = (open: boolean) => {
    const id = ++animation;
    const from = height;
    const to = open ? 48 : 2;
    el.classList.toggle("is-open", open);
    // The talk pill lays its field out itself (bottom.css, ADR 0407).
    if (el.classList.contains("talk-pill")) {
      field.style.removeProperty("height");
      return Promise.resolve();
    }
    return ctx.ticker.animate(ctx.reduced() ? 0 : 220, easeOutExpo, (t) => {
      if (id !== animation) return;
      height = from + (to - from) * t;
      field.style.height = `${Math.round(height * 10) / 10}px`;
      hint.style.opacity = String(Math.round((1 - clamp01((height - 2) / 20)) * 100) / 100);
    });
  };
  field.style.height = "2px";

  /** Where a sentence goes: the theme studio, desk.propose or Eris's conversation. */
  const route = (text: string) =>
    routeOf(text, ctx.runtime.commands.has("desk.propose"), keptFor(ctx.store).count() > 0);

  /** The line's own option for `text`: where it goes, in words, and sending it (talk-list.ts). */
  const own = (text: string): OwnChoice => {
    const address = currentAddress(ctx.store.get());
    const to = address.kind === "agent" ? "agent" : route(text).to;
    const x = text.trim();
    // It says where the line goes: the agent chosen, else Eris.
    const label =
      address.kind === "agent"
        ? ctx.tr("sayToAgent", { agent: addressName(ctx, address), x })
        : ctx.tr(["propose", "pack"].includes(to) ? "makeWith" : "sayTo", { x });
    return {
      choice: { id: "own", label, lead: whoLead(ctx, address), run: () => void send(text) },
      plain: ["talk", "agent"].includes(to),
      alone: to !== "agent" && GESTURES[to] !== undefined,
    };
  };

  /** A line that went nowhere back in the talk line (unless another is typed), once its send ends. */
  const giveBack = (text: string) =>
    queueMicrotask(() => {
      if (input.value.trim()) return;
      input.value = text;
      ctx.store.set({ composer: { open: true, text, selected: 0 } });
    });

  /** Turns to the brain in flight; Try again waits for none. */
  let inFlight = 0;

  const close = () => {
    input.value = "";
    ctx.store.set({ composer: { open: false, text: "", selected: 0 } });
    input.blur();
  };
  /** The line emptied and left open, the caret in it: for what to say after a pick. */
  const clear = () => {
    input.value = "";
    ctx.store.set({ composer: { open: true, text: "", selected: 0 } });
    input.focus();
  };
  const say = (text: string) => void send(text);
  const rows = mountTalkList(ctx, { el, list, input, attached, core, own, say, close, clear });
  // A person's first week: three lines to try, over the folded line (talk-try.ts, ADR 0811).
  const offTry = mountTalkTry(el, ctx, core, say);
  const drawList = () => {
    const s = ctx.store.get().composer;
    sendButton.hidden = !s.open || !s.text.trim();
    return rows.draw();
  };
  /** What Enter and Send do: the chosen row, which is the line itself when nothing else is. */
  const submit = (mod = false) => rows.submit(mod);

  /**
   * A line to an agent goes to that agent and nowhere else (FT-04, ADR 0407), straight away and
   * with no window opened (ADR 0775): a local agent's run (`desk.agents.ask`, with ADR 0099's
   * approval) or an endue agent's latest conversation. Its answer shows beside its face
   * (`agent-said.ts`); a press there opens where it is. No other agent is an address (`canTake`).
   */
  const toAgent = async (address: Extract<TalkAddress, { kind: "agent" }>, text: string) => {
    const ref = agentOfView(address.view);
    if (ref) await sendToAgent(ctx, ref, text);
  };

  /** The sent line leaves for who it goes to: the agent chosen, or Eris. */
  const send = async (text: string) => {
    const address = currentAddress(ctx.store.get());
    // The line crosses the whole desk, so it lives on the shell, not inside the bottom edge.
    const host = shell();
    const from = centre(field, host);
    const ghost = h("div", { class: "absorb", "aria-hidden": "true" }, text);
    ghost.style.left = `${from.x}px`;
    ghost.style.top = `${from.y}px`;
    host.append(ghost);
    // The line fades where it stands while a trail carries it off (FT-05, ADR 0408).
    const fade = (t: number) => {
      ghost.style.opacity = (1 - t).toFixed(3);
    };
    void ctx.ticker.animate(GHOST_MS, (t) => t, fade).then(() => ghost.remove());
    // To the agent's profile, else into Eris.
    const ways = [wayOf(host, address.kind === "agent" ? address.view : undefined, from)];
    // In her (or with the window) once the heads are there; the rings fade after.
    const arrived = new Promise<void>((there) => {
      void trailsOf(host, ctx).several(ways, "star", there);
    });
    if (address.kind === "agent") {
      await toAgent(address, text);
      return;
    }
    // An answer, a promise, how she did or a protocol is no new line (line-hooks.ts, ADR 0622),
    // nor is a question about what she keeps (ADR 0667).
    const answered = takeLine(ctx, text) ?? answerAboutMe(ctx, text);
    if (answered) return void answered.then((back) => back && ctx.eris.say(back));
    // "2번 멈춰", "메일 거 어디까지 했어?": one of her running tasks, stopped or told (ADR 0728).
    const controlled = controlTask(ctx, text);
    if (controlled) return void controlled.then((back) => ctx.eris.say(back));
    // "How far along?" while she works is answered without stopping it (ADR 0670).
    if (tellProgress(ctx, text)) return;
    const to = route(text);
    if (GESTURES[to.to]) {
      await runGesture(ctx.runtime, GESTURES[to.to] ?? "");
      return;
    }
    if (to.to === "look" || to.to === "design") {
      const design = to.to === "design";
      ctx.eris.say(erisText(ctx.store.get().lang, design ? "look.design" : "look.desk"));
      const args = { text: text.trim(), from: "eris" };
      const command = design ? "desk.design.describe" : "desk.theme.describe";
      void runGesture(ctx.runtime, command, args);
      return;
    }
    if (to.to === "pack") {
      // "Set up GitHub": the pack for the service, on Eris's card (ADR 0108).
      await runGesture(ctx.runtime, "desk.pack.setup", { service: to.service });
      return;
    }
    if (to.to === "propose") {
      // "make …", "build …", "show me …" and "/make …": Eris makes it, and says her line when done.
      ctx.eris.setState("thinking");
      if (!(await runGesture(ctx.runtime, "desk.propose", to.args))) ctx.eris.setState("idle");
      return;
    }
    await converse(text, arrived);
  };

  /** Run the conversation and show its tool calls in the turn card (ADR 0275). */
  const converse = async (
    text: string,
    arrived: Promise<void> = Promise.resolve(),
    first?: Sent,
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
    try {
      const desk = await deskSnapshot(ctx);
      const line = context ? `${context.text}\n\n${text}` : text;
      const step = (s: Parameters<typeof errands.step>[0]) => {
        errands.step(s);
        turn?.step(s);
      };
      reply = await sayWith(ctx.bridge.brain, [line, step, desk, turn?.hooks], sent);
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

  const offs = [
    useLines(ctx.store, (text) => converse(text)), // a protocol's line step (ADR 0622)
    // Its words follow the desk's language, which may come after the line was made (issue 1680).
    inLanguage(ctx, () => {
      hint.textContent = ctx.tr("composerHint");
    }),
    labelled(ctx, sendButton, () => ctx.tr("send"), { title: true }),
    ctx.store.watch(
      (s) => s.composer.open,
      (open) => {
        void fold(open);
        if (open) rows.opened();
        else rows.folded();
        // Closed from anywhere (Escape, a command): leave nothing half-typed behind.
        if (!open && input.value) input.value = "";
        if (!open && document.activeElement === input) input.blur();
      },
    ),
    // Who the line goes to names its own option, and decides whether it is a choice.
    ctx.store.watch((s) => [s.composer, s.modes, s.lang, s.spaceId, s.talkTo, s.floats], drawList),
    listen(input, "focus", () =>
      ctx.store.set((s) => ({ composer: { ...s.composer, open: true } })),
    ),
    listen(input, "blur", (event) => {
      // Bringing Desk forward can briefly take focus from the open talk line.
      const movesWithinDesk = (event as FocusEvent).relatedTarget || input.ownerDocument.hasFocus();
      if (!input.value && movesWithinDesk) {
        ctx.store.set({ composer: { open: false, text: "", selected: 0 } });
      }
    }),
    listen(input, "input", () =>
      ctx.store.set({ composer: { open: true, text: input.value, selected: 0 } }),
    ),
    listen(input, "keydown", (e) => {
      const k = e as KeyboardEvent;
      if (k.isComposing || k.keyCode === 229) return;
      if (k.key === "ArrowDown" || k.key === "ArrowUp") {
        k.preventDefault();
        rows.move(k.key === "ArrowDown" ? 1 : -1);
      } else if (k.key === "Enter") {
        k.preventDefault();
        // With Mod held: what the row also does, a file or a window attached to the next line.
        submit(k.metaKey || k.ctrlKey);
      } else if (k.key === "Escape") {
        k.preventDefault();
        // What the line asks steps back first (a value before, or out of the question).
        if (!rows.escape()) close();
      }
    }),
    // Describe hands back a sentence that was not about the desk's look.
    listen(document, SAY_TO_ERIS, (e) => {
      const text = (e as unknown as CustomEvent<{ text?: unknown }>).detail?.text;
      if (typeof text === "string" && text.trim()) void converse(text);
    }),
    listen(window, "keydown", (e) => {
      const k = e as KeyboardEvent;
      if (k.defaultPrevented) return;
      const active = document.activeElement;
      const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
      const free = !active || active === document.body || active.classList.contains("shell");
      if (
        !typing &&
        free &&
        k.key.length === 1 &&
        !k.metaKey &&
        !k.ctrlKey &&
        !k.altKey &&
        k.key !== " "
      ) {
        input.focus();
      }
    }),
  ];
  return () => {
    for (const off of offs) off();
    offAttachments();
    offTry();
    rows.dispose();
    errands.dispose();
    el.remove();
  };
}
