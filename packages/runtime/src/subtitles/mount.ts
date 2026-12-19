/**
 * Live subtitles on the desk (ADR 0832): `desk.eris.subtitles` turns them on for the call or video
 * the desk hears (the meeting on screen, else the app in front) and off again, after one ask the
 * first time (`desk.eris.subtitles.allowed`, macOS asks its own too); `desk.eris.subtitles.stop`
 * ends them, and so does closing her HUD. While they run her answers are aloud only into
 * headphones. At the end the transcript makes her summary card, she asks whether the to-dos go to
 * Reminders, and it is forgotten, unless the person keeps the words (`desk.eris.subtitles.keep`):
 * then the last `KEPT_MOST` sessions stay in the desk's storage on this Mac.
 */
import { type BridgeClient, LANGUAGES, type Language, type MessageParams } from "@endue-ai/bridge";
import { ERIS_ADDRESS, ERIS_ANSWERS } from "../core/defaults";
import { CARD } from "../eris-card/commands";
import { inText } from "../eris/answers";
import { asksFor } from "../eris/asks";
import { hudFor } from "../eris/hud-mount";
import { saveTodos } from "../promise/todo";
import { createAsker } from "../propose/asker";
import type { ShellCtx } from "../shell/context";
import { languageName, type SubtitlesCopy, subtitlesText } from "./copy";
import { quietAnswers } from "./rule";
import { type Ended, type Refusal, Session } from "./session";
import { ALLOWED, FROM, fromOf, KEEP, MINE } from "./settings";
import {
  LEAST_LINES,
  SUMMARY_TOOL,
  type Summary,
  summaryOf,
  summaryPrompt,
  todoAsk,
} from "./summary";

export const SUBTITLES = "desk.eris.subtitles";
export const SUBTITLES_STOP = "desk.eris.subtitles.stop";
/** The kept transcripts, in the desk's storage on this Mac. */
export const KEPT_KEY = "eris-subtitles";
export const KEPT_MOST = 20;
/** How long her summary card stays, in seconds (its longest). */
const CARD_SECONDS = 300;
const CARD_TEXT = 2000;

/** What Eris reads of the toggle as one of her tools. */
const TOOL = {
  description:
    "Turn live subtitles on or off for the call or video on the person's screen (ADR 0832): its words show under its window in the desk's language, for the person only, and at the end a summary card follows. The first time the person is asked. from: the language the others speak, when the person says it.",
  args: {
    type: "object",
    properties: { from: { type: "string", enum: [...LANGUAGES] } },
    additionalProperties: false,
  },
};

const KEYWORDS = [
  "subtitles",
  "captions",
  "translate call",
  "자막",
  "통화 자막",
  "번역 자막",
  "字幕",
  "翻訳",
  "sous-titres",
  "untertitel",
];

type Ctx = Pick<
  ShellCtx,
  "store" | "runtime" | "bridge" | "attention" | "eris" | "ticker" | "wall"
>;

const LINES: Record<Refusal, SubtitlesCopy> = {
  none: "none",
  unsupported: "unsupported",
  unheard: "unheard",
  refused: "refused",
  failed: "failed",
};

/** The person's names, for a question asked to them: their own, and how Eris addresses them. */
async function namesOf(ctx: Ctx): Promise<string[]> {
  const info = await ctx.bridge.user?.info().catch(() => undefined);
  const address = ctx.runtime.settings.get<unknown>(ERIS_ADDRESS);
  const full = info?.name?.trim() ?? "";
  const names = [full, full.split(/\s+/u)[0] ?? "", typeof address === "string" ? address : ""];
  return [...new Set(names.map((n) => n.trim()).filter((n) => n.length > 1))];
}

/** Her summary card (Markdown): the summary, then the decisions and the to-dos as lists. */
function cardOf(summary: Summary, title: string, t: (key: SubtitlesCopy) => string) {
  const list = (key: SubtitlesCopy, items: readonly string[]) =>
    items.length ? `\n\n**${t(key)}**\n${items.map((i) => `- ${i}`).join("\n")}` : "";
  const text = `${summary.summary}${list("decisions", summary.decisions)}${list("todos", summary.todos)}`;
  return { title: title.slice(0, 80), text: text.slice(0, CARD_TEXT), seconds: CARD_SECONDS };
}

