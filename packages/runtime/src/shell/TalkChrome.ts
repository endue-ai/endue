/**
 * Presentation around the existing composer; sending, IME and command matching stay in Composer.
 * The talk line is one capsule, folded and open (ADR 0729, after ADR 0407 and ADR 0555). At rest
 * `[face] [Talk to …] … [key]`, and under the pointer the grip leads it; open, still one row,
 * `[grip] [face] [field] [microphone, or Send once the field holds words]`. The face is Eris's orb,
 * or the agent the next line goes to (`talk-address.ts`, ADR 0460). What goes with the next line
 * sits over the capsule as chips (`.talk-with`): the agent chosen, what a sweep handed over, the
 * attachments. The list opens over the chips, and while it shows, one tray holds the list, the
 * chips and the capsule (`data-listed`, talk-over.css). Her waiting question sits over all of it
 * (ADR 0725). An
 * agent at work is joined to the windows it looks at by links of its own (`agent-links.ts`), not to
 * the talk line.
 */

import { erisText } from "../eris/copy";
import { erisOrb as orb } from "../eris/orb";
import { chordKeys } from "../sequences/chord";
import { chordsOf } from "../sequences/parse";
import { mountTalkWork } from "../work/talk";
import { chooseTalk } from "./agent-floats";
import { agentFace, agentLabel, agentOfView } from "./agent-ref";
import type { Attachments } from "./attachments";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import { icon } from "./icons";
import { longPress } from "./long-press";
import { currentAddress, nextTalkTo, type TalkAddress } from "./talk-address";
import { talkAsk } from "./talk-ask";
import { addressName, talkChip } from "./talk-chip";
import { whoAnswers } from "./talk-choices";
import { talkContext } from "./talk-context";
import { mountTalkPlace } from "./talk-place";
import { talkReplyChip } from "./talk-reply";

const TALK = "desk.shell.talk";
/** Search from the talk line: what the palette's key runs in the desk (ADR 0732). */
export const FIND = "desk.shell.find";

