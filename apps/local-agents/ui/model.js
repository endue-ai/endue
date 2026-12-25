// What the views draw, made from the controller's state in one pass: the agents found, the chat's
// messages (an answer that is still streaming reads from its run), the comparison's columns, the
// board's columns and the activity. Plain data, so a recording view in tests holds it as it is.

import { sessionKey } from "@endue-ai/ui/elements";
import { COLUMNS } from "./board.js";
import { agentById } from "./catalog.js";
import { number, t } from "./say.js";

/**
 * @typedef {import("./agents.js").App} App
 * @typedef {import("./runs.js").Run} Run
 * @typedef {{ name: string, detail: string }} Tool
 * @typedef {{ id: string, role: "user" | "agent", text: string, status: string, error: string,
 *   fault?: import("./fault.js").Fault, tools: Tool[], meta: string, at: number, parts?: import("./parse.js").Reply["parts"] }} MessageModel
 * @typedef {{ agent: string, name: string, status: string, text: string, error: string,
 *   fault?: import("./fault.js").Fault, tools: Tool[], meta: string }} PaneModel
 * @typedef {{ id: string, title: string, prompt: string, agent: string, agentName: string,
 *   state: string, answer: string, error: string, fault?: import("./fault.js").Fault,
 *   meta: string }} CardModel
 * @typedef {{ id: string, agent: string, name: string, origin: string, prompt: string,
 *   status: string, answer: string, error: string, fault?: import("./fault.js").Fault,
 *   line: string, tools: Tool[], meta: string }} RunModel
 * @typedef {{
 *   view: import("./agents.js").ViewName, locked: import("./agents.js").ViewName[],
 *   access: "read-only" | "agent", folder: string, busy: number,
 *   agents: import("./detect.js").Status[], found: number,
 *   chat: { agent: string, name: string, ready: boolean, model: string, session: string,
 *     resumes: boolean, running: boolean, messages: MessageModel[] },
 *   conversations: ReturnType<typeof conversationRow>[], native: ReturnType<App["native"]["snapshot"]>,
 *   compare: { prompt: string, picked: string[], panes: PaneModel[], running: boolean },
 *   board: { columns: { id: string, title: string, cards: CardModel[] }[], selected: string,
 *     open: CardModel | undefined, parallel: number },
 *   activity: { runs: RunModel[], open: RunModel | undefined },
 * }} ViewModel
 */

