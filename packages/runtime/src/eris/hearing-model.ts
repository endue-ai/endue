/**
 * Eris's hearing model where the system has no recogniser of its own, Windows and Linux (ADR 0492,
 * ADR 0546): Whisper small, which the desk downloads only after a yes (ADR 0457). The question
 * comes the first time she would hear, from a click or hands-free, before the microphone: what is
 * downloaded, how large, from where, and that audio stays on the computer. Download is the yes and
 * shows how much has come until the model is here, then she listens; "Don't download" is kept, so
 * only Settings downloads it later; closing the question leaves it for the next run.
 */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import { dialogBody, dialogFoot, dialogHead } from "../shell/question";
import { erisText } from "./copy";

export interface HearingStatus {
  version: string;
  /** Whether to ask: off macOS, with the helper here, before this version was answered. */
  ask: boolean;
  /** The person said yes to this version. */
  local: boolean;
  phase: "idle" | "downloading" | "ready" | "error";
  /** The model's size in bytes, and how much of it is on this computer. */
  size: number;
  received: number;
}

export interface ErisHearingHost {
  status(): Promise<HearingStatus>;
  /** `true` is the yes, which downloads the model; `false` is the no, kept, and stops a download. */
  choose(version: string, local: boolean): Promise<HearingStatus>;
  /** The question closed without an answer: it comes back in the next run. */
  later(): Promise<HearingStatus>;
  /** Download again after a failure, or go on with a download the desk's end cut short. */
  retry(): Promise<HearingStatus>;
  /** Take the model off this computer, and the yes with it. */
  remove(): Promise<HearingStatus>;
}

type Key = Parameters<typeof erisText>[1];
/** How often the question looks at a download that runs. */
const PROGRESS_MS = 1000;

/** Bytes as whole megabytes in `lang`: "190 MB". */
export function megabytes(lang: Language) {
  const format = new Intl.NumberFormat(lang, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 0,
  });
  return (bytes: number) => format.format(bytes / 1e6);
}

/** How much of the model has come, in `lang`: "45 MB of 190 MB". */
export function amountOf(lang: Language, { received, size }: HearingStatus) {
  const mb = megabytes(lang);
  return erisText(lang, "voice.amount", { done: mb(received), size: mb(size) });
}

/**
 * Ask once whether to download the hearing model, if `host` asks, in the desk's shell around
 * `root`. Resolves when the question is answered and, after a yes, when the model is here or the
 * person hid the download; the turn goes on from there.
 */
export async function askHearing(
  host: ErisHearingHost | undefined,
  root: HTMLElement,
  lang: Language,
  signal: AbortSignal,
  every = PROGRESS_MS,
): Promise<void> {
  if (!host || signal.aborted) return;
  const shell = root.closest<HTMLElement>(".shell") ?? root;
  const state = await host.status().catch(() => null);
  if (!state?.ask || signal.aborted || shell.querySelector(".eris-hearing-offer")) return;
  const tr = (key: Key, params?: MessageParams) => erisText(lang, key, params);
  const hint = h(
    "p",
    { id: "eris-hearing-hint" },
    tr("hearing.explain", { size: megabytes(lang)(state.size) }),
  );
  // Not in the hint: a reader is not told how much has come every second.
  const amount = h("p", { class: "desk-hint", hidden: true, "data-key": "eris-hearing-amount" });
  const bar = h("progress", {
    class: "desk-progress",
    hidden: true,
    "aria-labelledby": "eris-hearing-hint",
  });
  const actions = dialogFoot();
  const dialog = h(
    "dialog",
    {
      class: "dialog desk-dialog eris-hearing-offer",
      "aria-labelledby": "eris-hearing-title",
      "aria-describedby": "eris-hearing-hint",
    },
    dialogHead(
      h("h2", { id: "eris-hearing-title", class: "desk-dialog-title" }, tr("hearing.offer")),
    ),
    dialogBody(hint, bar, amount),
    actions,
  );
  let saved: Promise<unknown> = Promise.resolve();
  await new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let answered = false;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve();
    };
    const button = (key: Key, primary: boolean, run: () => void) =>
      h(
        "button",
        { type: "button", class: `desk-btn${primary ? " desk-btn-primary" : ""}`, onClick: run },
        tr(key),
      );
    let shown: HearingStatus["phase"] | undefined;
    const look = (asked: Promise<HearingStatus>) =>
      void asked.then((next) => !done && show(next), finish);
    /** After the yes: how much has come, until it is here; a failure, with another try. */
    const show = (next: HearingStatus) => {
      // Here, or nothing comes (no downloads in safe mode or offline, stopped from Settings).
      if (next.phase === "ready" || next.phase === "idle") return finish();
      const failed = next.phase === "error";
      hint.textContent = tr(failed ? "hearing.error" : "hearing.downloading");
      amount.textContent = amountOf(lang, next);
      bar.max = next.size;
      bar.value = next.received;
      amount.hidden = failed;
      bar.hidden = failed;
      // New buttons only for a new step: the one with the focus stays while the bytes come.
      if (next.phase !== shown) {
        shown = next.phase;
        const last = failed
          ? button("voice.retry", true, () => look(host.retry()))
          : button("hearing.hide", false, finish);
        actions.replaceChildren(...(failed ? [button("said.close", false, finish)] : []), last);
        last.focus();
      }
      if (!failed) timer = setTimeout(() => look(host.status()), every);
    };
    actions.append(
      button("hearing.no", false, () => {
        answered = true;
        saved = host.choose(state.version, false);
        finish();
      }),
      button("voice.download", true, () => {
        answered = true;
        look(host.choose(state.version, true));
      }),
    );
    // Escape: no answer, or the download hidden.
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!answered) saved = host.later();
      finish();
    });
    dialog.addEventListener("keydown", (event) => event.stopPropagation());
    signal.addEventListener("abort", finish, { once: true });
    shell.append(dialog);
    dialog.showModal();
  });
  await saved.catch(() => {});
}
