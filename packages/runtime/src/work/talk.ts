/**
 * Work in a folder at the talk line (ADR 0892): the chip that goes with the next line and the panel
 * it opens, put together for `TalkChrome.ts`. The panel is the line's own popover: it goes when the
 * person writes, when the line closes or goes to an agent, and when the keyboard leaves the line.
 */
import type { ShellCtx } from "../shell/context";
import { listen } from "../shell/dom";
import { workChip } from "./chip";
import { workPanel } from "./panel";
import { workFor } from "./state";

export interface TalkWork {
  chip: HTMLElement;
  panel: HTMLElement;
  /** Draw both for a line that is open and goes to Eris (`shown`), or not; whether the chip shows. */
  draw(shown: boolean): boolean;
  dispose(): void;
}

/**
 * The parts for the line `line` with its field `input`; `show` opens the line with the caret in it
 * and `changed` draws the line again.
 */
export function mountTalkWork(
  ctx: ShellCtx,
  line: HTMLElement,
  input: HTMLInputElement,
  show: () => void,
  changed: () => void,
): TalkWork {
  const open = () => ctx.store.get().popover === "work";
  const work = workFor(ctx.store);
  const panel = workPanel(ctx, show);
  const chip = workChip(ctx, () => {
    if (!open()) return ctx.store.set({ popover: "work" });
    panel.close();
    show();
  });
  /** The keyboard left the line from the panel: what the field's own blur does (Composer.ts). */
  const leave = (e: Event) => {
    if (!open()) return;
    const to = (e as FocusEvent).relatedTarget as Node | null;
    // The system's own window to pick a folder takes the focus from the whole desk: not away.
    if (line.contains(to) || (!to && !line.ownerDocument.hasFocus())) return;
    // A part drawn again under the keyboard gives the focus up and takes it back at once.
    queueMicrotask(() => {
      if (!open() || line.contains(line.ownerDocument.activeElement)) return;
      panel.close();
      if (!input.value)
        ctx.store.set((s) => ({ composer: { ...s.composer, open: false, selected: 0 } }));
    });
  };
  const offs = [
    work.watch(changed),
    // Opened by the chip or by its command (mount.ts), with what the core knows now.
    ctx.store.watch(
      (s) => s.popover === "work",
      (opened) => {
        if (!opened) return;
        changed();
        panel.enter();
        void work.refresh();
      },
    ),
    listen(input, "input", panel.close),
    listen(panel.el, "focusout", leave),
    ctx.store.watch(
      (s) => s.composer.open,
      (line) => {
        if (!line) panel.close();
      },
    ),
  ];
  return {
    chip: chip.el,
    panel: panel.el,
    draw: (shown) => {
      const opened = panel.draw(shown);
      // The tray draws its surface around the panel as it does around the list (work.css).
      line.toggleAttribute("data-work", opened);
      return chip.draw(shown, opened);
    },
    dispose: () => {
      for (const off of offs) off();
      panel.dispose();
      line.removeAttribute("data-work");
    },
  };
}
