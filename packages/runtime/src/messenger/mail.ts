/**
 * The message a held call would send, read from its args (ADR 0960), so the chat asks with what goes
 * to whom rather than with a command's name. Only the commands that carry the whole message in their
 * args: Mail's own (ADR 0768) and the Mail app's. Undefined for any other call, and for one whose
 * args no longer name whom it goes to. Pure.
 */
import type { PermApprovalData } from "@endue-ai/bridge";

const SENDS = new Set([
  "desk.apple-mail.send",
  "endue.mail.send-message",
  "endue.mail-accounts.mail.send",
]);

export interface Mail {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  /** The files' names. */
  files: string[];
  /** The body here is only its beginning. */
  cut: boolean;
}

const texts = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;]\s*/u) : [])
    .map((v) => {
      if (typeof v === "string") return v.trim();
      const { name, address, email, path } = (v ?? {}) as Record<string, unknown>;
      const mail = typeof address === "string" ? address : typeof email === "string" ? email : "";
      if (typeof name === "string" && name.trim()) return mail ? `${name} <${mail}>` : name.trim();
      return mail || (typeof path === "string" ? path : "");
    })
    .filter(Boolean);

const fileName = (path: string) => path.split(/[\\/]/u).filter(Boolean).at(-1) ?? path;

export function mailOf(data: PermApprovalData): Mail | undefined {
  if (data.action !== "cmd.invoke" || !SENDS.has(data.target)) return undefined;
  if (data.preview?.kind !== "args") return undefined;
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(data.preview.text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const to = texts(args.to);
  if (to.length === 0) return undefined;
  const said = (key: string) => (typeof args[key] === "string" ? (args[key] as string).trim() : "");
  const body = said("body");
  return {
    to,
    cc: texts(args.cc),
    subject: said("subject"),
    body,
    files: texts(args.attachments).map(fileName),
    cut: data.preview.truncated === true && body.endsWith("…"),
  };
}
