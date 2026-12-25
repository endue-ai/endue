// Writing mail without the DOM: addresses as people type them (RFC 5322 mailbox lists, the common
// forms), the draft a reply, a reply to all or a forward starts from, the quoted text, the Re: and
// Fwd: subjects, and the checks before a send. Pure functions, so the tests run them in Node.
import { subjectOf } from "./format.js";
import { messageTarget } from "./state.js";
import { Failure } from "./words.js";

/**
 * @typedef {import("./model.js").Message} Message
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ name?: string, email?: string }} PersonRef
 * @typedef {{
 *   id: string, account?: string, to: string, cc: string, bcc: string, subject: string, body: string,
 *   inReplyTo?: string, references?: string[], replyTo?: { source: Message["source"], id: string },
 *   calendar?: { method: string, ics: string }, savedAt: string,
 * }} Draft
 * A draft as the composer holds it and the store keeps it: addresses as text, the way they were typed.
 */

const EMAIL = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;

/**
 * Split an address line on the commas and semicolons outside quotes and angle brackets.
 * @param {string} line
 */
function splitAddresses(line) {
  /** @type {string[]} */
  const parts = [];
  let current = "";
  let quoted = false;
  let depth = 0;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "<") depth++;
    else if (!quoted && c === ">") depth = Math.max(0, depth - 1);
    if ((c === "," || c === ";") && !quoted && depth === 0) {
      parts.push(current);
      current = "";
    } else current += c;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/**
 * Read one address: `Mina <mina@example.com>`, `"Park, Jun" <jun@example.com>`,
 * `mina@example.com` or `<mina@example.com>`. Undefined when it is not an address.
 * @param {string} text
 * @returns {PersonRef | undefined}
 */
