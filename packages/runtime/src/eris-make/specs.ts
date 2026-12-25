/**
 * What Eris's app and sketch tools say they do and take (ADR 0807), as the brain reads them; read
 * and edit change part of one she made, in versions (#1935); the tools that open her page say what
 * its check answers (#1937); make and edit say what an app may reach and how its page reaches it
 * (#2016, ADR 0949), and how it shows what a friend changed (ADR 0964).
 */
import type { AgentSpec } from "../commands";
import { ORDER } from "../policies/app-order";
import { EDITS_MOST } from "./edit";
import { COMMANDS } from "./made-commands";
import { HOSTS_MOST, MARKS } from "./made-permissions";
import { LIMITS, SIZE } from "./model";
import { TEMPLATES } from "./templates";

export const MAKE = "desk.eris.app.make";
export const REMOVE = "desk.eris.app.remove";
export const SKETCH = "desk.eris.sketch";
export const KEEP = "desk.eris.sketch.keep";
export const READ = "desk.eris.app.read";
export const EDIT = "desk.eris.app.edit";

/** What a tool that opens her page answers about it (#1937). */
const CHECKED = `Once its window opens, check in the result says what went wrong in the page: fix that with ${EDIT}, at most twice, then tell the person plainly what does not work.`;

const text = (most: number, description: string) => ({
  type: "string",
  maxLength: most,
  description,
});

/**
 * What a page may use, said once for both tools, with the page itself (`html`). The classes are
 * selectors and the functions an import, so `specs.test.ts` holds both to the kit.
 */
export const PAGE = `The page is HTML, CSS and JavaScript, as free as a web page: SVG, canvas, animation, forms. It has the desk's design tokens (var(--desk-text), var(--desk-text-muted), var(--desk-card), var(--desk-border), var(--desk-primary), var(--desk-chart-1) to -10, var(--desk-space-1) to -8, var(--desk-radius-md)); the kit's classes: .desk-btn (.desk-btn-primary on the one main button), .desk-icon-btn with an aria-label around <desk-icon name="close">, .desk-field, .desk-check (with role="switch" a switch), .desk-tabs of .desk-tab, .desk-card, .desk-table, .desk-badge, pre.desk-code for code or a command, ol.desk-timeline of li.desk-timeline-row (span.desk-timeline-mark, div.desk-timeline-text, time.desk-timeline-time) for what happened when, and ol.desk-stages of li.desk-stage (its number in span.desk-stage-mark) for how far a thing is; two of its functions: import { toast, confirmDialog } from "/_desk/ui.js" for toast("Saved") and await confirmDialog({ title, action, danger: true }); and a desk object: await desk.load(key, fallback) and desk.save(key, value) keep its data on this computer, and desk.on(name, async (args) => result) answers a command the app declares. The person may use the app together with a friend: keep each list as one array of objects saved whole under one key, and draw what the friend changed with desk.watch(key, (value, { by, touched }) => …), which gives the new value, the friend's name and the places that changed, and desk.light(element, by, isNew) on each of their rows; do not redraw a field the person is typing in. It has no network of its own: put the data in the page, or declare what it reaches in permissions, and its page uses that through desk: await desk.fetch(url, {method, headers, body}) reaches a host it names ({status, ok, headers, text, json()}); await desk.events({from, to}) reads calendar events (ISO times); await desk.saveEvent({do: "add" or "update" or "delete", id, title, start, end, allDay, location}) changes one; await desk.pick() or desk.pick({save: true}) asks the person for a file and answers its path, or null; await desk.read(path) and desk.write(path, text) use a picked one. The person reviews what it reaches before its first use; what they refuse throws an Error whose message the page shows as it is.`;

/**
 * The parts for what a page says at a glance (docs/design/answers.md), as selectors, so what goes in
 * what is short to say; `specs.test.ts` holds each name to the kit's sheets.
 */
export const ANSWER = `Numbers, options, charts and what the person sets take the desk's answer parts, one under another in main.desk-answer: p.desk-lead (the answer in one sentence); div.desk-numbers of div.desk-number.desk-well (span.desk-number-label, span.desk-number-value with a span.desk-unit in it); dl.desk-facts of div.desk-fact (dt, dd); div.desk-options of section.desk-option.desk-well, the best one with data-best (h3.desk-option-title, ul.desk-option-points); div.desk-answer-table around a table, its number cells with data-number; div.desk-control (div.desk-control-head with span.desk-control-label and output.desk-control-value, then input.desk-range type=range); ul.desk-points; and <desk-universal-view type="chart" unit="mm" highlight="2"> for a chart, whose js sets view = {type: "chart", options: {chart: "bar" or "line"}} and data = {entries: [{title, value}]}. Put no card around them, light one thing, and change the numbers while a control moves.`;

