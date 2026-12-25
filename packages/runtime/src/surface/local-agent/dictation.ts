/** Keep dictation in the draft. Recognition is explicit and stops with the composer. */
import { spokenLanguage } from "@endue-ai/bridge";
import { audioContext, hasSpeechRecognition, openMic } from "../../eris/ear";
import type { Ear } from "../../eris/talk";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { icon } from "../../shell/icons";
import { localText } from "./copy";
import type { Notice } from "./model";

export function mountDictation(ctx: ShellCtx, draft: HTMLTextAreaElement, notice: Notice) {
  if (!ctx.bridge.audio?.capture && !hasSpeechRecognition()) return undefined;
  let listening: Ear | null = null;
  let busy = false;
  let dead = false;
  const button = h("button", { type: "button", class: "btn btn-xs btn-outline local-dictation" });

  async function toggle(): Promise<void> {
    if (busy || dead) return;
    busy = true;
    draw();
    const lang = ctx.store.get().lang;
    if (listening) {
      const ear = listening;
      listening = null;
      const words = await ear.close().catch(() => "");
      if (!dead && words) {
        const start = draft.selectionStart ?? draft.value.length;
        const prefix = start && !/\s/.test(draft.value[start - 1] ?? "") ? " " : "";
        draft.setRangeText(prefix + words, start, draft.selectionEnd ?? start, "end");
        draft.focus();
      } else if (!dead) {
        notice(localText(lang, "noDictation"));
      }
    } else {
      const audio = audioContext();
      const granted = await ctx.bridge.perm.request("mic").catch(() => false);
      if (granted && !dead) {
        const ear = await openMic(spokenLanguage(lang), audio, ctx.bridge.audio).catch(() => null);
        listening = typeof ear === "object" ? ear : null;
      } else void audio?.close().catch(() => {});
      if (dead) void listening?.close();
      else if (granted && !listening) notice(localText(lang, "noDictation"));
    }
    busy = false;
    draw();
  }

  function draw(): void {
    const label = localText(ctx.store.get().lang, listening ? "stopDictation" : "dictate");
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(Boolean(listening)));
    button.disabled = busy;
    render(button, () => [icon("mic", 16)]);
  }
  button.addEventListener("click", () => void toggle());
  draw();
  return {
    button,
    draw,
    off() {
      dead = true;
      void listening?.close();
    },
  };
}
