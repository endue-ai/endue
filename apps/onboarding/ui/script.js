// What Eris says in the first run, and when. Every word comes from the catalogs in the desk's
// language (words.js); this file holds the ids and the times. Scene 2 is three lines now, spread over
// the recordings' own slots (scripts/eris-voice/record.mjs fits each clip into its line); the full
// arrival (scene 1) pushes them back by TIMES.arrival.

import { language, t } from "./words.js";

/** Scene 2: the greeting's lines, their start and when they scatter (ms, before the arrival shift). */
export const GREETING = [
  // The caption spells E. R. I. S.; her voice says her name only (`plain`).
  { index: 0, id: "greeting.hello", plain: "greeting.hello.plain", at: 3000, out: 6200 },
  { index: 1, id: "greeting.name", at: 6600, out: 10000 },
  { index: 2, id: "greeting.desk", at: 10400, out: 13600 },
];

/** Scene 1's count: each number condenses and scatters like soul text. */
export const COUNT = [
  { t: "3", at: 2000, out: 2350 },
  { t: "2", at: 2500, out: 2850 },
  { t: "1", at: 3000, out: 3350 },
];

/** Scene times (ms on the first-run timeline, before the arrival shift). */
export const TIMES = {
  skipVisible: 1000,
  arrival: 5000,
  greeting: 3000,
  /** One line asks for the microphone: she would rather talk than type. */
  microphone: 14000,
  /** The answers to the microphone question come; she goes on when the person gives one. */
  askMic: 15400,
  formDelay: 800,
  silence: 8000,
};

/**
 * One word of soul text: when it is said, and whether it is gold, shows its capital first (`cap`) or
 * is the person's own (`user`).
 * @typedef {{ t: string, at: number, gold?: boolean, cap?: number, user?: boolean }} Word
 */

/** A word is a whole letter of her name ("E.") when it is one capital and a full stop. */
const LETTER = /^[ERIS]\.,?$/;

/**
 * Words with start times, spread over `duration` by character position (as soul text does without
 * voice timestamps). Her name's letters are gold, and a line whose first four words begin with
 * E, R, I and S shows those capitals first, at the line's start.
 * @param {string} text
 * @param {number} at
 * @param {number} duration
 * @returns {Word[]}
 */
export function spread(text, at, duration) {
  /** @type {Word[]} */
  const words = [];
  const pattern = /\S+/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    /** @type {Word} */
    const word = { t: match[0], at: at + Math.round((duration * match.index) / text.length) };
    if (LETTER.test(word.t)) word.gold = true;
    words.push(word);
  }
  const initials = words
    .slice(0, 4)
    .map((word) => word.t[0])
    .join("");
  if (initials === "ERIS") {
    for (const word of words.slice(0, 4)) {
      word.cap = at;
      word.at += 250;
    }
  }
  return words;
}

/** A greeting line as soul text: its words, spread over all but the hold before it scatters. */
export function greetingWords(line) {
  return spread(t(line.id), line.at, Math.max(400, line.out - line.at - 1400));
}

/**
 * The words of a line that holds a name the person gave, the name's words marked as theirs. The name
 * is only in the caption: the recording says the line without it.
 * @param {string} text
 * @param {string} name
 * @param {number} at
 */
export function personal(text, name, at) {
  const words = spread(text, at, Math.max(400, text.length * 55));
  for (const word of words) {
    if (word.t.includes(name)) word.user = true;
  }
  return words;
}

