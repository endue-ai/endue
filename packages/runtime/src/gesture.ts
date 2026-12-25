/**
 * A command the person ran with a gesture (a bound key, a notice's button, a shell button) says why
 * it failed, in the palette's words (apps/palette/ui/main.js): anything but `cancelled` posts one
 * error notice, "<command> failed" with the reason, and is logged. `cancelled` is the person backing
 * out (a pick closed), so it says nothing.
 */
import { resolveLanguage } from "@endue-ai/bridge";
import { failureKind, failureNotice, failureText, ownText } from "@endue-ai/ui";
import { CommandError, type Commands } from "./commands";
import type { NoticeInput } from "./notify";
import { policyText } from "./policies/words";

/** Where a failure is said: the desk's notices (desk.notify). */
export type Notify = (input: NoticeInput) => unknown;

/** What a gesture needs of the desk; the Runtime is one. */
export interface GestureDesk {
  readonly commands: Pick<Commands, "run" | "list">;
  notify: Notify;
}

/** Whether the person backed out: no failure to report. */
export function isCancelled(error: unknown): boolean {
  return error instanceof CommandError && error.code === "cancelled";
}

/**
 * Why `error` happened, in one text: for a notice or a bubble, which have no Details (ADR 0932). The
 * command's `id`, when given, is taken off the front (Commands.run puts it there), and so is a failed
 * bridge call's method and code. What this computer cannot do keeps the core's own reason ("Codex is
 * not installed anywhere the desk looks"): it says more than the words for that kind.
 */
export function whyOf(error: unknown, id?: string): string {
  const text = failureText(error);
  const own = id !== undefined && text.startsWith(`${id}: `) ? text.slice(id.length + 2) : error;
  return failureKind(own) === "unsupported" ? ownText(own) : failureNotice(own);
}

/**
 * One error notice titled `title` with the reason, and a log line; nothing for `cancelled`. The
 * status line cuts its one line short, so the reason starts with what went wrong; the log keeps the
 * whole error.
 */
export function reportFailure(notify: Notify, title: string, error: unknown, id?: string): void {
  if (isCancelled(error)) return;
  console.error(id ? `desk: ${id} failed:` : `desk: ${title}:`, error);
  notify({ caller: "desk", title, body: whyOf(error, id), level: "error" });
}

/** The language the desk speaks, as its page says it (shell/Desk.ts). */
const spoken = () => resolveLanguage(globalThis.document?.documentElement.lang ?? "", []);

/** Run `id` for the person: true once it answered, false once its failure was reported. */
export async function runGesture(desk: GestureDesk, id: string, args?: unknown): Promise<boolean> {
  try {
    await desk.commands.run(id, args);
    return true;
  } catch (error) {
    const name = desk.commands.list().find((command) => command.id === id)?.title ?? id;
    reportFailure(desk.notify, policyText(spoken(), "commandFailed", { name }), error, id);
    return false;
  }
}
