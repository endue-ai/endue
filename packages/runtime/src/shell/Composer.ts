/**
 * Bottom centre: the line you talk on. A 2 px line with a hint until focused, then a 48 px input that
 * doubles as the command palette. A sent line fades where it stands while a trail carries it to
 * what it is about, or into Eris wherever she floats (eris/trail.ts, ADR 0408); she reads it, and her hand-offs to apps while she answers are drawn as errands
 * once it is in her (eris/errand.ts, ADR 0089, ADR 0275). A request to change the look goes to the
 * theme studio's Describe tab instead (eris/look.ts, TS-07), and one to make something to
 * desk.propose (ADR 0073); propose/route.ts decides which.
 */

import type { CommandInfo } from "../commands";
import { clamp01, easeOutExpo } from "../ease";
import { mountErrands } from "../eris/errand";
import { borderPoint, centre, erisAt, windowBox } from "../eris/errand-targets";
import type { Point } from "../eris/errand-thread";
import { DESIGN_REPLY, LOOK_REPLY, SAY_TO_ERIS } from "../eris/look";
import { trailsOf, type Way } from "../eris/trail";
import { runGesture } from "../gesture";
import { routeOf } from "../propose/route";
import { match } from "./commands";
import type { ShellCtx } from "./context";
import { deskSnapshot } from "./desk-view";
import { h, listen, render } from "./dom";
import type { DeskState } from "./state";
import { AGENT_LINE, addressBook, type TalkAddress, windowsOf } from "./talk-address";
import { addressName } from "./talk-chip";
import { bend } from "./talk-link";

/** The sent line fades where it stands. */
const GHOST_MS = 200;
/** A failed turn her card offers to send again: one that could not finish as it was. */
const AGAIN = new Set<string>(["failed", "too_many_steps"]);
/** What a line went with, so Try again sends it as it was. */
type Sent = { about: ReturnType<typeof windowsOf>; context: DeskState["sweep"]["context"] };

/**
 * Where a sent line flies: along the talk line's link (ADR 0407) to the border of window `id`, which
 * it is about, read again on every frame so a window dragged meanwhile keeps the trail on it; with no
 * window on screen, into Eris where she floats.
 */
export function wayOf(
  host: HTMLElement,
  id: string | undefined,
  from: Point,
  ctx: Parameters<typeof windowBox>[2],
): Way {
  return (t) => {
    const box = id ? windowBox(host, id, ctx) : undefined;
    return bend(from, box ? borderPoint(box, from) : erisAt(host), t);
  };
}

