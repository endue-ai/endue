/**
 * The words of skills (ADR 0833): a step on the computer said in the person's language ("Press
 * “Export” in Numbers"), and the lines that start and end watching the person, in the desk's six
 * languages: "watch this" / "이거 봐" begins, "done" / "다 했어" ends with what was seen kept,
 * "never mind" / "그만 봐" ends with it dropped. A line is one of them only as a whole, with the
 * endings a request may have ("please"). Pure.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";
import { type ActStep, phraseKey } from "./protocols";

const WATCH = [
  "watch this",
  "watch me",
  "learn this",
  "이거 봐",
  "이거 봐 봐",
  "봐 봐",
  "잘 봐",
  "보고 배워",
  "これを見て",
  "見てて",
  "見てて覚えて",
  "看着",
  "看我做",
  "regarde",
  "regarde ça",
  "regarde-moi",
  "schau zu",
  "sieh zu",
  "pass auf",
];
const DONE = [
  "done",
  "i'm done",
  "that's it",
  "finished",
  "다 했어",
  "다했어",
  "끝",
  "끝났어",
  "완료",
  "できた",
  "終わり",
  "終わった",
  "完了",
  "好了",
  "完成",
  "做完了",
  "fini",
  "terminé",
  "c'est fait",
  "fertig",
  "erledigt",
];
const CANCEL = [
  "never mind",
  "cancel",
  "stop watching",
  "그만 봐",
  "보지 마",
  "취소",
  "見なくていい",
  "キャンセル",
  "算了",
  "取消",
  "laisse tomber",
  "annule",
  "vergiss es",
  "abbrechen",
];

const keys = (words: readonly string[]) => new Set(words.map(phraseKey));
const [watchKeys, doneKeys, cancelKeys] = [keys(WATCH), keys(DONE), keys(CANCEL)];

/** What a line says about watching: begin, done, never mind, or nothing. */
export type WatchWord = "watch" | "done" | "cancel";

export function watchWordOf(line: string): WatchWord | undefined {
  const key = phraseKey(line);
  if (!key) return undefined;
  if (watchKeys.has(key)) return "watch";
  if (doneKeys.has(key)) return "done";
  return cancelKeys.has(key) ? "cancel" : undefined;
}

/** How a step names its element: its title, else its role without AX. */
const elementOf = (step: ActStep) => step.title ?? step.role?.replace(/^AX/u, "") ?? "";

/** A step on the computer in words of `lang`; a blank's value is shown by the blank's name. */
export function actText(step: ActStep, lang: Language): string {
  const app = step.name;
  switch (step.act) {
    case "open":
      return erisText(lang, "skill.step.open", { app });
    case "press":
      return erisText(lang, "skill.step.press", { app, title: elementOf(step) });
    case "set": {
      const value = step.blank
        ? erisText(lang, "skill.step.blank", { name: step.blank })
        : (step.value ?? "");
      return erisText(lang, "skill.step.set", { app, title: elementOf(step), value });
    }
    case "keys":
      return erisText(lang, "skill.step.keys", { app, keys: (step.keys ?? []).join(", ") });
  }
}
