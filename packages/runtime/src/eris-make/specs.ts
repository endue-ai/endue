/**
 * What Eris's app and sketch tools say they do and take (ADR 0807), as the brain reads them.
 */
import type { AgentSpec } from "../commands";
import { LIMITS, SIZE } from "./model";
import { TEMPLATES } from "./templates";

export const MAKE = "desk.eris.app.make";
export const REMOVE = "desk.eris.app.remove";
export const SKETCH = "desk.eris.sketch";
export const KEEP = "desk.eris.sketch.keep";

const text = (most: number, description: string) => ({
  type: "string",
  maxLength: most,
  description,
});

/** What a page may use, said once for both tools. */
const PAGE = `The page is HTML, CSS and JavaScript, as free as a web page: SVG, canvas, animation, forms. It has the desk's design tokens (var(--desk-text), var(--desk-text-muted), var(--desk-card), var(--desk-border), var(--desk-primary), var(--desk-chart-1) to -10, var(--desk-space-1) to -8, var(--desk-radius-md)) and kit classes (desk-btn, desk-btn-primary, desk-field, desk-check, desk-card, desk-table, desk-badge), and a desk object: await desk.load(key, fallback) and desk.save(key, value) keep its data on this computer. It has no network: put the data in the page.`;

const page = {
  html: text(LIMITS.html, "The page: the inside of <body>, or a whole HTML document."),
  css: text(LIMITS.css, "CSS for the page."),
  js: text(
    LIMITS.js,
    "JavaScript run as a module after the page is parsed; top-level await works.",
  ),
  width: { type: "integer", minimum: SIZE.least, maximum: SIZE.most },
  height: { type: "integer", minimum: SIZE.least, maximum: SIZE.most },
};

const template = {
  type: "string",
  enum: [...TEMPLATES],
  description:
    "A ready app that needs no code: checklist (data.items: first items), notes (data.text), counter (data.counters: names), timer (data.minutes), table (data.columns, data.rows), chart (data.kind bar or line, data.entries: [{label, value}], data.unit).",
};

export const MAKE_TOOL: AgentSpec = {
  description: `Make an app on this desk with the desk's own app maker, when the person asks for an app, a tool or a tracker to keep: it is saved in the local apps folder as local.<id>, appears in the launcher at once, opens in a window and stays after a restart. Pick a template and give its data (no code), or write the page yourself with html, css and js; a template with html added keeps the template and adds the html below it. ${PAGE} To change an app made before, give its id as app and the whole new page. Undo removes a new app, or brings the earlier version back.`,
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

export const SKETCH_TOOL: AgentSpec = {
  description: `Show a visual Eris makes on the spot in a window of its own, for what is easier seen than said and more than her card holds: a diagram, a map, a timeline, a chart to explore with sliders, a small simulation, a formatted report. ${PAGE} It is a temporary app for a week: the launcher does not list it, and it goes unless kept. When the person asks to keep it, call ${KEEP}. To change the sketch, give its id as sketch and the whole new page. For a short answer beside Eris, use desk.eris.card instead.`,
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
