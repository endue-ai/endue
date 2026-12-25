/**
 * The app outside the desk a call of hers works in (ADR 0790): her own commands for the Mac's Mail,
 * Notes, Safari and Reminders (ADR 0765, `desk-sys` scripting and EventKit), and a computer call
 * that names an app by its bundle id or name, or one of its windows by the number the OS gives it.
 * Such a call has a row and a thread of its own, named after the app, and its thread reaches that
 * app's window over other apps (`outside-threads.ts`). Pure.
 */

/** An app outside the desk, as a call names it. */
export interface OsApp {
  /** Its bundle id (`com.apple.mail`) or its name, as said; empty when only a window is named. */
  app: string;
  /** What a row and a tag call it. */
  name: string;
  /** One of its windows, by the OS's number (`endue.computer.windows`). */
  window?: number;
}

/** What a computer call's arguments name. */
export interface OsHint {
  app?: string;
  window?: number;
}

/** Her own commands that read or write a Mac app, by their prefix. */
const OWN: readonly (readonly [string, Omit<OsApp, "window">])[] = [
  ["desk.apple-mail.", { app: "com.apple.mail", name: "Mail" }],
  ["desk.apple-notes.", { app: "com.apple.Notes", name: "Notes" }],
  ["desk.safari.", { app: "com.apple.Safari", name: "Safari" }],
  ["desk.reminders.", { app: "com.apple.reminders", name: "Reminders" }],
];

/** The computer app's commands, which name the app they act in (`apps/computer`). */
export const COMPUTER = "endue.computer.";

/** Her tool for the person's iPhone (ADR 0954): what it works in is the mirror, whatever app it names. */
export const PHONE = "endue.computer.phone";
const MIRROR = "com.apple.ScreenContinuity";

/** A bundle id: reverse-DNS, two dots or more. */
const BUNDLE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+){2,}$/;

/** What a row calls `app`: the last part of a bundle id, capitalised, or the name as said. */
export function appName(app: string): string {
  const said = app.trim();
  if (said === MIRROR) return "iPhone";
  if (!BUNDLE.test(said)) return said;
  const last = said.slice(said.lastIndexOf(".") + 1);
  return last.charAt(0).toUpperCase() + last.slice(1);
}

/** What a computer call's arguments name of an app: its `app`, and a window's number. */
export function osHintOf(command: string, args: unknown): OsHint | undefined {
  if (!command.startsWith(COMPUTER)) return undefined;
  if (command === PHONE) return { app: MIRROR };
  const named = (args ?? {}) as Record<string, unknown>;
  const app = typeof named.app === "string" ? named.app.trim() : "";
  const window =
    typeof named.window === "number" && Number.isInteger(named.window) && named.window >= 0
      ? named.window
      : undefined;
  if (!app && window === undefined) return undefined;
  return { ...(app ? { app } : {}), ...(window === undefined ? {} : { window }) };
}

/**
 * The app a computer call's answer says it reached (`result.app`, ADR 0792): a press on an element,
 * a click, typing or a look in the app in front name no app in their arguments, but their answer
 * does, so the call's thread goes to that app's window.
 */
export function osAnsweredOf(command: string, result: unknown): OsHint | undefined {
  if (!command.startsWith(COMPUTER)) return undefined;
  // Its row has the mirror already, by its bundle id.
  if (command === PHONE) return undefined;
  const app = ((result ?? {}) as { app?: { name?: unknown } }).app;
  const name = typeof app?.name === "string" ? app.name.trim() : "";
  return name ? { app: name } : undefined;
}

/**
 * The app outside the desk a call of `command` works in: one of her own Mac commands, or a computer
 * call whose arguments (`hint`) name one.
 */
export function osAppOf(command: string, hint?: OsHint): OsApp | undefined {
  const own = OWN.find(([prefix]) => command.startsWith(prefix));
  if (own) return { ...own[1] };
  if (!command.startsWith(COMPUTER) || !hint) return undefined;
  const app = hint.app ?? "";
  if (!app && hint.window === undefined) return undefined;
  // A window alone is the computer's to name: it acts on it for her.
  const name = app ? appName(app) : "Computer";
  return { app, name, ...(hint.window === undefined ? {} : { window: hint.window }) };
}

/** The key a row of `os` has: the app, else its window. */
export const osKey = (os: Pick<OsApp, "app" | "window">): string =>
  os.app ? `app:os:${os.app.toLowerCase()}` : `app:os:#${os.window}`;
