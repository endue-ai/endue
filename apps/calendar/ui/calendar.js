// The calendar app without its DOM: it keeps each open iCalendar file's document and model,
// draws the view in the person's mode and week, answers the person's commands, and joins the parts
// that do the rest: files.js (the desk's file requests), editing.js (the editor), agent.js (commands
// for agents), remind.js (reminders) and layer.js (the system calendar's events, read-only). It talks
// only to ctx and a view, so the SDK's test host runs it with a recording view.
import { createAgentCommands } from "./agent.js";
import { emptyDocument } from "./calendar/edit.js";
import { localeWeekStart, MODES, span, step } from "./calendar/layout.js";
import { buildModel, byStart, occurrences } from "./calendar/model.js";
import { askDay } from "./date.js";
import { createEditing } from "./editing.js";
import { createFiles, nameOf } from "./files.js";
import { heading } from "./format.js";
import { createFree } from "./free.js";
import { parse } from "./ical/component.js";
import { DAY } from "./ical/values.js";
import { displayZone } from "./ical/zones.js";
import { createLayer } from "./layer.js";
import { createReminders } from "./remind.js";
import { createTicker } from "./ticker.js";
import { Failure, failure } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./calendar/model.js").Model} Model
 * @typedef {import("./calendar/model.js").Occurrence} Occurrence
 * @typedef {import("./calendar/edit.js").Scope} Scope
 * @typedef {import("./calendar/write.js").EventFields} EventFields
 * @typedef {import("./calendar/layout.js").Mode} Mode
 * @typedef {import("./ical/component.js").Document} Document
 * @typedef {import("./layer.js").LayerOccurrence} LayerOccurrence
 * @typedef {import("./layer.js").Source} Source
 * @typedef {{ day?: number, minute?: number, allDay?: boolean, fields?: Partial<EventFields> }} At
 *
 * @typedef {object} Cal an open calendar file
 * @property {string} buffer
 * @property {string} path
 * @property {string} name
 * @property {string} text the file as last read or saved
 * @property {Document} doc
 * @property {Model} model
 * @property {boolean} modified
 * @property {boolean} reported whether the desk heard about the unsaved changes
 * @property {boolean} readOnly the file holds text but no VCALENDAR: saving would lose it
 * @property {string} [watchId]
 *
 * @typedef {object} CalendarState what the view draws
 * @property {{ name: string, path: string, modified: boolean, readOnly: boolean, problems: string[] } | null} calendar
 * @property {Mode} mode
 * @property {number} anchor @property {number} today @property {number} weekStart
 * @property {{ from: number, to: number }} span @property {string} title
 * @property {Array<Occurrence | LayerOccurrence>} occurrences the file's and the layer's
 * @property {Source[]} [layer] the system calendar's calendars, hidden or shown
 * @property {number} now the wall time now
 * @property {number} dayStart the hour the week and day views open at
 * @property {import("./free.js").FreeState} [free] times an appointment is looked for in
 * @property {{ id: string, since: number }} [made] the event that just came in at the chosen one
 * @property {{ key: number, hour: number }} [reveal] the hour the days open at for those
 * @property {string} locale
 *
 * @typedef {object} EditorState what the editor shows
 * @property {"new" | "edit"} kind @property {EventFields} fields
 * @property {boolean} recurring @property {string} zone the display zone
 *
 * @typedef {string | import("@endue-ai/ui").ErrorPanel} Said
 * @typedef {object} View
 * @property {(state: CalendarState) => void} render
 * @property {(state: EditorState | null) => void} editor
 * @property {(said: Said, act?: { label: string, run(): void }) => void} status
 * @property {() => void} focus
 * @property {import("./shown.js").Where} [where] where events lie on screen (ADR 0760)
 *
 * @typedef {object} Options
 * @property {() => number} [now]
 * @property {() => string} [uid]
 * @property {string} [locale]
 * @property {(run: () => void, ms: number) => unknown} [setTimer]
 * @property {(timer: unknown) => void} [clearTimer]
 */

