/**
 * "Undo that", "redo" and "what did you just do?" said or typed to her (JV-19, ADR 0655): desk
 * actions, with or without a brain, in the desk's six languages. desk-spoken's grammar hears the
 * hands-free "되돌려"; the core hands it to her when her act was the last.
 */
export const UNDO_HERS = "desk.eris.undo";
export const REDO_HERS = "desk.eris.redo";
export const HER_ACTS = "desk.eris.acts";

const UNDO = [
  "되돌려",
  "되돌려줘",
  "되돌리기",
  "방금 거 되돌려",
  "방금 거 되돌려줘",
  "방금 한 거 되돌려",
  "방금 한 거 되돌려줘",
  "방금 한 거 취소해",
  "실행 취소",
  "undo",
  "undo that",
  "undo it",
  "take that back",
  "revert that",
  "undo what you just did",
  "取り消して",
  "今のを取り消して",
  "元に戻して",
  "さっきのを元に戻して",
  "撤回",
  "撤回刚才的操作",
  "撤销",
  "撤销刚才的操作",
  "annule ça",
  "défais ça",
  "annule ce que tu viens de faire",
  "nimm das zurück",
  "mach das rückgängig",
  "rückgängig",
];
const REDO = [
  "다시 해",
  "다시 해줘",
  "다시 실행해",
  "되돌린 거 다시 해",
  "redo",
  "redo that",
  "do it again",
  "やり直して",
  "もう一度やって",
  "重做",
  "再做一次",
  "refais",
  "refais ça",
  "rétablis",
  "wiederhole das",
  "stell das wieder her",
  "mach das nochmal",
];
const ACTS = [
  "방금 뭐 했어",
  "뭐 했어",
  "방금 뭐 한 거야",
  "방금 한 일 알려줘",
  "뭐 했는지 알려줘",
  "what did you just do",
  "what did you do",
  "what have you done",
  "今何したの",
  "何をしたの",
  "さっき何した",
  "你刚才做了什么",
  "刚才做了什么",
  "你做了什么",
  "qu'est-ce que tu viens de faire",
  "qu'as-tu fait",
  "was hast du gerade gemacht",
  "was hast du getan",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，「」"“”‘’«»]/g, " ")
    .replace(/\s+/g, "")
    .trim();
const UNDOS = new Set(UNDO.map(plain));
const REDOS = new Set(REDO.map(plain));
const ACTSES = new Set(ACTS.map(plain));

export type UndoIntent = typeof UNDO_HERS | typeof REDO_HERS | typeof HER_ACTS;

/** The command a line is when it asks her to undo, redo or say what she did; else null. */
export function undoIntent(text: string): UndoIntent | null {
  const line = plain(text);
  if (UNDOS.has(line)) return UNDO_HERS;
  if (REDOS.has(line)) return REDO_HERS;
  if (ACTSES.has(line)) return HER_ACTS;
  return null;
}
