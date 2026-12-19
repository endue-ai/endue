// Crash reports from the shell's window (#322). Uncaught errors and rejections go to the app's
// desk_crash command, which writes a redacted report in the data folder (crates/desk-crash); the
// same message once, five at most per run. At start the newest report not shown yet comes back from
// take_last_crash, and one card says so: Show report, Copy, close. App frames are sandboxed and
// cross-origin, so only the shell's own errors are seen. Nothing leaves the computer until the person
// allows it on that card (ADR 0826): crash_upload says whether reports go to endue and keeps the
// answer, and from then on the app sends this report and every later one; the same button stops it.
// An error before the desk is ready is not a crash (#566): it goes to the console, the app's dev log;
// a start that never gets ready says so itself, and a process that dies leaves its exit report.

import { type Lang, words } from "./words";

/** The app commands this module calls. */
export type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** The most reports one run sends. */
export const MAX_REPORTS = 5;

function text(value: unknown): { message: string; stack: string } {
  if (value instanceof Error)
    return { message: `${value.name}: ${value.message}`, stack: value.stack ?? "" };
  return { message: String(value), stack: "" };
}

/**
 * Send the window's uncaught errors and rejections to desk_crash, from the time `ready` settles
 * when one is given; returns the function that stops.
 */
export function reportCrashes(win: Window, invoke: Invoke, ready?: Promise<unknown>): () => void {
  const sent = new Set<string>();
  let started = ready === undefined;
  void ready?.finally(() => {
    started = true;
  });
  const send = (message: string, stack: string) => {
    if (!started) {
      console.warn(`endue startup warning — ${message}`);
      return;
    }
    if (!message || sent.has(message) || sent.size >= MAX_REPORTS) return;
    sent.add(message);
    void invoke("desk_crash", { message, stack }).catch(() => {});
  };
  const onError = (event: ErrorEvent) => {
    const { message, stack } = event.error == null ? text(event.message) : text(event.error);
    send(message || event.message, stack);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    const { message, stack } = text(event.reason);
    send(`Unhandled rejection: ${message}`, stack);
  };
  win.addEventListener("error", onError);
  win.addEventListener("unhandledrejection", onRejection);
  return () => {
    win.removeEventListener("error", onError);
    win.removeEventListener("unhandledrejection", onRejection);
  };
}

/** How long Copy says Copied before it is Copy again. */
export const COPIED_MS = 2000;

/** Whether reports go to endue, as crash_upload answers; null when the shell has no such command. */
async function uploading(invoke: Invoke, on?: boolean): Promise<boolean | null> {
  const answer = await (on === undefined ? invoke("crash_upload") : invoke("crash_upload", { on }));
  const said = (answer as { on?: unknown } | null)?.on;
  return typeof said === "boolean" ? said : null;
}

/**
 * The card for last time's crash, when there is a report not shown yet, in the desk's language:
 * Show report (the redacted JSON), Copy, Send reports automatically (or Stop sending, once allowed)
 * and Close. It is a dialog (SH-14): focus goes to it, Escape closes it and focus goes back where it
 * was. Resolves with whether it showed.
 */
export async function showLastCrash(
  root: HTMLElement,
  invoke: Invoke,
  copy: (text: string) => Promise<void>,
  lang: Lang = "en",
): Promise<boolean> {
  const say = (id: string, params?: Record<string, string>) =>
    words(lang, `desk.crash.${id}`, params);
  const report = await invoke("take_last_crash").catch(() => null);
  if (!report) return false;
  let on = await uploading(invoke).catch(() => null);
  const doc = root.ownerDocument;
  const json = JSON.stringify(report, null, 2);
  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Record<string, string>,
    label?: string,
  ) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
    if (label !== undefined) node.textContent = label;
    return node;
  };
  const card = el("section", {
    class: "crash-card",
    role: "alertdialog",
    "aria-labelledby": "crash-title",
  });
  card.setAttribute("aria-describedby", "crash-detail");
  const title = el("p", { id: "crash-title", class: "crash-title" }, say("title"));
  const detail = el("p", { id: "crash-detail", class: "crash-detail" });
  const show = el(
    "button",
    { type: "button", class: "btn btn-outline", "aria-expanded": "false" },
    say("show"),
  );
  const copyButton = el("button", { type: "button", class: "btn btn-outline" }, say("copy"));
  const send = el("button", { type: "button", class: "btn btn-outline crash-send" });
  const close = el("button", {
    type: "button",
    class: "icon-button crash-close",
    "aria-label": say("close"),
  });
  close.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
  const copyNote = el("p", { class: "crash-detail", role: "status" });
  // What the card says about endue: nothing sent, or sent as allowed; a shell without crash_upload
  // sends nothing and offers nothing.
  const showUpload = () => {
    detail.textContent = say(on ? "sending" : "detail");
    send.textContent = say(on ? "stop" : "allow");
  };
  showUpload();
  send.addEventListener("click", () => {
    send.disabled = true;
    copyNote.textContent = "";
    void uploading(invoke, !on)
      .then(
        (answer) => {
          on = answer ?? on;
        },
        (error: unknown) => {
          const r = error instanceof Error ? error.message : String(error);
          copyNote.textContent = say("uploadFailed", { r: r.replace(/\.$/u, "") });
        },
      )
      .finally(() => {
        send.disabled = false;
        showUpload();
      });
  });
  const body = el("pre", { class: "crash-report", tabindex: "0" }, json);
  body.hidden = true;
  show.addEventListener("click", () => {
    body.hidden = !body.hidden;
    show.setAttribute("aria-expanded", String(!body.hidden));
    show.textContent = say(body.hidden ? "show" : "hide");
  });
  // Copied for a moment, then Copy again; a failure says why and what to do instead.
  let reset: ReturnType<typeof setTimeout> | undefined;
  copyButton.addEventListener("click", () => {
    clearTimeout(reset);
    void copy(json).then(
      () => {
        copyNote.textContent = "";
        copyButton.textContent = say("copied");
        reset = setTimeout(() => {
          copyButton.textContent = say("copy");
        }, COPIED_MS);
      },
      (error: unknown) => {
        const r = error instanceof Error ? error.message : String(error);
        copyNote.textContent = say("copyFailed", { r: r.replace(/\.$/u, "") });
      },
    );
  });
  const before = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
  const dismiss = () => {
    clearTimeout(reset);
    card.remove();
    if (before?.isConnected) before.focus();
  };
  close.addEventListener("click", dismiss);
  card.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });
  const actions = el("div", { class: "crash-actions" });
  actions.append(show, copyButton);
  if (on !== null) actions.append(send);
  card.append(close, title, detail, actions, copyNote, body);
  root.append(card);
  show.focus();
  return true;
}