export function mountComposer(root: HTMLElement, ctx: ShellCtx): () => void {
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
  const el = h("div", { class: "composer" }, list, hint, field);
  root.append(el);
  let height = 2;
  let animation = 0;
  let found: CommandInfo[] = [];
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
  const route = (text: string) => routeOf(text, ctx.runtime.commands.has("desk.propose"));

  const choices = (text: string): { label: string; key?: string; run: () => void }[] => {
    found = match(ctx.runtime.commands.list(), text);
    if (!text.trim()) return [];
    return [
      ...found.map((c) => {
        const key = ctx.keyOf(c.id);
        const run = () => void runGesture(ctx.runtime, c.id);
        return { label: c.title, run, ...(key ? { key } : {}) };
      }),
      {
        label: ctx.tr(["propose", "pack"].includes(route(text).to) ? "makeWith" : "sayTo", {
          x: text.trim(),
        }),
        run: () => void send(text),
      },
    ];
  };

  const drawList = () => {
    const s = ctx.store.get().composer;
    const options = s.open ? choices(s.text) : [];
    list.hidden = options.length === 0;
    input.setAttribute("aria-expanded", String(options.length > 0));
    const selected = Math.min(s.selected, Math.max(0, options.length - 1));
    input.setAttribute(
      "aria-activedescendant",
      options.length ? `composer-option-${selected}` : "",
    );
    render(list, () =>
      options.map((o, i) =>
        h(
          "li",
          {
            class: `composer-option${i === selected ? " is-selected" : ""}`,
            id: `composer-option-${i}`,
            role: "option",
            "aria-selected": String(i === selected),
            onPointerdown: (e: Event) => {
              e.preventDefault();
              execute(o.run);
            },
          },
          h("span", { class: "composer-label" }, o.label),
          o.key ? h("kbd", { class: "kbd" }, o.key) : null,
        ),
      ),
    );
    return options;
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

  const execute = (run: () => void) => {
    run();
    close();
  };

  /**
   * A line to an agent goes to that agent and nowhere else (FT-04, ADR 0407): a local agent's run
   * (`desk.agents.ask`, with ADR 0099's approval), or an endue agent's window, which takes it once it
   * holds a conversation (FT-03); until then the desk says where to write.
   */
  const toAgent = async (address: Extract<TalkAddress, { kind: "agent" }>, text: string) => {
    if (address.local) {
      await runGesture(ctx.runtime, "desk.agents.ask", {
        agent: address.agent,
        prompt: text.trim(),
      });
      return;
    }
    const line = new CustomEvent(AGENT_LINE, {
      detail: { agent: address.agent, view: address.view, text: text.trim() },
      cancelable: true,
    });
    document.dispatchEvent(line);
    if (!line.defaultPrevented) {
      // Nothing took it: the line stays in the talk line, to write in the agent's window.
      giveBack(text);
      const x = addressName(ctx, address);
      ctx.runtime.notify({ caller: "desk", title: ctx.tr("talkAgentLater", { x }), level: "info" });
    }
  };

  /** The sent line leaves for what it is about: an agent, or Eris with the windows it names. */
  const send = async (text: string) => {
    const address = addressBook(ctx.store).current(ctx.store.get());
    // The line crosses the whole desk, so it lives on the shell, not inside the bottom edge.
    const host = shell();
    const from = centre(field, host);
    const ghost = h("div", { class: "absorb", "aria-hidden": "true" }, text);
    ghost.style.left = `${from.x}px`;
    ghost.style.top = `${from.y}px`;
    host.append(ghost);
    // The line fades where it stands while a trail carries it off (FT-05, ADR 0408).
    void ctx.ticker
      .animate(
        GHOST_MS,
        (t) => t,
        (t) => {
          ghost.style.opacity = (1 - t).toFixed(3);
        },
      )
      .then(() => ghost.remove());
    // To every window it is about, staggered when there are several; else into Eris.
    const ids = windowsOf(address);
    const ways = (ids.length ? ids : [undefined]).map((id) => wayOf(host, id, from, ctx));
    // In her (or with the window) once the heads are there; the rings fade after.
    const arrived = new Promise<void>((there) => {
      void trailsOf(host, ctx).several(ways, "star", there);
    });
    if (address.kind === "agent") {
      await toAgent(address, text);
      return;
    }
    const to = route(text);
    if (to.to === "look" || to.to === "design") {
      const design = to.to === "design";
      ctx.eris.say((design ? DESIGN_REPLY : LOOK_REPLY)[ctx.store.get().lang]);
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

  /**
   * Eris's conversation: the line goes to the brain with the desk the person sees (ADR 0109) and
   * into her, there once `arrived` (its flight from the input); her agentic loop runs app
   * commands on the desk, each one an errand on screen once she has read the line, and she says
   * the answer once the line is in her and every errand is back (ADR 0275).
   */
  const converse = async (
    text: string,
    arrived: Promise<void> = Promise.resolve(),
    first?: Sent,
  ) => {
    ctx.eris.setState("thinking");
    errands.ask(arrived);
    inFlight += 1;
    let reply: Awaited<ReturnType<typeof ctx.bridge.brain.say>>;
    // What the line is about: "this" is that window, and its app's tools come first (ADR 0407).
    // Sent again, it is about what it was about the first time.
    const about =
      first?.about ?? windowsOf(addressBook(ctx.store).current(ctx.store.get())).slice(0, 16);
    // What a sweep handed her goes with this line, once (ADR 0296); sent again, it goes again.
    const context = first ? first.context : ctx.store.get().sweep.context;
    if (!first && context) ctx.store.set((s) => ({ sweep: { ...s.sweep, context: null } }));
    const sent: Sent = { about, context };
    // Its turn's card (FT-06): a row per component she goes to, her answer as it comes, Stop.
    const turn = ctx.eris.turn?.(text, about);
    try {
      const desk = {
        ...(await deskSnapshot(ctx)),
        ...(about.length ? { about: { windows: about } } : {}),
      };
      const line = context ? `${context.text}\n\n${text}` : text;
      const step = (s: Parameters<typeof errands.step>[0]) => {
        errands.step(s);
        turn?.step(s);
      };
      reply = turn
        ? await errands.say(line, step, desk, turn.hooks)
        : await errands.say(line, step, desk);
    } catch {
      inFlight -= 1;
      turn?.end({ text: "", reason: "failed" });
      // An errand left out comes home.
      await errands.finish();
      ctx.eris.setState("idle");
      // The line comes back to the talk line, with what a sweep handed it, so nothing is lost (ER-08).
      if (context && !ctx.store.get().sweep.context)
        ctx.store.set((s) => ({ sweep: { ...s.sweep, context } }));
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
  };

  const offs = [
    ctx.store.watch(
      (s) => s.composer.open,
      (open) => {
        void fold(open);
        // Closed from anywhere (Escape, a command): leave nothing half-typed behind.
        if (!open && input.value) input.value = "";
        if (!open && document.activeElement === input) input.blur();
      },
    ),
    ctx.store.watch((s) => [s.composer, s.modes, s.lang, s.spaceId], drawList),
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
      const options = drawList();
      const s = ctx.store.get().composer;
      if (k.key === "ArrowDown" || k.key === "ArrowUp") {
        k.preventDefault();
        const n = options.length || 1;
        const selected = (s.selected + (k.key === "ArrowDown" ? 1 : n - 1)) % n;
        ctx.store.set({ composer: { ...s, selected } });
      } else if (k.key === "Enter") {
        k.preventDefault();
        const option = options[Math.min(s.selected, options.length - 1)];
        if (option) execute(option.run);
      } else if (k.key === "Escape") {
        k.preventDefault();
        close();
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
    errands.dispose();
    el.remove();
  };
}
