// "Start as suggested" (ADR 0809): while Eris asks for the microphone, a card under her question
// shows what this computer has (the agent programs and model servers that can take work) and what
// she would switch on (her name wakes her, the desk opens with the computer, the morning briefing,
// a walk through the system's permissions once the first run ends, ADR 0813),
// each on unless the person turns it off. One press says yes to the microphone and to the card; the
// desk keeps it (`desk.setup.apply`) and turns Listening on at the first run's end
// (`desk.setup.finish`). A desk that serves no survey (a browser, an older desk) keeps the plain
// microphone question.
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
 * and the switches the desk can turn, in the order the card shows them. No DOM, so vitest can test it.
 */
export function rowsOf(found) {
  const agents = found.agents
    .filter((id) => id in AGENT_NAMES)
    .map((id) => ({ name: AGENT_NAMES[id], what: "agent" }));
  const servers = (found.servers ?? []).map((name) => ({ name, what: "server" }));
  const switches = [];
  if (found.hey?.can) switches.push({ id: "hey", on: true });
  if (found.login?.can) switches.push({ id: "login", on: true });
  switches.push({ id: "briefing", on: true, at: found.briefing?.at ?? "07:00" });
  // The system's permissions she would walk through once the first run ends (ADR 0813).
  if (found.walk?.length) switches.push({ id: "walk", on: true, n: found.walk.length });
  return { found: [...agents, ...servers], agents: agents.length, switches };
}

/** The choice a card's switches make: each one on or off. */
export function choiceOf(switches) {
  return Object.fromEntries(switches.map((s) => [s.id, s.on]));
}

// Its own small maker, so the rows above load without a page (director.js reads the window).
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const header = (text) => element("h2", "desk-list-header", text);

/**
 * The card for `found`: returns its element, the choice as it stands, and a hook for the label the
 * start button should carry (all on: "Start as suggested"; any off: "Start with these").
 */
export function setupCard(found, onChange = () => {}) {
  const rows = rowsOf(found);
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
  if (rows.agents === 0) here.append(element("p", "setup-none", t("setup.found.none")));

  const on = element("div", "desk-list setup-col");
  on.append(header(t("setup.on")));
  const switches = rows.switches.map((s) => ({ ...s }));
  for (const s of switches) {
    const row = element("label", "desk-list-row");
    const box = element("input", "desk-check");
    box.type = "checkbox";
    box.checked = s.on;
    box.dataset.setup = s.id;
    box.addEventListener("change", () => {
      s.on = box.checked;
      onChange(switches.every((x) => x.on));
    });
    const params = s.at ? { time: s.at } : s.n ? { n: s.n } : undefined;
    const words = t(`setup.${s.id}`, params);
    row.append(box, element("span", "setup-switch", words));
    on.append(row);
  }

  card.append(here, on);
  return { element: card, choice: () => choiceOf(switches) };
}