/** Seconds, or minutes and seconds, from milliseconds, as the language writes them. */
export function duration(/** @type {number} */ ms) {
  if (!(ms > 0)) return "";
  const s = ms / 1000;
  if (s < 60) {
    const value = s < 10 ? Math.max(0.1, s) : Math.round(s);
    const digits = s < 10 ? 1 : 0;
    return t("meta.seconds", {
      value: number(value, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    });
  }
  return t("meta.minutes", { minutes: Math.floor(s / 60), seconds: Math.round(s % 60) });
}

/** What a run cost and took, in a few words: "3.2 s · 1,204 tokens · $0.012". */
export function metaOf(
  /** @type {number} */ ms,
  /** @type {import("./parse.js").Reply["usage"]} */ usage = {},
) {
  const tokens = (usage.input ?? 0) + (usage.output ?? 0);
  return [
    duration(ms),
    tokens > 0 ? t("meta.tokens", { count: tokens, value: number(tokens) }) : "",
    usage.cost !== undefined && usage.cost > 0 ? `$${usage.cost.toFixed(3)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A run's time so far, or its whole time once it ended. */
const elapsed = (/** @type {App} */ app, /** @type {Run} */ run) =>
  (run.ended || app.now()) - run.started;

/** @param {App} app @param {Run} run @returns {RunModel} */
export function runModel(app, run) {
  return {
    id: run.id,
    agent: run.agent,
    name: run.name,
    origin: run.origin,
    prompt: run.prompt,
    status: run.ending,
    answer: run.answer,
    error: run.error,
    ...(run.fault ? { fault: run.fault } : {}),
    line: run.line,
    tools: run.tools.slice(-10),
    meta: metaOf(elapsed(app, run), run.usage),
  };
}

/** @param {App} app @param {string} [id] @returns {ViewModel["chat"]} */
export function chatModel(app, id = app.ui.chatAgent) {
  const agent = agentById(id);
  const conversation = app.chats.peek(id);
  const messages = conversation.messages.map((m) => {
    const run = m.run ? app.runs.find(m.run) : undefined;
    const live = m.status === "running" && run;
    return {
      id: m.id,
      role: m.role,
      text: live ? run.answer : m.text,
      at: m.at,
      parts: live ? run.parts : m.parts,
      status: m.status ?? "done",
      error: m.error ?? "",
      ...(m.fault ? { fault: m.fault } : {}),
      tools: (live ? run.tools : (m.tools ?? [])).slice(-10),
      meta:
        m.role === "agent"
          ? live
            ? metaOf(elapsed(app, run), run.usage)
            : metaOf(m.ms ?? 0, m.usage)
          : "",
    };
  });
  return {
    agent: id,
    name: agent?.name ?? "",
    ready: app.status(id)?.state === "ready",
    model: conversation.model,
    session: conversation.session,
    resumes: agent?.resumes ?? false,
    running: messages.some((m) => m.status === "running"),
    messages,
  };
}

/** Session metadata comes from the bounded per-agent store value. Format only a selected or previewed conversation. */
function conversationRow(app, agent) {
  const chat = app.chats.peek(agent.id),
    last = chat.messages.at(-1);
  const first = chat.messages.find((m) => m.role === "user" && m.text.trim());
  const run = last?.run ? app.runs.find(last.run) : undefined;
  const date = last && new Date(last.at);
  return {
    key: sessionKey(agent.id, "app"),
    agent: agent.id,
    agentName: agent.name,
    title: first?.text.slice(0, 96) || agent.name,
    sources: ["app"],
    nativeId: (agent.resumes && chat.session) || undefined,
    model: chat.model,
    updatedAt: date && Number.isFinite(date.getTime()) ? date.toISOString() : undefined,
    status:
      run?.ending === "running"
        ? "working"
        : agent.state !== "ready"
          ? "missing"
          : last?.role === "agent" && ["done", "stopped", "failed"].includes(last.status)
            ? last.status
            : undefined,
  };
}

/** @param {App} app @returns {ViewModel["compare"]} */
function compareModel(app) {
  const panes = app.ui.compareRuns.flatMap((id) => {
    const run = app.runs.find(id);
    if (!run) return [];
    const { name, status, answer, error, fault, tools, meta, agent } = runModel(app, run);
    return [{ agent, name, status, text: answer, error, ...(fault ? { fault } : {}), tools, meta }];
  });
  return {
    prompt: app.ui.comparePrompt,
    picked: [...app.ui.compare],
    panes,
    running: panes.some((p) => p.status === "running"),
  };
}

/** @param {App} app @param {import("./board.js").Card} card @returns {CardModel} */
function cardModel(app, card) {
  const run = card.run ? app.runs.find(card.run) : undefined;
  const state = card.waiting ? "waiting" : run ? "running" : card.column;
  return {
    id: card.id,
    title: card.title,
    prompt: card.prompt,
    agent: card.agent,
    agentName: agentById(card.agent)?.name ?? card.agent,
    state,
    answer: run ? run.answer : (card.answer ?? ""),
    error: card.error ?? "",
    ...(card.fault ? { fault: card.fault } : {}),
    meta: run ? metaOf(elapsed(app, run), run.usage) : duration(card.ms ?? 0),
  };
}

/**
 * The views that cannot open now: every one but Agents once the search found no program installed,
 * Chat excepted while a saved conversation can still be read (or before the conversations are read).
 * @param {App} app
 * @param {import("./detect.js").Status[]} agents
 * @returns {import("./agents.js").ViewName[]}
 */
export function lockedViews(app, agents) {
  if (agents.length === 0 || agents.some((a) => a.state !== "missing")) return [];
  const saved = app.savedChat();
  return saved === false
    ? ["chat", "compare", "board", "activity"]
    : ["compare", "board", "activity"];
}

/**
 * @param {App} app
 * @returns {ViewModel}
 */
export function viewModel(app) {
  const settings = app.settings();
  const agents = app.statuses();
  const locked = lockedViews(app, agents);
  const cards = COLUMNS.map((id) => ({
    id,
    title: t(`column.${id}`),
    cards: app.board.column(id).map((card) => cardModel(app, card)),
  }));
  const selected = app.board.find(app.ui.card);
  const runs = app.runs.list().map((run) => runModel(app, run));
  return {
    // A locked view shows Agents, and opens again as it was once a program is installed.
    view: locked.includes(app.ui.view) ? "agents" : app.ui.view,
    locked,
    access: settings.access,
    folder: settings.folder,
    busy: app.runs.running().length,
    agents,
    found: agents.filter((a) => a.state === "ready").length,
    chat: chatModel(app),
    conversations: agents.map((a) => conversationRow(app, a)),
    native: app.native.snapshot(),
    compare: compareModel(app),
    board: {
      columns: cards,
      selected: selected?.id ?? "",
      open: selected ? cardModel(app, selected) : undefined,
      parallel: settings.parallel,
    },
    activity: { runs, open: runs.find((r) => r.id === app.ui.run) },
  };
}
