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
import { mountErrands } from "../eris/errand";
import { centre, erisAt } from "../eris/errand-targets";
import type { Point } from "../eris/errand-thread";
import { SAY_TO_ERIS } from "../eris/look";
import { keptFor } from "../eris/marks";
import { trailsOf, type Way } from "../eris/trail";
import { GESTURES, routeOf } from "../propose/route";
import { bend } from "./agent-links";
import { agentOfView } from "./agent-ref";
import { Attachments, mountAttachments } from "./attachments";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import { currentAddress, type TalkAddress } from "./talk-address";
import { addressName } from "./talk-chip";
import { sendControl, whoLead } from "./talk-choices";
import { mountTalkList, type OwnChoice } from "./talk-list";
import { sendToAgent } from "./talk-send";
import { mountTalkTry } from "./talk-try";
import { mountToHer } from "./to-her";
import { inLanguage, labelled } from "./words";

/** The sent line fades where it stands. */
const GHOST_MS = 200;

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

  const her = mountToHer(ctx, { errands, attached, route, giveBack });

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
    await her.line(text, arrived);
  };

  const offs = [
    her.dispose,
    // Its words follow the desk's language, which may come after the line was made (issue 1680).
    inLanguage(ctx, () => {
      hint.textContent = ctx.tr("composerHint");
    }),
    labelled(ctx, sendButton, () => ctx.tr("send"), { title: true }),
    ctx.store.watch(
      (s) => s.composer.open,
      (open) => {
        void fold(open);
        if (open) {
          rows.opened();
          ctx.bridge.foresee?.begin();
        } else rows.folded();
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
      if (typeof text === "string" && text.trim()) void her.converse(text);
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
