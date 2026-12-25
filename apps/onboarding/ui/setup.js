// "Start as suggested" (ADR 0809): after the microphone question, a card of its own shows what this
// computer has (the agent programs and model servers that can take work) and what Eris would switch
// on (her name wakes her, the desk opens with the computer, the morning briefing, a walk through the
// system's permissions once the first run ends, ADR 0813, and the developer tools this desk lacks,
// whose review Settings › Market opens after the first run, #1845), each as the card suggests unless
// the person turns it. One press keeps the card; the other keeps every switch off (ADR 0997). The
// desk keeps either (`desk.setup.apply`) and turns Listening on at the first run's end
// (`desk.setup.finish`). A desk that serves no survey (a browser, an older desk) has no card.
import { t } from "./words.js";

export const SURVEY = "desk.setup.survey";
export const APPLY = "desk.setup.apply";
export const FINISH = "desk.setup.finish";

const AGENT_NAMES = { codex: "Codex", claude: "Claude Code" };

/** Tries before a desk counts as serving no survey: its commands may come a moment after the app. */
const TRIES = 3;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What the desk found here, or null where it serves no survey.
 * @param {Pick<import("@endue-ai/app-sdk").AppContext["commands"], "run">} commands
 * @param {(ms: number) => Promise<unknown>} [wait]
 */
export async function survey(commands, wait = pause) {
  for (let tried = 1; tried <= TRIES; tried++) {
    try {
      const found = await commands.run(SURVEY);
      return found && typeof found === "object" && Array.isArray(found.agents) ? found : null;
    } catch {
      if (tried < TRIES) await wait(1000);
    }
  }
  return null;
}

/**
 * The card's rows from a survey: what was found (an agent program or a model server, each named)
 * and the switches the desk can turn, in the order the card shows them. Her name is offered only
 * where she may listen (`hey`: the microphone was allowed). No DOM, so vitest can test it.
 * @param {object} found
 * @param {{ hey?: boolean }} [may]
 */
export function rowsOf(found, { hey = true } = {}) {
  const agents = found.agents
    .filter((id) => id in AGENT_NAMES)
    .map((id) => ({ name: AGENT_NAMES[id], what: "agent" }));
  const servers = (found.servers ?? []).map((name) => ({ name, what: "server" }));
  const switches = [];
  if (hey && found.hey?.can) switches.push({ id: "hey", on: true });
  if (found.login?.can) switches.push({ id: "login", on: true });
  switches.push({ id: "briefing", on: true, at: found.briefing?.at ?? "07:00" });
  // The system's permissions she would walk through once the first run ends (ADR 0813).
  if (found.walk?.length) switches.push({ id: "walk", on: true, n: found.walk.length });
  // The developer tools this desk lacks (an older desk names none): on where something takes work.
  const names = Array.isArray(found.devtools) ? found.devtools : [];
  const here = agents.length + servers.length > 0;
  if (names.length) switches.push({ id: "devtools", on: here, names });
  return { found: [...agents, ...servers], agents: agents.length, switches };
}

/** The choice a card's switches make: each one on or off. */
export function choiceOf(switches) {
  return Object.fromEntries(switches.map((s) => [s.id, s.on]));
}

/**
 * What the person let her see, as the desk is told it (ADR 0998): the calendar and the mail, each
 * chosen or left out. Their answer here is their answer to the desk: it reads what was chosen
 * without asking again, and does not ask for what was left out. The folder and the files found
 * are the first run's own.
 * @param {readonly string[]} connections the sources chosen
 */
export function sourcesOf(connections) {
  return { calendar: connections.includes("calendar"), mail: connections.includes("mail") };
}

/** The same switches, every one off: "Switch nothing on". Her name is off also where no row offered it. */
export function noneOf(choice) {
  return { hey: false, ...Object.fromEntries(Object.keys(choice).map((id) => [id, false])) };
}

/**
 * Its own small maker, so the rows above load without a page (director.js reads the window).
 * @param {string} tag
 * @param {string} className
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const header = (text) => element("h2", "desk-list-header", text);

/** A switch's words: the developer tools name the first two apps and count the rest. */
function wordsOf(s) {
  if (s.names) {
    const [first, second] = s.names;
    const n = s.names.length - 2;
    return t(`setup.devtools.${n > 0 ? "more" : second ? "two" : "one"}`, { first, second, n });
  }
  return t(`setup.${s.id}`, s.at ? { time: s.at } : s.n ? { n: s.n } : undefined);
}

/**
 * The card for `found`: returns its element, the choice as it stands, and a hook for the label the
 * start button should carry (every switch as the card first showed it: "Start as suggested"; any
 * turned: "Start with these"). What was found is a hairline list; what she would switch on is a row
 * a setting, each with the design system's switch (docs/design/forms.md).
 * @param {object} found
 * @param {{ hey?: boolean }} [may]
 * @param {(asSuggested: boolean) => void} [onChange]
 */
export function setupCard(found, may = {}, onChange = () => {}) {
  const rows = rowsOf(found, may);
  const card = element("section", "setup-card");
  card.setAttribute("aria-label", t("setup.label"));

  const here = element("div", "desk-list setup-col");
  here.append(header(t("setup.found")));
  for (const item of rows.found) {
    const row = element("div", "desk-list-row");
    row.append(
      element("span", "desk-list-title", item.name),
      element("span", "desk-list-meta", t(`setup.found.${item.what}`)),
    );
    here.append(row);
  }
  // Nothing here takes work yet: what would.
  if (rows.agents === 0) here.append(element("p", "desk-hint setup-none", t("setup.found.none")));

  const on = element("div", "setup-col");
  on.setAttribute("role", "group");
  const title = header(t("setup.on"));
  title.id = "setup-on";
  on.setAttribute("aria-labelledby", title.id);
  on.append(title);
  const switches = rows.switches.map((s) => ({ ...s }));
  const began = switches.map((s) => s.on);
  for (const s of switches) {
    const row = element("label", "desk-setting");
    const box = element("input", "desk-check");
    box.type = "checkbox";
    box.setAttribute("role", "switch");
    box.checked = s.on;
    box.dataset.setup = s.id;
    box.addEventListener("change", () => {
      s.on = box.checked;
      onChange(switches.every((x, i) => x.on === began[i]));
    });
    row.append(element("span", "desk-setting-text", wordsOf(s)), box);
    on.append(row);
  }

  card.append(here, on);
  return { element: card, choice: () => choiceOf(switches) };
}