export function parseAddress(text) {
  const t = text.trim();
  const angled = /^(.*?)\s*<([^<>\s]+)>$/.exec(t);
  if (angled) {
    const email = (angled[2] ?? "").toLowerCase();
    if (!EMAIL.test(email)) return undefined;
    const name = (angled[1] ?? "")
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .replace(/\\(["\\])/g, "$1");
    return name ? { name, email } : { email };
  }
  return EMAIL.test(t) ? { email: t.toLowerCase() } : undefined;
}

/**
 * Read a line of addresses. Every part is an address or lands in `invalid`.
 * @param {string} line
 * @returns {{ people: PersonRef[], invalid: string[] }}
 */
export function parseAddresses(line) {
  /** @type {PersonRef[]} */
  const people = [];
  /** @type {string[]} */
  const invalid = [];
  for (const part of splitAddresses(line)) {
    const person = parseAddress(part);
    if (!person) invalid.push(part);
    else if (!people.some((p) => p.email === person.email)) people.push(person);
  }
  return { people, invalid };
}

/** Write one address the way it is read back: `Mina <mina@example.com>`. @param {PersonRef} p */
export function formatAddress(p) {
  const name = p.name?.trim();
  if (!p.email) return name ?? "";
  if (!name) return p.email;
  return /[,;<>"]/.test(name)
    ? `"${name.replace(/["\\]/g, "\\$&")}" <${p.email}>`
    : `${name} <${p.email}>`;
}

export const formatAddresses = (/** @type {PersonRef[]} */ people) =>
  people.map(formatAddress).join(", ");

/**
 * A subject with one prefix: "Re: x" stays "Re: x"; "RE: x", "Fwd: x" and "FW: x" are recognised.
 * @param {"Re" | "Fwd"} prefix
 * @param {string} subject
 * @param {Say} t
 */
export function prefixed(prefix, subject, t) {
  const trimmed = subject.trim();
  const own = prefix === "Re" ? /^re\s*:\s*/i : /^(fwd?|wg)\s*:\s*/i;
  if (own.test(trimmed)) return `${prefix}: ${trimmed.replace(own, "")}`;
  return `${prefix}: ${trimmed || t("noSubject")}`;
}

/** Every line of a text with "> " in front; already quoted lines gain another ">". */
export const quoted = (/** @type {string} */ text) =>
  text
    .replace(/\s+$/, "")
    .split("\n")
    .map((line) => (line.startsWith(">") ? `>${line}` : `> ${line}`))
    .join("\n");

const fresh = () => `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const mine = (/** @type {string[]} */ addresses) =>
  new Set(addresses.map((a) => a.trim().toLowerCase()).filter(Boolean));
const without = (/** @type {PersonRef[]} */ people, /** @type {Set<string>} */ drop) =>
  people.filter((p) => !p.email || !drop.has(p.email.toLowerCase()));
const dedupe = (/** @type {PersonRef[]} */ people) => {
  /** @type {PersonRef[]} */
  const out = [];
  for (const p of people) if (!out.some((o) => o.email && o.email === p.email)) out.push(p);
  return out;
};

/**
 * The In-Reply-To and References a reply carries (RFC 5322 §3.6.4), when the original has an id.
 * @param {Message} message
 */
export function threading(message) {
  if (!message.messageId) return {};
  const references = [...message.references, message.messageId].slice(-20);
  return { inReplyTo: message.messageId, references };
}

/**
 * The draft of a reply: to the sender (or to everyone but the person, with `all`), the Re: subject,
 * the original quoted under an attribution line, and the threading headers.
 * @param {Message} message
 * @param {{ all?: boolean, addresses?: string[], signature?: string, now?: string }} options
 * `addresses` are the person's own, left out of a reply to all.
 * @param {Say} t the words of the quote line go into the mail, in the person's language
 * @returns {Draft}
 */
export function replyDraft(message, options, t) {
  const me = mine(options.addresses ?? []);
  const sender = message.from;
  let to = [sender];
  /** @type {PersonRef[]} */
  let cc = [];
  if (options.all) {
    to = dedupe(without([sender, ...message.to], me));
    cc = dedupe(without(message.cc, me)).filter((p) => !to.some((t) => t.email === p.email));
    if (to.length === 0) to = [sender];
  }
  const from = sender.name
    ? `${sender.name} <${sender.email ?? ""}>`.replace(" <>", "")
    : sender.email;
  const wrote = t("reply.wrote", {
    date: message.receivedAt,
    who: from ?? t("reply.someone"),
  });
  const body = `\n\n${options.signature ? `${options.signature}\n\n` : ""}${wrote}\n${quoted(message.body)}\n`;
  return {
    id: fresh(),
    account: `${message.source.connector}/${message.source.instance}`,
    to: formatAddresses(to),
    cc: formatAddresses(cc),
    bcc: "",
    subject: prefixed("Re", subjectOf(message, t), t),
    body,
    ...threading(message),
    replyTo: { source: message.source, id: message.id },
    savedAt: options.now ?? new Date().toISOString(),
  };
}

/**
 * The draft of a forward: no recipient yet, the Fwd: subject, the original under a header block.
 * @param {Message} message
 * @param {{ signature?: string, now?: string }} options
 * @param {Say} t the words of the header go into the mail, in the person's language
 * @returns {Draft}
 */
export function forwardDraft(message, options, t) {
  const header = [
    t("forward.header"),
    t("forward.from", { value: formatAddress(message.from) }),
    t("forward.date", { value: message.receivedAt }),
    t("forward.subject", { value: subjectOf(message, t) }),
    t("forward.to", { value: formatAddresses(message.to) }),
    ...(message.cc.length ? [t("forward.cc", { value: formatAddresses(message.cc) })] : []),
  ].join("\n");
  const body = `\n\n${options.signature ? `${options.signature}\n\n` : ""}${header}\n\n${message.body}\n`;
  return {
    id: fresh(),
    account: `${message.source.connector}/${message.source.instance}`,
    to: "",
    cc: "",
    bcc: "",
    subject: prefixed("Fwd", subjectOf(message, t), t),
    body,
    ...(message.messageId ? { references: [...message.references, message.messageId] } : {}),
    savedAt: options.now ?? new Date().toISOString(),
  };
}

/**
 * An empty draft, or one started from a command's arguments.
 * @param {{ to?: string, cc?: string, bcc?: string, subject?: string, body?: string,
 *   account?: string, signature?: string, now?: string }} given
 * @returns {Draft}
 */
export function newDraft(given = {}) {
  const signature = given.signature ? `\n\n${given.signature}` : "";
  return {
    id: fresh(),
    ...(given.account ? { account: given.account } : {}),
    to: given.to ?? "",
    cc: given.cc ?? "",
    bcc: given.bcc ?? "",
    subject: given.subject ?? "",
    body: `${given.body ?? ""}${signature}`,
    savedAt: given.now ?? new Date().toISOString(),
  };
}

/** @param {Record<string, unknown>} given */
export function draftFields(given) {
  const { to, cc, bcc, subject, body } = given;
  return {
    ...(typeof to === "string" ? { to } : {}),
    ...(typeof cc === "string" ? { cc } : {}),
    ...(typeof bcc === "string" ? { bcc } : {}),
    ...(typeof subject === "string" ? { subject } : {}),
    ...(typeof body === "string" ? { body } : {}),
  };
}

/**
 * Resolve the reply or forward exactly as named. An empty compose has no original.
 * @param {Record<string, unknown>} given
 * @param {(target: ReturnType<typeof messageTarget>) => Promise<Message>} named
 */
export function originalFor(given, named) {
  if (given.replyTo !== undefined && given.forward !== undefined)
    throw new Error("Choose either a reply or a forward.");
  const original = given.replyTo ?? given.forward;
  if (given.replyTo === undefined && given.forward === undefined) return undefined;
  return named(messageTarget(original));
}

/**
 * The same draft for the composer and the reviewed send command.
 * @param {Record<string, unknown>} given
 * @param {{ signature: string, addresses: string[], now: string, account?: string | undefined }} options
 * @param {Message | undefined} original
 * @param {Say} t
 */
export function composeDraft(given, options, original, t) {
  const fields = draftFields(given);
  if (!original) {
    const account = typeof given.account === "string" ? given.account : options.account;
    return newDraft({
      ...fields,
      ...(account ? { account } : {}),
      signature: options.signature,
      now: options.now,
    });
  }
  const base =
    given.forward === undefined
      ? replyDraft(original, { ...options, all: given.all === true }, t)
      : forwardDraft(original, options, t);
  return { ...base, ...fields, body: (fields.body ?? "") + base.body };
}

/**
 * Whether a draft holds nothing anyone wrote: no recipient, no subject, and no text but the
 * signature the app puts in a new message. A blank draft is never kept, and goes without asking.
 * @param {Pick<Draft, "to" | "cc" | "bcc" | "subject" | "body">} draft
 * @param {string} [signature]
 */
export function blank(draft, signature = "") {
  const empty = (/** @type {string | undefined} */ text) => (text ?? "").trim() === "";
  const body = (draft.body ?? "").trim();
  return (
    [draft.to, draft.cc, draft.bcc, draft.subject].every(empty) &&
    (body === "" || body === signature.trim())
  );
}

/** Said when there is no account to send from, on Send and on Refresh. */
export const NO_ACCOUNT = "No mail account is connected yet.";

/**
 * What stops a draft from being sent; an empty list means it can go. Each is a Failure: English for
 * an agent, a code for the page to word. `accounts` are the ones there are to send from: with none,
 * there is nothing to choose.
 * @param {Draft} draft
 * @param {string[]} [accounts]
 */
export function problemsFor(draft, accounts = []) {
  /** @type {Failure[]} */
  const problems = [];
  const to = parseAddresses(draft.to);
  const cc = parseAddresses(draft.cc);
  const bcc = parseAddresses(draft.bcc);
  if (!draft.account) {
    problems.push(
      accounts.length === 0
        ? new Failure("noAccount", {}, NO_ACCOUNT)
        : new Failure("chooseAccount", {}, "Choose the account to send from."),
    );
  }
  if (to.people.length + cc.people.length + bcc.people.length === 0)
    problems.push(new Failure("noRecipient", {}, "Add at least one recipient."));
  for (const bad of [...to.invalid, ...cc.invalid, ...bcc.invalid])
    problems.push(new Failure("badAddress", { address: bad }, `${bad} is not an email address.`));
  return problems;
}

/** The same in English, as sentences. @param {Draft} draft @param {string[]} [accounts] */
export const problemsOf = (draft, accounts = []) =>
  problemsFor(draft, accounts).map((problem) => problem.message);

/**
 * The arguments of the connector's send command for a draft: people as `{ name, email }`, the
 * subject, the body, the threading headers and the calendar part when the draft answers an
 * invitation. `instance` names the account the connector sends from.
 * @param {Draft} draft
 * @param {Say} t
 */
export function sendArgs(draft, t) {
  const [, instance = "default"] = (draft.account ?? "").split("/");
  const list = (/** @type {string} */ line) => parseAddresses(line).people;
  const cc = list(draft.cc);
  const bcc = list(draft.bcc);
  return {
    instance,
    to: list(draft.to),
    ...(cc.length ? { cc } : {}),
    ...(bcc.length ? { bcc } : {}),
    subject: draft.subject.trim() || t("noSubject"),
    body: draft.body,
    ...(draft.inReplyTo ? { inReplyTo: draft.inReplyTo } : {}),
    ...(draft.references?.length ? { references: draft.references } : {}),
    ...(draft.replyTo ? { replyTo: draft.replyTo } : {}),
    ...(draft.calendar ? { calendar: draft.calendar } : {}),
  };
}