export function mountSubtitles(ctx: Ctx, core: BridgeClient): () => void {
  const settings = ctx.runtime.settings;
  const commands = ctx.runtime.commands;
  const lang = (): Language => ctx.store.get().lang;
  const t = (key: SubtitlesCopy, params?: MessageParams) => subtitlesText(lang(), key, params);
  const say = (line: string) => ctx.eris.say(line);
  const asker = createAsker(core);
  let session: Session | undefined;
  let quiet: (() => void) | undefined;
  let mounted = true;

  const keep = async (end: Ended) => {
    const kept = (await ctx.bridge.storage.get<unknown[]>(KEPT_KEY).catch(() => undefined)) ?? [];
    const one = { at: new Date(ctx.wall()).toISOString(), app: end.app, lines: end.lines };
    const all = [...(Array.isArray(kept) ? kept : []), one].slice(-KEPT_MOST);
    await ctx.bridge.storage.set(KEPT_KEY, all).catch(() => {});
  };

  const finish = async (end: Ended) => {
    session = undefined;
    quiet?.();
    quiet = undefined;
    if (!mounted) return;
    say(t("off"));
    if (settings.get<unknown>(KEEP) === true && end.lines.length > 0) await keep(end);
    if (end.lines.length < LEAST_LINES) return;
    const prompt = summaryPrompt(end.lines, lang());
    const answer = await asker.ask({ prompt: () => prompt, tool: SUMMARY_TOOL }).catch(() => null);
    const summary = summaryOf(answer?.value);
    if (!summary || !mounted) return;
    const title = end.app ? t("summaryOf", { app: end.app }) : t("summary");
    await Promise.resolve(commands?.run(CARD, cardOf(summary, title, t))).catch(() => {});
    say(t("ready"));
    if (summary.todos.length === 0 || !commands) return;
    const line = t("todoAsk", { count: summary.todos.length });
    const save = async (todos: readonly string[]) => {
      const saved = await saveTodos({ core, commands, lang }, todos);
      say(t(saved ? "saved" : "notSaved"));
      return saved;
    };
    asksFor(ctx.store).add(todoAsk(`subtitles-${ctx.wall()}`, line, summary.todos, save));
  };

  const begin = async () => {
    if (session) return;
    const names = await namesOf(ctx);
    const from = () => fromOf(settings.get<unknown>(FROM));
    const next = new Session({
      core,
      ...(ctx.attention ? { room: ctx.attention } : {}),
      lang,
      from,
      mine: () => settings.get<unknown>(MINE) === true,
      names: () => names,
      ask: (request) => asker.ask(request),
      show: (view) => hudFor(ctx.store)?.subtitles(view),
      silent: (app) => say(t("silent", { app: app || "?" })),
      ended: (end) => void finish(end),
      clock: ctx.ticker,
    });
    session = next;
    const refused = await next.start();
    if (refused) {
      session = undefined;
      say(t(LINES[refused], { lang: languageName(lang(), from()) }));
      return;
    }
    if (ctx.attention) {
      const chosen = () => inText(settings.get<unknown>(ERIS_ANSWERS));
      quiet = quietAnswers(ctx.store, ctx.attention, chosen);
    }
    say(next.app() ? t("on", { app: next.app() }) : t("onAny"));
  };

  /** Turn them on: at once after the person's yes, else her question first. */
  const start = () => {
    if (session) return;
    if (settings.get<unknown>(ALLOWED) === true) {
      void begin();
      return;
    }
    asksFor(ctx.store).add({
      id: "held:subtitles-allow",
      kind: "held",
      line: t("ask"),
      tier: 2,
      urgent: true,
      yes: () => {
        settings.set(ALLOWED, true);
        void begin();
      },
      no: () => undefined,
    });
  };

  const offs = [
    commands?.define(SUBTITLES, {
      title: () => t("title"),
      owner: "desk",
      keywords: KEYWORDS,
      agent: TOOL,
      argsSchema: TOOL.args,
      run: (args) => {
        const from = (args as { from?: unknown } | undefined)?.from;
        if (LANGUAGES.includes(from as Language)) settings.set(FROM, from);
        if (session) void session.stop();
        else start();
      },
    }),
    commands?.define(SUBTITLES_STOP, {
      title: () => t("stopTitle"),
      owner: "desk",
      keywords: KEYWORDS,
      run: () => void session?.stop(),
    }),
    // Closing her HUD while they show ends them.
    ctx.bridge.hud?.acts((act) => {
      if (act.act === "close") void session?.stop();
    }),
  ];
  return () => {
    mounted = false;
    for (const off of offs) off?.();
    void session?.stop();
  };
}