export function mountTalkChrome(
  root: HTMLElement,
  ctx: ShellCtx,
  attached: Attachments,
): () => void {
  const el = root.querySelector<HTMLElement>(".composer");
  const input = el?.querySelector<HTMLInputElement>(".composer-input");
  if (!el || !input) return () => {};
  el.classList.add("talk-pill");
  let hovered = false;
  let focused = false;
  const label = () => {
    const address = currentAddress(ctx.store.get());
    return address.kind === "agent"
      ? ctx.tr("talkToLaunch", { x: addressName(ctx, address) })
      : ctx.tr("composerLabel");
  };
  const show = () => {
    ctx.store.set((s) => ({ composer: { ...s.composer, open: true } }));
    input.focus();
  };
  // At rest the pill is the face of who the line goes to, this hint and the key (ADR 0254).
  const launchFace = h("span", { class: "talk-face", "aria-hidden": "true" }, orb());
  const launchText = h("span", { class: "talk-hint" });
  const launch = h(
    "button",
    {
      class: "talk-launch",
      type: "button",
      "aria-controls": "composer-input",
      "aria-keyshortcuts": "Enter",
      onClick: show,
    },
    launchFace,
    launchText,
  );
  const fieldFace = h("span", { class: "talk-field-orb talk-face", "aria-hidden": "true" }, orb());
  // The key that opens the line, one keycap per key; the launch button says it to assistive tech.
  const shortcut = h("span", { class: "talk-shortcut", "aria-hidden": "true" });
  let shownKeys = "";
  const grip = h("span", { class: "talk-grip", "aria-hidden": "true" }, "⠿");
  // FT-02's spoken turn; the words so far show under Eris as she hears them. Held still, it keeps
  // her listening after every line (ADR 0711), and a press ends that.
  const mic = h(
    "button",
    { class: "talk-mic icon-button", type: "button", onClick: () => ctx.eris?.talk?.() },
    icon("mic", 16),
  );
  const chip = talkChip(ctx, () => draw());
  const context = talkContext(ctx);
  // The answer the next line follows up, from its bubble's Reply (ADR 0796).
  const reply = talkReplyChip(ctx);
  // Her question waits here, over the line, until the person answers it (ADR 0725).
  const ask = talkAsk(ctx, () => draw());
  // Over the capsule, from it upwards: what goes with the next line, the list, her question.
  // The folder she works in, and the panel that changes it, where the list opens (ADR 0892).
  const work = mountTalkWork(ctx, el, input, show, () => draw());
  const parts = [work.chip, chip.el, reply.el, context.el];
  const carried = h("div", { class: "talk-with", hidden: true }, parts);
  const tray = h("div", { class: "talk-tray" }, work.panel, carried);
  const over = h("div", { class: "talk-over" }, ask.el, tray);
  // Tab order as the parts read: what is over the line, then the field and its one button.
  el.prepend(over);
  el.append(launch, grip, fieldFace, mic, shortcut);
  const list = el.querySelector<HTMLElement>(":scope > .composer-list");
  const files = el.querySelector<HTMLElement>(":scope > .attach-chips");
  const tries = el.querySelector<HTMLElement>(":scope > .talk-try");
  const send = el.querySelector<HTMLElement>(":scope > .composer-send");
  if (list) tray.prepend(list);
  if (files) carried.append(files);
  // The first week's lines to try stand over the chips, under her question (talk-try.ts).
  if (tries) tray.before(tries);
  const field = el.querySelector<HTMLElement>(".composer-field");
  if (field) {
    fieldFace.after(field);
    field.style.removeProperty("height");
  }
  if (send) mic.after(send);
  const place = mountTalkPlace(el, ctx);
  /** Who the faces show: drawn again only when the address or its name changes. */
  let facing: string | undefined;
  const drawFaces = (address: TalkAddress) => {
    const s = ctx.store.get();
    const ref = address.kind === "agent" ? agentOfView(address.view) : undefined;
    const key = ref ? `${ref.view} ${agentLabel(s, ref)}` : "";
    if (key === facing) return;
    facing = key;
    for (const face of [launchFace, fieldFace])
      face.replaceChildren(ref ? agentFace(s, ref, 24) : orb());
  };
  /** Drawing moves focus (a list drawn again, a part hidden), which draws again: not while drawing. */
  let drawing = false;
  const draw = () => {
    if (drawing) return;
    drawing = true;
    try {
      paint();
    } finally {
      drawing = false;
    }
  };
  const paint = () => {
    const s = ctx.store.get();
    const open = s.composer.open;
    el.dataset.state = open ? "edit" : hovered || focused ? "hover" : "idle";
    // The grip shows under the pointer only, not for the keyboard's focus in the line (bottom.css).
    el.toggleAttribute("data-pointer", hovered);
    const address = chip.draw(open);
    el.dataset.address = address.kind;
    drawFaces(address);
    const asking = ask.draw();
    el.toggleAttribute("data-asking", asking);
    // What goes with the next line: the agent while the line is open, a sweep's, the attachments.
    const handed = context.draw();
    const following = reply.draw();
    const working = work.draw(open && address.kind === "eris");
    const goesWith =
      (open && address.kind === "agent") ||
      handed ||
      following ||
      working ||
      attached.list().length > 0;
    carried.hidden = !goesWith;
    el.toggleAttribute("data-with", goesWith);
    launchText.textContent = asking ? erisText(s.lang, "ask.placeholder") : label();
    launch.setAttribute("aria-label", label());
    launch.setAttribute("aria-expanded", String(open));
    launch.hidden = open;
    fieldFace.title = whoAnswers(ctx);
    // Drawn again on a change of the desk's language, which may come after the line was (issue 1680).
    grip.title = ctx.tr("talkGrip");
    input.tabIndex = open ? 0 : -1;
    input.setAttribute("aria-label", label());
    const combos = ctx.runtime.keymap
      .bindings()
      .filter((b) => b.command === TALK)
      .map((b) => b.combo);
    const first = combos[0] ?? "";
    if (`${ctx.platform} ${first}` !== shownKeys) {
      shownKeys = `${ctx.platform} ${first}`;
      // A sequence's chords stand a space apart, each its keys side by side.
      shortcut.replaceChildren(
        ...chordsOf(first).map((chord) =>
          h(
            "span",
            { class: "talk-chord" },
            ...chordKeys(chord, ctx.platform).map((key) => h("kbd", { class: "kbd" }, key)),
          ),
        ),
      );
    }
    // The key opens the line: open, there is nothing left for it to say.
    shortcut.hidden = !first || open;
    launch.setAttribute("aria-keyshortcuts", combos.join(" "));
    // While the line asks one of many or a value, its list says what the field says (talk-list.ts).
    if (!el.hasAttribute("data-question"))
      input.placeholder = asking
        ? erisText(s.lang, "ask.placeholder")
        : address.kind === "agent"
          ? ctx.tr("talkPlaceholderAgent", { x: addressName(ctx, address) })
          : ctx.tr("talkPlaceholder");
    // One button ends the row: the microphone, and Send in its place once the field holds words.
    mic.hidden = !open || !ctx.eris?.talk || s.composer.text.trim() !== "";
    mic.toggleAttribute("data-kept", s.keepListening);
    mic.setAttribute("aria-label", ctx.tr("talkMic"));
    // Its state decides its size, and so how far from the edges a moved pill has to stay.
    place.draw();
  };
  const hover = (on: boolean) => () => {
    hovered = on;
    draw();
  };
  const offs = [
    ctx.runtime.commands.define(TALK, {
      title: () => ctx.tr("cmdComposer"),
      owner: "desk.shell",
      keywords: ["talk", "eris", "말하기"],
      run: () => {
        if (!document.querySelector("dialog[open], .scrim")) show();
      },
    }),
    ctx.runtime.commands.define(FIND, {
      title: () => ctx.tr("cmdFind"),
      owner: "desk.shell",
      keywords: ["find", "search", "palette", "찾기", "검색"],
      // Answers whether the line took it: not under a dialog, nor while an app holds the bottom
      // edge, where the palette's own window shows instead.
      run: (args) => {
        if (document.querySelector("dialog[open], .scrim") || el.closest("[data-role-yielded]"))
          return false;
        const query = (args as { query?: unknown } | undefined)?.query;
        const { open, text } = ctx.store.get().composer;
        if (typeof query === "string") {
          input.value = query;
          ctx.store.set({ composer: { open: true, text: query, selected: 0 } });
          input.focus();
        } else if (open && text === "") {
          // Its key again closes the line it opened, as it closed the palette's window.
          ctx.store.set({ composer: { open: false, text: "", selected: 0 } });
        } else show();
        return true;
      },
    }),
    ctx.runtime.keymap.onChange(draw),
    // Moving from the empty input to a chip over it is still editing the same composer.
    listen(
      input,
      "blur",
      (e) => {
        if (el.contains((e as FocusEvent).relatedTarget as Node | null))
          e.stopImmediatePropagation();
      },
      { capture: true },
    ),
    // Backspace in an empty field sends the next line to Eris again; Alt+Up goes through Eris and
    // the floating agents.
    listen(
      input,
      "keydown",
      (e) => {
        const k = e as KeyboardEvent;
        if (k.isComposing) return;
        const empty = input.value === "";
        const s = ctx.store.get();
        if (k.key === "ArrowUp" && k.altKey) {
          k.preventDefault();
          k.stopImmediatePropagation();
          chooseTalk(ctx, nextTalkTo(s));
          draw();
        } else if (empty && k.key === "Backspace" && currentAddress(s).kind !== "eris") {
          chooseTalk(ctx, null);
          draw();
        }
      },
      { capture: true },
    ),
    ctx.store.watch(
      (s) => [
        s.composer.open,
        s.composer.text.trim() === "",
        s.agents,
        s.localAgents,
        s.endue.state,
        s.endue.agents,
        s.endue.pictures,
        s.lang,
        s.talkTo,
        s.floats,
        s.brain,
        s.keepListening,
        s.sweep.context,
        s.talkReply,
        s.popover === "work",
      ],
      draw,
    ),
    attached.watch(draw),
    longPress(mic, () => ctx.eris?.keep?.()),
    listen(el, "pointerenter", hover(true)),
    listen(el, "pointerleave", hover(false)),
    listen(el, "focusin", () => {
      focused = true;
      draw();
    }),
    listen(el, "focusout", (e) => {
      if (el.contains((e as FocusEvent).relatedTarget as Node | null)) return;
      focused = false;
      draw();
    }),
    listen(el, "click", (e) => {
      if ((e.target as Element).closest("button, input, .composer-list, .work-panel")) return;
      show();
    }),
  ];
  draw();
  return () => {
    for (const off of offs) off();
    place.dispose();
    ask.dispose();
    work.dispose();
    // The composer's own parts go back where it put them, and leave with it.
    if (list) el.prepend(list);
    if (files) el.prepend(files);
    if (tries) el.append(tries);
    if (send) el.append(send);
    for (const part of [over, launch, grip, fieldFace, mic, shortcut]) part.remove();
    el.classList.remove("talk-pill");
    delete el.dataset.state;
    delete el.dataset.address;
    for (const name of ["data-asking", "data-with", "data-pointer"]) el.removeAttribute(name);
  };
}