const page = {
  html: text(
    LIMITS.html,
    `The page: the inside of <body>, or a whole HTML document. ${PAGE} ${ANSWER}`,
  ),
  css: text(LIMITS.css, "CSS for the page."),
  js: text(
    LIMITS.js,
    "JavaScript run as a module after the page is parsed; top-level await works.",
  ),
  width: { type: "integer", minimum: SIZE.least, maximum: SIZE.most },
  height: { type: "integer", minimum: SIZE.least, maximum: SIZE.most },
};

const COMMAND_ITEM = {
  type: "object",
  properties: {
    name: text(
      COMMANDS.name,
      "Lowercase English words joined by hyphens, such as add-task: the command is <app id>.<name>.",
    ),
    title: text(COMMANDS.title, "What the palette shows, in the person's language."),
    description: text(COMMANDS.description, "What it does and what it answers, for agents."),
    args: {
      type: "object",
      description: 'Its args as a JSON Schema object: { type: "object", properties }.',
    },
    readOnly: {
      type: "boolean",
      description:
        "It only reads. Give this or irreversible when the app has permissions to reach hosts or change something; leave both out otherwise.",
    },
    irreversible: {
      type: "boolean",
      description:
        "It sends or changes what cannot be taken back, so it waits for the person when an agent runs it.",
    },
  },
  required: ["name", "title"],
  additionalProperties: false,
};

/** The commands an app declares (#1999), and what giving them does to an app made before. */
const commands = (change: string) => ({
  type: "array",
  items: COMMAND_ITEM,
  maxItems: COMMANDS.most,
  description: `Commands the app answers, in the palette and as tools for agents. The page answers each with desk.on(name, async (args) => result), called at the top of its script before any await, so a command that opens the app finds its handler; what the handler throws is the failure. They run in the app's page with its rights alone. ${change}`,
});

/** What an app may reach (#2016): the person reviews all of it before its first use. */
const permissions = (change: string) => ({
  type: "object",
  properties: {
    calendar: {
      type: "string",
      enum: ["read", "change"],
      description: "The person's calendar: read its events, or change them too.",
    },
    files: {
      type: "string",
      enum: ["read", "change"],
      description: "Files the person picks with desk.pick: read them, or change them too.",
    },
    hosts: {
      type: "array",
      items: { type: "string", maxLength: 260 },
      maxItems: HOSTS_MOST,
      description:
        "Hosts its page fetches from, by name, such as api.open-meteo.com; :port only when it is not the usual one.",
    },
  },
  additionalProperties: false,
  description: `What the app reaches beyond its own data, only what it needs. The person reviews it all before its first use, and again after a change. ${MARKS} ${change}`,
});

const template = {
  type: "string",
  enum: [...TEMPLATES],
  description:
    "A ready app that needs no code: checklist (data.items: first items, data.hint: what its field to add says), notes (data.text), counter (data.counters: names), timer (data.minutes), table (data.columns, data.rows), chart (data.kind bar or line, data.entries: [{label, value}], data.unit, data.source, data.highlight: the label it is about).",
};

export const MAKE_TOOL: AgentSpec = {
  description: `Create a persistent local app, tool or tracker. It opens in a window, appears in the launcher and survives restarts as local.<id>. Supply a template with data or write html, css and js (html says what a page may use). Extra html follows the template. To update, set app to its id and supply the full new page; to change part of it, use ${READ} and ${EDIT}. Undo removes a new app or restores the previous version. What it reaches (permissions) the person reviews before its first use. ${CHECKED} ${ORDER}`,
  args: {
    type: "object",
    properties: {
      name: text(
        LIMITS.name,
        "The app's name, as the launcher shows it, in the person's language.",
      ),
      id: text(60, "A few English words for its id, such as todo-list."),
      description: text(LIMITS.description, "One sentence on what it does."),
      app: text(128, "The id of an app made before, to change it."),
      template,
      data: { type: "object", description: "What the template starts with." },
      icon: text(
        32,
        "An icon of the desk's set: tasks, note, clock, table, bars, calendar, star, book.",
      ),
      ...page,
      commands: commands(
        "To change an app, leave them out to keep its commands, or give the whole list; [] takes them away.",
      ),
      permissions: permissions("To change an app, leave it out to keep what it reaches."),
    },
    required: ["name"],
    additionalProperties: false,
  },
};

export const REMOVE_TOOL: AgentSpec = {
  description:
    "Remove an app Eris made (desk.eris.app.make), or one of her sketches, with its folder and data, when the person asks to delete it.",
  args: {
    type: "object",
    properties: { app: text(128, "The app's id, local.<…>.") },
    required: ["app"],
    additionalProperties: false,
  },
};

