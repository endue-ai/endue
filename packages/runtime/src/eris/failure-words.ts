/**
 * Why a call failed, in the person's words (FT-06, ADR 0923). The core and the apps write their
 * errors for the agent that called: what went wrong, then what to do about it ("Tell them in one
 * line why…", "look again"). The person reads only what went wrong, in the desk's language when the
 * desk knows the error: by its words (an app asleep, closed or not open, macOS not asked yet or
 * refused, the keyboard elsewhere, a stop, a no), else by its code (`<method>: <code>: …`), else its
 * own sentences as written, without the method and the code before them and without those written
 * for the agent (that name the person, or a command to run). The error's own words stay for whoever
 * looks closer. Pure.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";

/** The errors of the desk's own that a person can read better than their words. */
export type FailureKind =
  | "stopped"
  | "left"
  | "notRunning"
  | "gone"
  | "notAsked"
  | "refused"
  | "closed"
  | "keyboard"
  | "keyboardOther"
  | "changed"
  | "computerStopped"
  | "everythingStopped"
  | "notApproved";

export interface Failure {
  kind: FailureKind;
  /** The app the error names, when it names one: what Reload loads again, what the words name. */
  app?: string;
}

/**
 * The desk's errors by their words, anywhere in the line, since a caller may put its command's id
 * and the error's code before them: `apps.ts`, `frames/sleepers.ts` and the core's command
 * registry; `core_scripting.rs` for macOS's answer for an app (ADR 0765); `computer/as_seen.rs` and
 * `computer/hold.rs` for an act on the computer (ADR 0897); `approvals.rs` for a no.
 */
const KNOWN: [FailureKind, RegExp][] = [
  ["stopped", /(\S+) is asleep and its frame cannot load/],
  ["left", /(\S+) (?:was unloaded|stopped|reloaded|was unregistered) before it answered/],
  ["notRunning", /(\S+) is not running\b/],
  ["gone", /^no command (\S+)/],
  ["notAsked", /macOS has not yet asked the person whether endue may use ([^.]+)\./],
  ["refused", /The person has not allowed endue to use ([^.]+)\./],
  ["closed", /(?:^|: )([^:]+?) is not open, and reading it never opens it/],
  ["keyboardOther", /another (?:window|field) has the keyboard now/],
  ["keyboard", /(?:^|: )([^:]+?) has the keyboard now/],
  ["changed", /the app or computer approval changed before input/],
  ["computerStopped", /computer use is stopped/],
  ["everythingStopped", /^Everything is stopped: resume first/],
  ["notApproved", /the person did not approve /],
];

/** The error codes a person can be told in a few words of their own. */
const CODES = [
  "permission_denied",
  "invalid_params",
  "not_found",
  "timeout",
  "cancelled",
  "unsupported",
  "offline",
  "signed_out",
  "forbidden",
] as const;
type Code = (typeof CODES)[number];
/** Each code's words in the catalogs, whose ids take no underscore. */
const CODE_WORDS = {
  permission_denied: "permissionDenied",
  invalid_params: "invalidParams",
  not_found: "notFound",
  timeout: "timeout",
  cancelled: "cancelled",
  unsupported: "unsupported",
  offline: "offline",
  signed_out: "signedOut",
  forbidden: "forbidden",
} as const satisfies Record<Code, string>;

/** Every code a bridge error has (`ErrorCode`): a message may lead with any of them. */
const ALL_CODES = [...CODES, "already_exists", "io_error", "invalid_value", "internal"];
/** A method's id or an error's code before the words, as `computer.input.keys: not_found: `. */
const PREFIX = new RegExp(`^(?:(?:[\\w-]+[._][\\w.#-]*|${ALL_CODES.join("|")}):(?: |$))+`);
/** The longest text shown; the error's own words keep the rest. */
const MAX = 160;
/** A sentence written for the agent: it names the person, a command to run or an argument to pass. */
const FOR_AGENT =
  /\b(?:the person|they|them|their)\b|\b[a-z][\w-]*(?:\.[a-z][\w-]*){2,}\b|\b\w+: (?:true|false)\b/i;

/** What a failed call's message says, when the desk knows it. */
export function failureOf(message: string | undefined): Failure | undefined {
  if (!message) return undefined;
  for (const [kind, words] of KNOWN) {
    const found = words.exec(message);
    if (!found) continue;
    const app = found[1]?.trim().replace(/[:.,]$/, "");
    return kind === "gone" || !app ? { kind } : { kind, app };
  }
  return undefined;
}

/** The code the message leads with, after any method's id, when it is one a person is told. */
export function codeOf(message: string): Code | undefined {
  const lead = PREFIX.exec(message.trim())?.[0] ?? "";
  const codes = lead.split(":").map((c) => c.trim());
  return codes.findLast((c): c is Code => (CODES as readonly string[]).includes(c));
}

/**
 * The message's own sentences as written, without the ids and the code before them: the first
 * always (cut at `MAX`), then each next one while it fits in `MAX` and is not written for the agent.
 */
export function ownWords(message: string): string | undefined {
  const text = message.trim().replace(PREFIX, "").trim();
  if (!text) return undefined;
  const [first = "", ...rest] = text.split(/(?<=[.;])\s+/);
  if (first.length > MAX) return `${first.slice(0, MAX - 1).trimEnd()}…`;
  let words = first;
  for (const next of rest) {
    if (FOR_AGENT.test(next) || words.length + 1 + next.length > MAX) break;
    words = `${words} ${next}`;
  }
  return words;
}

/** Why a failed row failed, in the person's words when the desk knows it. */
export function failureWords(lang: Language, message: string | undefined): string | undefined {
  if (!message?.trim()) return undefined;
  const failure = failureOf(message);
  if (failure)
    return erisText(lang, `failure.${failure.kind}`, failure.app ? { app: failure.app } : {});
  const code = codeOf(message);
  if (code) return erisText(lang, `failure.code.${CODE_WORDS[code]}`);
  return ownWords(message);
}
