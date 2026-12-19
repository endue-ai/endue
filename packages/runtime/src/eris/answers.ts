/**
 * How Eris answers (ADR 0788): aloud and on the screen as her profile allows (`voice`), or on the
 * screen only (`text`), whatever the profile says: her line, her caption and the HUD, with no
 * voice and no ack, for a meeting, a library or a call. `desk.eris.answers` holds the person's
 * choice; the desk keeps it in the store (`answersInText`), where her manner reads it, so every line
 * she would say aloud stays text. Settings › Eris voice has the choice, Search Desk the two commands,
 * and "글로만 답해" or "말로 답해" switches it without a brain, typed or spoken.
 */
import type { Language } from "@endue-ai/bridge";
import { ERIS_ANSWERS as ANSWERS, type ANSWERS_CHOICES } from "../core/defaults";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { TalkDeps } from "./talk-types";

export const ANSWER_TEXT = "desk.eris.answer-text";
export const ANSWER_VOICE = "desk.eris.answer-voice";

type Ctx = Pick<ShellCtx, "store" | "eris" | "runtime">;

/** Lines that ask her to answer on the screen only, in the desk's six languages. */
const TEXT = [
  "글로만 답해",
  "글로만 답해줘",
  "글로 답해",
  "글로 답해줘",
  "글자로 답해",
  "글자로만 답해",
  "화면에 글로만 답해",
  "화면에 글로만 답해줘",
  "소리 내지 말고 답해",
  "소리 내지 말고 답해줘",
  "answer in text",
  "answer in text only",
  "reply in text",
  "text only",
  "text answers only",
  "文字で答えて",
  "テキストで答えて",
  "文字だけで答えて",
  "用文字回答",
  "只用文字回答",
  "只显示文字",
  "réponds par écrit",
  "réponds en texte",
  "texte seulement",
  "antworte schriftlich",
  "antworte nur mit text",
  "nur text",
];
/** Lines that ask her to answer aloud again. */
const VOICE = [
  "말로 답해",
  "말로 답해줘",
  "다시 말로 답해",
  "다시 말로 답해줘",
  "소리 내서 답해",
  "소리 내서 답해줘",
  "목소리로 답해",
  "목소리로 답해줘",
  "answer aloud",
  "answer out loud",
  "speak your answers",
  "reply aloud",
  "声で答えて",
  "声に出して答えて",
  "用语音回答",
  "说出来回答",
  "réponds à voix haute",
  "réponds de vive voix",
  "antworte laut",
  "antworte mit stimme",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，「」"“”‘’«»]/g, " ")
    .replace(/\s+/g, "")
    .trim();
const TEXTS = new Set(TEXT.map(plain));
const VOICES = new Set(VOICE.map(plain));

/** The command a line is when it asks her to answer in text only, or aloud again; else null. */
export function answersIntent(text: string): typeof ANSWER_TEXT | typeof ANSWER_VOICE | null {
  const line = plain(text);
  if (TEXTS.has(line)) return ANSWER_TEXT;
  if (VOICES.has(line)) return ANSWER_VOICE;
  return null;
}

/** Whether `value` of the setting means text only. */
export const inText = (value: unknown): boolean => value === "text";

/** Keep the person's choice in the store, and define the two commands that switch it. */
export function mountAnswers(ctx: Ctx): () => void {
  const { settings } = ctx.runtime;
  const lang = (): Language => ctx.store.get().lang;
  const sync = () => {
    const text = inText(settings.get<unknown>(ANSWERS));
    if ((ctx.store.get().answersInText === true) !== text) ctx.store.set({ answersInText: text });
  };
  sync();
  const off = settings.onChange((keys) => {
    if (keys.includes(ANSWERS)) sync();
  });
  const define = (id: string, to: (typeof ANSWERS_CHOICES)[number], keywords: string[]) =>
    ctx.runtime.commands?.define(id, {
      title: () => erisText(lang(), to === "text" ? "answers.textTitle" : "answers.voiceTitle"),
      owner: "desk",
      keywords,
      run: async (args?: unknown) => {
        settings.set(ANSWERS, to);
        sync();
        // Said after the switch: in text only it stays on the screen.
        const said = erisText(lang(), to === "text" ? "answers.text" : "answers.voice");
        if (!(args as { quiet?: boolean } | undefined)?.quiet) ctx.eris.say(said);
        return { said };
      },
    }) ?? (() => {});
  const offs = [
    define(ANSWER_TEXT, "text", ["text", "quiet", "silent", "eris", "글로", "글자", "조용히"]),
    define(ANSWER_VOICE, "voice", ["voice", "aloud", "speak", "eris", "말로", "소리", "목소리"]),
  ];
  return () => {
    off();
    for (const undefine of offs) undefine();
  };
}

/** Her spoken answer with "글로만 답해" and "말로 답해" answered first; any other line goes on. */
export function answersFirst(
  ctx: Pick<ShellCtx, "runtime">,
  answer: TalkDeps["answer"],
): TalkDeps["answer"] {
  return async (text, soFar, voice, ...clock) => {
    const to = answersIntent(text);
    const commands = ctx.runtime.commands;
    if (!to || !commands?.has(to)) return answer(text, soFar, voice, ...clock);
    const done = (await commands.run(to, { quiet: true })) as { said?: string } | undefined;
    return { text: done?.said ?? "" };
  };
}