export const READ_TOOL: AgentSpec = {
  description: `Read the files of an app or sketch Eris made (local.<id>), to change part of it with ${EDIT}: its current version, or an earlier one the desk keeps (versions lists them, newest first). It answers the version, the versions and each file's path and text.`,
  args: {
    type: "object",
    properties: {
      app: text(128, "The app's id, local.<…>."),
      version: text(
        64,
        "An earlier version to read, from versions; the current one when left out.",
      ),
    },
    required: ["app"],
    additionalProperties: false,
  },
  readOnly: true,
};

const EDIT_ITEM = {
  type: "object",
  properties: {
    find: text(LIMITS.html, "The exact text to change, copied from the file: found exactly once."),
    replace: text(LIMITS.html, "The text to put there; empty takes it out."),
    path: text(200, "The file it is in; index.html when left out."),
  },
  required: ["find", "replace"],
  additionalProperties: false,
};

export const EDIT_TOOL: AgentSpec = {
  description: `Change part of an app or sketch Eris made: edits replace exact text in the version you read with ${READ}, in order, each found exactly once. Nothing is saved when a text is missing or found more than once, or when the app is at another version now: read it again. Each change is a new version, and the desk keeps the last ten. To go back when the person asks, give restore with an earlier version instead of edits or commands: it becomes the newest version. Undo brings the version before back. ${CHECKED}`,
  args: {
    type: "object",
    properties: {
      app: text(128, "The app's id, local.<…>."),
      version: text(64, "The version you read, which the edits change."),
      edits: { type: "array", items: EDIT_ITEM, minItems: 1, maxItems: EDITS_MOST },
      commands: commands(
        "The whole list it declares from now on, with edits or alone; [] takes them away.",
      ),
      permissions: permissions(
        "What it reaches from now on, with edits or alone; {} takes it all away.",
      ),
      restore: text(64, "An earlier version to bring back as the newest, from versions."),
    },
    required: ["app"],
    additionalProperties: false,
  },
};

export const SKETCH_TOOL: AgentSpec = {
  description: `Show a diagram, map, timeline, interactive chart, simulation or report in its own window. Use desk.eris.card for short answers. Supply a template with data or write html, css and js (html says what a page may use). A sketch stays out of the launcher and expires after a week. Call ${KEEP} if the person asks to keep it. To update, set sketch to its id and supply the full new page. ${CHECKED}`,
  args: {
    type: "object",
    properties: {
      title: text(LIMITS.name, "What the window says it shows, in the person's language."),
      id: text(60, "A few English words for its id."),
      sketch: text(128, "The id of a sketch shown before, to change it."),
      template,
      data: { type: "object", description: "What the template starts with." },
      ...page,
    },
    required: ["title"],
    additionalProperties: false,
  },
  readOnly: true,
};

export const KEEP_TOOL: AgentSpec = {
  description: `Keep one of Eris's sketches for good as an app the person can open from the launcher, when they ask to keep or save it: the last one shown, or the one sketch names. name renames it.`,
  args: {
    type: "object",
    properties: {
      sketch: text(128, "The sketch's id; the last one shown when left out."),
      name: text(LIMITS.name, "Its name in the launcher."),
    },
    additionalProperties: false,
  },
};

export const BUILD = "desk.eris.app.build";
export const BUILD_INSTALL = "desk.eris.app.build.install";
export const BUILD_AGAIN = "desk.eris.app.build.again";
export const BUILD_DISCARD = "desk.eris.app.build.discard";
/** The most of Eris's brief, so the whole prompt with the desk's part stays under 64 KiB. */
export const BUILD_PROMPT_MOST = 32_000;

export const BUILD_TOOL: AgentSpec = {
  description: `Hand a larger app to a coding agent on this computer, Codex or Claude Code, only when the person asks for an app larger than ${MAKE} makes well, or asks for Codex or Claude Code to build one. It builds the app in a folder of its own, kept to that folder, on the person's own usage of that program, and may take many minutes. The desk checks what it writes, hands the check's reasons back to it at most twice, and shows the person the result with Install: nothing installs without their press, and every call waits for their yes. Write prompt as a whole brief: what the app is for, its screens, its data and what it should reach. When no agent is ready, the answer says so: tell the person plainly and offer a smaller version made with ${MAKE}. Once it starts, tell the person which agent builds it and that it may take a while.`,
  args: {
    type: "object",
    properties: {
      name: text(
        LIMITS.name,
        "The app's name, as the launcher shows it, in the person's language.",
      ),
      summary: text(
        LIMITS.description,
        "What the app is, in one sentence of the person's language: the question to them shows it.",
      ),
      prompt: text(BUILD_PROMPT_MOST, "The whole brief for the agent."),
      agent: {
        type: "string",
        enum: ["codex", "claude"],
        description:
          "The agent to build with; the first one ready (Codex, then Claude Code) when left out.",
      },
      app: text(128, "The id of an app Eris made, to build a new version of it."),
    },
    required: ["name", "summary", "prompt"],
    additionalProperties: false,
  },
  irreversible: true,
  risk: "runs",
};
