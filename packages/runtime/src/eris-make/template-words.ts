/**
 * The words of the app templates (ADR 0807), in each of the desk's languages: a template app speaks
 * the language the desk spoke when Eris made it. Pure.
 */
import type { Lang } from "../shell/copy";

export type TemplateWord =
  | "newItem"
  | "add"
  | "clearDone"
  | "left"
  | "notes"
  | "reset"
  | "start"
  | "pause"
  | "minutes"
  | "addRow"
  | "remove"
  | "total"
  | "less"
  | "more";

type Words = Record<TemplateWord, string>;

const en: Words = {
  newItem: "Something to do",
  add: "Add",
  clearDone: "Clear done",
  left: "{n} left",
  notes: "Write here…",
  reset: "Reset",
  start: "Start",
  pause: "Pause",
  minutes: "min",
  addRow: "Add row",
  remove: "Remove",
  total: "Total",
  less: "Less",
  more: "More",
};

const WORDS: Record<Lang, Words> = {
  en,
  ko: {
    newItem: "새 할 일",
    add: "추가",
    clearDone: "완료한 것 지우기",
    left: "남은 일 {n}개",
    notes: "여기에 적어 주세요…",
    reset: "초기화",
    start: "시작",
    pause: "멈춤",
    minutes: "분",
    addRow: "행 추가",
    remove: "지우기",
    total: "합계",
    less: "줄이기",
    more: "늘리기",
  },
  ja: {
    newItem: "やること",
    add: "追加",
    clearDone: "完了を消す",
    left: "残り {n} 件",
    notes: "ここに書く…",
    reset: "リセット",
    start: "開始",
    pause: "一時停止",
    minutes: "分",
    addRow: "行を追加",
    remove: "削除",
    total: "合計",
    less: "減らす",
    more: "増やす",
  },
  zh: {
    newItem: "待办事项",
    add: "添加",
    clearDone: "清除已完成",
    left: "剩余 {n} 项",
    notes: "在这里写…",
    reset: "重置",
    start: "开始",
    pause: "暂停",
    minutes: "分钟",
    addRow: "添加行",
    remove: "删除",
    total: "合计",
    less: "减少",
    more: "增加",
  },
  fr: {
    newItem: "À faire",
    add: "Ajouter",
    clearDone: "Effacer les tâches faites",
    left: "{n} restantes",
    notes: "Écrivez ici…",
    reset: "Réinitialiser",
    start: "Démarrer",
    pause: "Pause",
    minutes: "min",
    addRow: "Ajouter une ligne",
    remove: "Supprimer",
    total: "Total",
    less: "Moins",
    more: "Plus",
  },
  de: {
    newItem: "Zu erledigen",
    add: "Hinzufügen",
    clearDone: "Erledigte löschen",
    left: "{n} offen",
    notes: "Hier schreiben…",
    reset: "Zurücksetzen",
    start: "Start",
    pause: "Pause",
    minutes: "Min.",
    addRow: "Zeile hinzufügen",
    remove: "Entfernen",
    total: "Summe",
    less: "Weniger",
    more: "Mehr",
  },
};

/** The template words in `lang`, English for a language the desk does not speak. */
export function templateWords(lang: string): Words {
  return WORDS[lang as Lang] ?? en;
}