export const DEFAULT_FILE = "~/Calendar/calendar.ics";
const WEEKDAY_NAMES = "sunday monday tuesday wednesday thursday friday saturday".split(" ");

/** A random UUID; crypto.randomUUID needs a secure context, so there is a fallback. */
const randomId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "state" | "data" | "surface" | "messages">} ctx
 * @param {View} view
 * @param {Options} [options]
 */
export function createCalendar(ctx, view, options = {}) {
  const { bridge, commands } = ctx;
  const { t } = ctx.messages;
  const now = options.now ?? (() => Date.now());
  const uid = options.uid ?? (() => `${randomId()}@endue.ai`);
  const locale = () => options.locale ?? ctx.messages.language();
  /** @type {Record<string, unknown>} */
  let settings = {};
  const setting = (/** @type {string} */ key, /** @type {unknown} */ fallback) =>
    settings[`endue.calendar.${key}`] ?? fallback;

  let display = displayZone(undefined);
  /** The first day of the week the setting names, or the language's own. */
  let weekSetting = "locale";
  const firstDay = () => {
    const named = WEEKDAY_NAMES.indexOf(weekSetting);
    return named >= 0 ? named : localeWeekStart(locale());
  };
  let weekStart = firstDay();
  const saved = /** @type {{ mode?: Mode, anchor?: number, hidden?: unknown }} */ (ctx.state.get());
  /** @type {Mode} */
  let mode = saved?.mode && MODES.includes(saved.mode) ? saved.mode : "month";
  const todayOf = () => Math.floor((now() + display.offset(now())) / DAY);
  let anchor = saved?.anchor ?? todayOf();

  /** @type {Map<string, Cal>} */
  const calendars = new Map();
  /** @type {string | null} */
  let shown = null;
  let said = /** @type {Said} */ ("");
  /** @type {At | undefined} where New event asked for one while no file was open */
  let composing;

  /** @type {View["status"]} */
  const say = (text, act) => {
    if (text === said && !act) return;
    said = text;
    view.status(text, act);
  };
  const failed = (/** @type {unknown} */ error) => say(failure(t, error));
  const current = () => (shown === null ? undefined : calendars.get(shown));
  const keep = (/** @type {object} */ part) =>
    ctx.state.set({ .../** @type {object} */ (ctx.state.get() ?? {}), ...part });
  const remember = () => keep({ mode, anchor });
  const layer = createLayer(ctx, {
    changed: () => render(),
    remember: (hidden) => keep({ hidden }),
    hidden: saved?.hidden,
  });

  const free = createFree({ now, display: () => display, changed: () => render() });

  /** The occurrences a view of a calendar covers. */
  const visible = (/** @type {Cal} */ cal) => {
    const range = span(mode, anchor, weekStart);
    return occurrences(cal.model, display.toUtc(range.from * DAY), display.toUtc(range.to * DAY));
  };

  const render = () => {
    const cal = current();
    const range = span(mode, anchor, weekStart);
    const at = now();
    const all = [...(cal ? visible(cal) : []), ...layer.occurrences(range, display)];
    view.render({
      calendar: cal
        ? {
            name: cal.model.name,
            path: cal.path,
            modified: cal.modified,
            readOnly: cal.readOnly,
            problems: cal.model.problems,
          }
        : null,
      mode,
      anchor,
      today: todayOf(),
      weekStart,
      span: range,
      title: heading(locale(), mode, range, anchor),
      occurrences: all.sort(byStart),
      layer: layer.sources(),
      now: at + display.offset(at),
      dayStart: Number(setting("day-start", 8)),
      locale: locale(),
      ...free.over(all),
    });
  };
  const ticker = createTicker({ now, render, mode: () => mode, today: todayOf, ...options });

  /** Read a file into a calendar; an empty file is a new, empty calendar. */
  const load = (/** @type {Cal} */ cal, /** @type {string} */ text) => {
    const doc = text.trim() === "" ? emptyDocument() : parse(text);
    cal.text = text;
    cal.doc = doc;
    cal.readOnly = doc.calendars.length === 0;
    cal.model = buildModel(doc, display, nameOf(cal.path).replace(/\.[^.]+$/, ""));
    reminders.changed();
  };

  const writable = (/** @type {Cal} */ cal) => {
    if (cal.readOnly)
      throw new Failure(
        "readOnlyFile",
        { name: cal.name },
        `${cal.name} is not an iCalendar file; it opens read-only.`,
      );
    return cal;
  };

  /** Answer a request or command; a failure is said on the status line and ends it. */
  const answer = (/** @type {string} */ name, /** @type {(args: unknown) => unknown} */ handler) =>
    commands.on(name, async (args) => {
      try {
        const result = await handler(args);
        if (name.startsWith("desk.")) say("");
        return result;
      } catch (error) {
        failed(error);
        throw error;
      }
    });

  const files = createFiles(ctx, {
    calendars,
    shown: () => shown,
    show: (buffer) => {
      shown = buffer;
      render();
      ticker.show(buffer !== null);
      if (buffer !== null) view.focus();
      reminders.changed();
      const at = buffer === null ? undefined : composing;
      composing = undefined;
      if (at) safely(() => editing.compose(at));
    },
    render,
    load,
    writable,
    closed: (buffer) => {
      editing.closed(buffer);
      reminders.changed();
    },
    answer,
    t,
  });

  /** Put a changed document in place: the calendar is unsaved until the desk saves it. */
  const change = (
    /** @type {Cal} */ cal,
    /** @type {Document} */ doc,
    /** @type {string} */ message,
    /** @type {{ label: string, run(): void } | undefined} */ act = undefined,
  ) => {
    cal.doc = doc;
    cal.model = buildModel(doc, display, cal.model.name);
    cal.modified = true;
    files.report(cal);
    reminders.changed();
    if (cal.buffer === shown) render();
    say(message, act);
  };

  const editing = createEditing({
    calendars,
    current,
    visible,
    writable,
    change,
    say,
    show: (state) => view.editor(state),
    display: () => display,
    now,
    uid,
    today: todayOf,
    defaultDay: () => (mode === "month" || mode === "agenda" ? anchor : todayOf()),
    reveal: (day) => {
      anchor = day;
      remember();
    },
    setting,
    t,
  });

  // Moving around.
  const go = (/** @type {number} */ day) => {
    anchor = day;
    remember();
    render();
  };
  const show = (/** @type {Mode} */ next) => {
    mode = next;
    remember();
    render();
  };

  /**
   * Open the calendar file the settings name. When there is none and no file is open, show the
   * system calendar's layer if it has events; else (or to `make` one) make an empty file.
   */
  const openDefault = async (make = false) =>
    files.open(String(setting("file", DEFAULT_FILE)), async () => {
      await layer.ready();
      if (make || current() || !layer.sources().length) return false;
      ctx.surface.show();
      ticker.show(true);
      view.focus();
      return true;
    });

  /** Go to the day the person names, asking through the palette when no date is given. */
  const askDate = async (/** @type {unknown} */ given) => {
    const day = await askDay(ctx, given, todayOf(), t);
    if (day !== undefined) go(day);
    return null;
  };

  /** A new event; with no file open (the layer on screen) the settings' file opens first. */
  const compose = (/** @type {At} */ at = {}) => {
    if (current() || !layer.sources().length) return editing.compose(at);
    composing = at;
    return openDefault(true).catch((error) => {
      composing = undefined;
      throw error;
    });
  };

  /** Run an action from the view; a failure is said on the status line. */
  const safely = (/** @type {() => unknown} */ action) => {
    try {
      action();
    } catch (error) {
      failed(error);
    }
  };

  const reminders = createReminders(ctx, {
    calendars: () => [...calendars.values()].map((c) => c.model),
    now,
    locale,
    t,
    enabled: () => setting("reminders", true) !== false,
    ...(options.setTimer ? { setTimer: options.setTimer } : {}),
    ...(options.clearTimer ? { clearTimer: options.clearTimer } : {}),
  });

  // The person's commands (contributes.commands).
  answer("endue.calendar.open", () => openDefault());
  answer("endue.calendar.today", () => go(todayOf()));
  answer("endue.calendar.next", () => go(step(mode, anchor, 1)));
  answer("endue.calendar.previous", () => go(step(mode, anchor, -1)));
  for (const each of MODES) answer(`endue.calendar.${each}`, () => show(each));
  answer("endue.calendar.goto", (args) =>
    askDate(/** @type {{ date?: unknown } | undefined} */ (args)?.date),
  );
  answer("endue.calendar.layer", (args) => layer.command(args));
  answer("endue.calendar.free", (args) => free.command(args));

  createAgentCommands(ctx, {
    where: (kind, ids) => view.where?.(kind, ids),
    calendars: () => [...calendars.values()],
    shown: current,
    display: () => display,
    now,
    uid,
    layer,
    screen: () => ({ mode, anchor, weekStart, event: editing.selected() }),
    navigate: (view, day) => {
      if (view) mode = view;
      go(day ?? anchor);
      ctx.surface.show();
    },
    compose,
    readDefault: async () => {
      const path = String(setting("file", DEFAULT_FILE));
      const text = await files.find(path);
      if (text === undefined) return undefined;
      const cal = /** @type {Cal} */ ({ buffer: "", path, name: nameOf(path), modified: false });
      load(cal, text);
      return cal;
    },
    openDefault: () => openDefault(true),
    change,
    writable,
    save: files.save,
  });

  /** Settings from init.yaml; the view draws once with defaults and again when they arrive. */
  const configure = (/** @type {Record<string, unknown>} */ values) => {
    settings = values;
    display = displayZone(String(setting("time-zone", "")) || undefined);
    weekSetting = String(setting("week-start", "locale"));
    weekStart = firstDay();
    const preferred = /** @type {Mode} */ (setting("view", "month"));
    if (!saved?.mode && MODES.includes(preferred)) mode = preferred;
    if (saved?.anchor === undefined) anchor = todayOf();
    for (const cal of calendars.values()) cal.model = buildModel(cal.doc, display, cal.model.name);
    render();
  };
  ctx.messages.onChange(() => {
    weekStart = firstDay();
    render();
  });
  render();
  bridge.call("init.get", {}).then(
    (init) => configure(/** @type {Record<string, unknown>} */ (init.settings ?? {})),
    () => {},
  );

  return {
    /** For the view: move, switch views, open the editor, save or delete, close it, hide a layer. */
    previous: () => go(step(mode, anchor, -1)),
    next: () => go(step(mode, anchor, 1)),
    today: () => go(todayOf()),
    show: (/** @type {Mode} */ next) => show(next),
    goto: (/** @type {number} */ day) => go(day),
    ask: () => {
      askDate(undefined).catch(failed);
    },
    compose: (/** @type {At} */ at) => safely(() => compose(at)?.catch(failed)),
    /** Open an event in the editor; the layer's are read-only and say so. */
    edit: (/** @type {string} */ id) =>
      safely(() => {
        const why = layer.readOnly(id, display);
        return why ? say(t("layer.readOnly", why)) : editing.edit(id);
      }),
    layer: (/** @type {string} */ key) => safely(() => layer.toggle(key)),
    /** For the ways in (connect.js): the settings' file, made when there is none; the layer read anew. */
    open: () => safely(() => openDefault(true).catch(failed)),
    reread: () => layer.again(),
    save: (/** @type {EventFields} */ fields, /** @type {Scope} */ scope) =>
      safely(() => editing.save(fields, scope)),
    remove: (/** @type {Scope} */ scope) => safely(() => editing.remove(scope)),
    close: () => editing.close(),
    weekStart: () => weekStart,
    /** Stop the timers. */
    dispose: () => {
      ticker.dispose();
      reminders.dispose();
    },
  };
}