/** Her lines. Each reads in the desk's language when it is said. */
export const SAY = {
  get microphone() {
    return t("say.microphone");
  },
  get listening() {
    return t("say.listening");
  },
  get typing() {
    return t("say.typing");
  },
  get ask() {
    return t("say.ask");
  },
  get again() {
    return t("say.again");
  },
  nice: (name) => t("say.nice", { name }),
  yours: (name) => (name ? t("say.yours", { name }) : t("say.yours.plain")),
  get signIn() {
    return t("say.signIn");
  },
  get patient() {
    return t("say.patient");
  },
  get success() {
    return t("say.success");
  },
  get fresh() {
    return t("say.fresh");
  },
  get failure() {
    return t("say.failure");
  },
  get region() {
    return t("say.region");
  },
  get local() {
    return t("say.local");
  },
  get desk() {
    return t("say.desk");
  },
  get world() {
    return t("say.world");
  },
  get chosen() {
    return t("say.chosen");
  },
  get team() {
    return t("say.team");
  },
  get waiting() {
    return t("say.waiting");
  },
  get edge() {
    return t("say.edge");
  },
  get work() {
    return t("say.work");
  },
  get built() {
    return t("say.built");
  },
  discord: (first, second) => t("say.discord", { first, second }),
  get keep() {
    return t("say.keep");
  },
  saved: (name) => t("say.saved", { name }),
  get tour() {
    return t("say.tour");
  },
  get hey() {
    return t("say.hey");
  },
  get still() {
    return t("say.still");
  },
  get offline() {
    return t("say.offline");
  },
  get offlineTask() {
    return t("say.offlineTask");
  },
  get brief() {
    return t("say.brief");
  },
  get resume() {
    return t("say.resume");
  },
  /** A finished first run's greeting, by the hour of the day (0-23) on this computer. */
  welcome: (hour, name) => {
    const part =
      hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening";
    return name ? t(`say.welcome.${part}`, { name }) : t(`say.welcome.${part}.plain`);
  },
};

/** The lines with a name or a time in them, as they are recorded: without either. */
export const PLAIN = {
  get nice() {
    return t("say.nice.plain");
  },
  get yours() {
    return t("say.yours.plain");
  },
  get discord() {
    return t("say.discord.plain");
  },
  get saved() {
    return t("say.saved.plain");
  },
};

/** Scene 3's answers along the edge, and what shows while the desk asks the person in turn. */
export const MIC = {
  get allow() {
    return t("mic.allow");
  },
  get notNow() {
    return t("mic.notNow");
  },
  get waiting() {
    return t("mic.waiting");
  },
  get reason() {
    return t("mic.reason");
  },
};

/** A category colour of the theme, as a CSS value. */
const chart = (n) => `var(--desk-chart-${n})`;

/**
 * endue's agents on a new desk (endue.ai): Tin, the everyday companion, is the one set up first; Seed
 * does research and Muse writes. Two say one line each; the rest wait as dim circles. Each wears a
 * category colour of the theme (teal, green, rose; chart-1 and chart-3 are the brand's and Eris's)
 * until the design system has persona tokens for them. Their names are names, in every language.
 */
export const AGENTS = [
  { id: "tin", name: "Tin", color: chart(2), speaks: true },
  { id: "seed", name: "Seed", color: chart(6), speaks: true },
  { id: "muse", name: "Muse", color: chart(5), speaks: false },
];

/** What an agent does, in the desk's language. */
export const role = (agent) => t(`agent.${agent.id}.role`);

export const AGENT_SAY = {
  tin: (calendar, overlap) =>
    t(!calendar ? "agent.tin.noCalendar" : overlap ? "agent.tin.overlap" : "agent.tin.clear"),
  seed: () => t("agent.seed.hello"),
};

/** Scene 6's cards: what Eris may look at. Folder opens a folder picker, the others a connector. */
export const SOURCES = ["folder", "calendar", "mail"].map((id) => ({
  id,
  get label() {
    return t(`source.${id}`);
  },
}));

/** Scene 8's examples and what each needs connected; with nothing connected only the last is left. */
export const EXAMPLES = [
  { kind: "tomorrow", needs: "calendar" },
  { kind: "folder", needs: "folder" },
  { kind: "week", needs: null },
].map((example) => ({
  ...example,
  get text() {
    return t(`example.${example.kind}`);
  },
}));

/** The language the lines are in now. */
export { language };
