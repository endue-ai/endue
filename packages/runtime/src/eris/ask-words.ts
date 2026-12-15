/**
 * An agent's held call in words, and how much of the person's word it takes (ADR 0621): what
 * sends, pays, publishes or deletes takes the number on screen, as desk-spoken's critical words
 * say for a spoken command (ADR 0444); every other call takes a yes.
 */
import type { Language, PermApprovalData } from "@endue-ai/bridge";
import type { Tier } from "./asks";
import { erisText } from "./copy";

/** Words that send, pay, publish or destroy: a whole word in Latin script, else anywhere. */
const CRITICAL = [
  "보내",
  "전송",
  "결제",
  "구매",
  "주문",
  "송금",
  "이체",
  "게시",
  "올리기",
  "삭제",
  "지우기",
  "비우기",
  "초기화",
  "送信",
  "削除",
  "購入",
  "支払",
  "发送",
  "删除",
  "支付",
  "购买",
  "send",
  "pay",
  "buy",
  "purchase",
  "order",
  "transfer",
  "post",
  "publish",
  "push",
  "delete",
  "remove",
  "trash",
  "erase",
  "wipe",
  "reset",
  "submit",
  "envoyer",
  "supprimer",
  "payer",
  "senden",
  "löschen",
  "bezahlen",
];

/** Whether `text` names an act that cannot be taken back. */
export function critical(text: string): boolean {
  const spaced = ` ${text
    .toLowerCase()
    .replace(/[._/:"'()[\]-]+/gu, " ")
    .replace(/\s+/gu, " ")} `;
  return CRITICAL.some((word) =>
    /^[a-zäöüéè]+$/u.test(word) ? spaced.includes(` ${word} `) : spaced.includes(word),
  );
}

/** The tier of an agent's held call: its command (id and title), its target and its preview. */
export function approvalTier(data: PermApprovalData, title?: string): Tier {
  if (data.action === "net.fetch") return /^\s*delete\b/iu.test(data.preview?.text ?? "") ? 3 : 2;
  if (data.action === "fs.write" || data.action === "proc.spawn") return 2;
  if (data.action === "memory.remember" || data.action === "system.act") return 2;
  const said = [
    data.target,
    title ?? "",
    data.preview?.kind === "args" ? "" : (data.preview?.text ?? ""),
  ];
  return said.some(critical) ? 3 : 2;
}

type What = "write" | "run" | "fetch" | "command" | "web" | "remember" | "computer" | "system";

const whatOf = (action: PermApprovalData["action"]): What => {
  if (action === "fs.write") return "write";
  if (action === "proc.spawn") return "run";
  if (action === "net.fetch") return "fetch";
  if (action === "cmd.invoke") return "command";
  if (action === "web.act") return "web";
  if (action === "memory.remember") return "remember";
  if (action === "system.act") return "system";
  return "computer";
};

const short = (text: string, max = 80) => {
  const line =
    text
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/**
 * Held calls the desk's undo cannot take back (ADR 0655): a held command is an irreversible one,
 * which names no undo; a spawn, a fetch, a web act, a click, typing, keys, a drag, a verb, a quit
 * and a restart have no inverse. A file write and a kept fact can be taken back.
 */
const NO_UNDO = new Set<PermApprovalData["action"]>([
  "cmd.invoke",
  "proc.spawn",
  "net.fetch",
  "web.act",
  "computer.input.click",
  "computer.input.type",
  "computer.input.keys",
  "computer.input.drag",
  "computer.do",
  "computer.apps.quit",
  "system.act",
]);

/**
 * The question for a held call: who (none for Eris's own), what, and on what. A command is named
 * by its title, or by what the caller says it does (`said`, ask-work.ts); an act on the computer
 * by its preview, which says it in words. A call the desk cannot undo says so; a tier 3 one
 * already does when it asks for the number.
 */
export function approvalLine(
  lang: Language,
  data: PermApprovalData,
  who: string | null,
  title?: string,
  said?: { what: string; target: string },
): string {
  const kind = whatOf(data.action);
  const what =
    said?.what ??
    (kind === "command"
      ? erisText(lang, "ask.what.command", { title: title ?? data.target })
      : erisText(lang, `ask.what.${kind}`));
  const preview = data.preview && data.preview.kind !== "args" && data.preview.kind !== "diff";
  const target = short(
    said?.target ?? (preview ? (data.preview?.text ?? data.target) : data.target),
  );
  const line =
    who === null
      ? erisText(lang, "ask.mine", { what, target })
      : erisText(lang, "ask.approval", { who, what, target });
  const plain = NO_UNDO.has(data.action) && approvalTier(data, title) < 3;
  return plain ? `${line} ${erisText(lang, "ask.noUndo")}` : line;
}
