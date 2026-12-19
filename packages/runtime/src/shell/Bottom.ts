/**
 * The bottom edge, the person's place: the line you talk on, what is running, the drop zone (what
 * is dropped there goes with the next line, attachments.ts), and
 * beside the footer the strip under the canvas map with the desktop's name, the Drawer and the way
 * back to the origin (`MapStrip.ts`, issue 296). One role, `role:dock`, holds them all. The talk
 * line's list searches through `core` (talk-find.ts, ADR 0732).
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { Attachments, addFiles } from "./attachments";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import { icon } from "./icons";
import { mountMapStrip } from "./MapStrip";
import { mountRunning } from "./Running";
import { mountTalkChrome } from "./TalkChrome";
import { inLanguage } from "./words";

export function mountBottom(root: HTMLElement, ctx: ShellCtx, core?: BridgeClient): () => void {
  const el = h("footer", { class: "bottom" });
  const dropText = h("span", {});
  const drop = h(
    "div",
    { class: "drop-zone", hidden: true, "aria-hidden": "true" },
    icon("sparkle", 20),
    dropText,
  );
  root.append(el);
  const attached = new Attachments();
  const parts = [
    // In the desk's language, which may come after the edge was made (issue 1680).
    inLanguage(ctx, () => {
      dropText.textContent = ctx.tr("dropHere");
    }),
    mountComposer(el, ctx, attached, core),
    mountRunning(el, ctx),
    mountTalkChrome(el, ctx, attached),
  ];
  // After the footer: the tab order meets the strip after the talk pill and the running work.
  parts.push(mountMapStrip(root, ctx));
  root.append(drop);
  const inBottomThird = (e: DragEvent) => e.clientY > (window.innerHeight * 2) / 3;
  const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
  const offs = [
    listen(window, "dragover", (e) => {
      const d = e as DragEvent;
      if (!hasFiles(d)) return;
      d.preventDefault();
      drop.hidden = !inBottomThird(d);
      drop.classList.toggle("is-over", !drop.hidden);
    }),
    listen(window, "dragleave", (e) => {
      if ((e as DragEvent).relatedTarget === null) drop.hidden = true;
    }),
    listen(window, "drop", (e) => {
      const d = e as DragEvent;
      if (!hasFiles(d)) return;
      d.preventDefault();
      const wasShown = !drop.hidden;
      drop.hidden = true;
      if (!wasShown) return;
      // They go with the next line, as chips above the talk line (ED-12), and it opens for it.
      const files = [...(d.dataTransfer?.files ?? [])];
      void addFiles(attached, files).then((n) => {
        if (!n) return;
        ctx.store.set((s) => ({ composer: { ...s.composer, open: true } }));
        ctx.eris.say(ctx.tr("received", { n }));
      });
    }),
  ];
  return () => {
    for (const off of offs) off();
    for (const off of parts) off();
    el.remove();
    drop.remove();
  };
}
