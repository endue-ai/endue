/**
 * Where a sentence said on the talk line goes: to the desk's stop or resume when it says "stop
 * everything" or "resume" (halt-intent.ts), to her undo, redo or what she did when it asks for one
 * (undo-intent.ts), to clearing her teaching marks on "표시 지워", or "지워" while some stay
 * (eris/marks.ts, ADR 0787), to answering in text only or aloud again on "글로만 답해" or "말로 답해"
 * (eris/answers.ts, ADR 0788), to what she can do here when it asks only that (eris/abilities.ts), to her walk
 * through the permissions on "Eris 설정" (eris/setup-walk.ts), to the work list when it asks for her
 * workers, to a pack
 * when it asks to set a service up (pack.ts),
 * to desk.propose when it asks Eris to make something
 * (talk.ts), to the design system studio's Describe when it asks to change the desk's design system,
 * to the theme studio's Describe when it asks to change the desk's look (eris/look.ts), or to Eris's
 * conversation. `/make` always goes to desk.propose. A sentence both could take ("make it
 * feel like warm paper", "make a board that looks calm") is a look, unless it names something
 * desk.propose makes (a view or one of its kinds of layout, a profile, shortcuts) and not the theme.
 */
import { ABILITIES, abilitiesIntent } from "../eris/abilities";
import { ANSWER_TEXT, ANSWER_VOICE, answersIntent } from "../eris/answers";
import { haltIntent, RESUME_ALL, STOP_ALL } from "../eris/halt-intent";
import { wantsHelpers } from "../eris/helper-intent";
import { isDesignRequest, isLookRequest } from "../eris/look";
import { UNMARK, unmarkIntent } from "../eris/marks";
import { SETUP, setupIntent } from "../eris/setup-walk";
import { HER_ACTS, REDO_HERS, UNDO_HERS, undoIntent } from "../eris/undo-intent";
import { serviceOf } from "./pack";
import { proposalOf } from "./talk";

export type Route =
  | { to: "propose"; args: NonNullable<ReturnType<typeof proposalOf>> }
  | { to: "pack"; service: string }
  | { to: "look" }
  | { to: "design" }
  | { to: "helpers" }
  | { to: "abilities" }
  | { to: "setup" }
  | { to: "stop-all" }
  | { to: "resume-all" }
  | { to: "undo" }
  | { to: "redo" }
  | { to: "acts" }
  | { to: "unmark" }
  | { to: "answer-text" }
  | { to: "answer-voice" }
  | { to: "talk" };

/** The desk command a route runs at once, with or without a brain. */
export const GESTURES: Partial<Record<Route["to"], string>> = {
  helpers: "desk.eris.helpers",
  "stop-all": STOP_ALL,
  "resume-all": RESUME_ALL,
  undo: UNDO_HERS,
  redo: REDO_HERS,
  acts: HER_ACTS,
  unmark: UNMARK,
  "answer-text": ANSWER_TEXT,
  "answer-voice": ANSWER_VOICE,
  abilities: ABILITIES,
  setup: SETUP,
};

const SLASH = /^\s*\/make\b/i;
const THEME = /\bthemes?\b|테마/i;
const MADE =
  /\b(views?|dashboards?|boards?|lists?|tables?|agendas?|kanban|charts?|graphs?|timelines?|calendars?|documents?|chats?|profiles?|shortcuts?)\b/i;

/**
 * The route for `text`; `proposing` says whether desk.propose is there to take it, `marked` whether
 * her teaching marks stay on the screen.
 */
export function routeOf(text: string, proposing = true, marked = false): Route {
  // "전부 멈춰", "stop everything": the desk stops it all, brain or not (JV-10).
  const halt = haltIntent(text);
  if (halt) return { to: halt === STOP_ALL ? "stop-all" : "resume-all" };
  // "되돌려", "다시 해", "방금 뭐 했어?": her last request, brain or not (JV-19).
  const undo = undoIntent(text);
  if (undo) return { to: undo === UNDO_HERS ? "undo" : undo === REDO_HERS ? "redo" : "acts" };
  // "표시 지워", or "지워" while her marks stay: they go, brain or not (ADR 0787).
  if (unmarkIntent(text, marked)) return { to: "unmark" };
  // "글로만 답해", "말로 답해": how she answers, brain or not (ADR 0788).
  const answers = answersIntent(text);
  if (answers) return { to: answers === ANSWER_TEXT ? "answer-text" : "answer-voice" };
  // "뭐 할 수 있어?": what works on this computer and what a permission would add (#1317).
  if (abilitiesIntent(text)) return { to: "abilities" };
  // "Eris 설정": a walk through the permissions that are off (#1347).
  if (setupIntent(text)) return { to: "setup" };
  if (wantsHelpers(text)) return { to: "helpers" };
  // Building an app needs a worker. The generic "make" shortcut would propose a view.
  if (
    /^\s*(?:build|make|create)\s+(?:me\s+)?(?:an?\s+)?(?:new\s+)?(?:app|application)\b/i.test(text)
  )
    return { to: "talk" };
  // "Set up GitHub", "깃허브 연결해줘": a pack for the service (ADR 0108).
  const service = proposing ? serviceOf(text) : null;
  if (service) return { to: "pack", service };
  const args = proposing ? proposalOf(text) : null;
  if (args && SLASH.test(text)) return { to: "propose", args };
  // "디자인 시스템을 각지게 바꿔줘": the components, not the theme's values (ADR 0090).
  if (isDesignRequest(text)) return { to: "design" };
  if (isLookRequest(text) && !(args && MADE.test(text) && !THEME.test(text))) return { to: "look" };
  return args ? { to: "propose", args } : { to: "talk" };
}
