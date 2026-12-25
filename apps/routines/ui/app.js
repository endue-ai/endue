// The Routines window (ADR 0500, ADR 0501): the routines with when each runs next or what starts
// it and what it reads, Run now, Pause or Resume and Remove; the calls they held for the person,
// which Eris asks about and the person answers her in words (ADR 0621), so they carry no buttons
// here; and the recent runs. All of it goes through the desk's desk.routines.* commands. It reads
// again after each act, and every few seconds while it shows, so a run that ends shows without a
// click. The words are messages/<language>.json, in the sentences of ./words.js.

import { showError } from "@endue-ai/ui";
import { label, momentText, readsText, whenText } from "./words.js";

/** How often the window reads the routines again while it shows. */
const EVERY_MS = 5_000;
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {string} [text]
 */
function el(doc, tag, attrs = {}, text) {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * An id for a routine of this name that no routine has. An id holds only a-z, 0-9 and dashes, so a
 * name in Korean leaves nothing of itself in it, and two such names would be one routine.
 * @param {string} name
 * @param {string[]} taken
 */
export function freeId(name, taken) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, 48)
      .replace(/-+$/, "") || "routine";
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

/**
 * A new routine from the form's fields.
 * @param {HTMLFormElement} form
 * @param {string} zone
 * @param {string[]} [taken] The ids the routines there are have.
 */
export function routineOf(form, zone, taken = []) {
  const data = new FormData(form);
  const text = (/** @type {string} */ name) => String(data.get(name) ?? "").trim();
  const list = (/** @type {string} */ name) =>
    text(name)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  const name = text("name");
  const when =
    text("kind") === "every"
      ? { every: Number(text("every")) }
      : { at: list("at"), ...(text("days") === "weekdays" ? { days: WEEKDAYS } : {}), zone };
  return {
    id: freeId(name, taken),
    name,
    when,
    line: text("line"),
    allow: list("allow"),
    output: text("output") || "notice",
    missed: data.get("missed") ? "once" : "skip",
    enabled: true,
  };
}

export const app = {
  /** @param {import("@endue-ai/app-sdk").AppContext} ctx */
  async mount(ctx) {
    const doc = document;
    const { commands, messages } = ctx;
    await messages.ready;
    const { t } = messages;
    const words = () => ({ t, language: messages.language() });
    const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
    const form = /** @type {HTMLFormElement} */ ($("edit"));
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    /** @type {any[]} */
    let routines = [];

    /** Whether the lists were ever read, and whether the panel says that they were not. */
    let read = false;
    let unread = false;
    /** What the lists show now, so a reading that changed nothing leaves the rows be. */
    let drawn = "";

    /** Say what failed, in the desk's language, with a way to do it again. */
    const failed = (/** @type {import("@endue-ai/ui").ErrorPanel} */ panel) =>
      showError($("error"), panel);
    /**
     * Run a desk command, then read everything again; whether the command went through.
     * @param {string} id @param {unknown} args @param {() => void} [retry]
     */
    const act = async (id, args, retry = () => void act(id, args)) => {
      let done = true;
      try {
        await commands.run(id, args);
        unread = false;
        showError($("error"), null);
      } catch (e) {
        done = false;
        unread = false;
        failed({ error: e, retry });
      }
      await refresh();
      return done;
    };

    const row = (/** @type {string} */ title, /** @type {string} */ desc) => {
      const li = el(doc, "li", { class: "desk-list-row" });
      const text = el(doc, "div", { class: "desk-list-text" });
      text.append(el(doc, "div", { class: "desk-list-title" }, title));
      text.append(el(doc, "div", { class: "desk-list-desc" }, desc));
      const meta = el(doc, "div", { class: "desk-list-meta" });
      li.append(text, meta);
      return { li, meta };
    };
    /** A button named by its word: run, stop, pause, resume or remove. */
    const button = (/** @type {string} */ name, /** @type {() => void} */ run, variant = "") => {
      const b = el(doc, "button", { type: "button", class: `desk-btn ${variant}`.trim() }, t(name));
      b.dataset.act = name;
      b.addEventListener("click", run);
      return b;
    };

    /** When it runs next, or why it does not. @param {any} listed */
    const next = ({ routine, nextAt, running, waiting }) => {
      if (!routine.enabled) return t("state.paused");
      if (running) return t("state.running");
      if (nextAt) return t("state.next", { at: momentText(nextAt, messages.language()) });
      return waiting ? t("state.waiting", { count: waiting }) : "";
    };

    /** The routines, each with its buttons. */
    const renderRoutines = () => {
      const rows = $("routine-rows");
      rows.replaceChildren();
      $("empty").hidden = routines.length > 0;
      for (const listed of routines) {
        const { routine, running, reads } = listed;
        const { id } = routine;
        const what = [whenText(routine.when, words()), readsText(reads, words()), next(listed)];
        const { li, meta } = row(routine.name, what.filter(Boolean).join(" · "));
        li.dataset.id = id;
        meta.append(
          running
            ? button("stop", () => act("desk.routines.stop", { id }))
            : button("run", () => act("desk.routines.run", { id })),
          button(
            routine.enabled ? "pause" : "resume",
            () => act("desk.routines.pause", { id, paused: routine.enabled }),
            "desk-btn-quiet",
          ),
          button("remove", () => act("desk.routines.remove", { id }), "desk-btn-quiet"),
        );
        rows.append(li);
      }
    };

    /** @type {[any, any] | undefined} */
    let shown;
    const render = () => {
      if (!shown) return;
      const now = JSON.stringify([messages.language(), shown]);
      if (now === drawn) return;
      drawn = now;
      const [listed, runs] = shown;
      // The rows are drawn anew: the button the person was on stays the one they are on.
      const on = /** @type {HTMLElement | null} */ (doc.activeElement);
      const at = [on?.closest("li")?.dataset.id, on?.dataset.act];
      routines = listed.routines;
      renderRoutines();
      if (at[0] && at[1]) focusOn(at[0], at[1]);
      const held = $("held-rows");
      held.replaceChildren();
      $("held").hidden = listed.held.length === 0;
      for (const call of listed.held) {
        const name = routines.find((l) => l.routine.id === call.routineId)?.routine.name;
        const { li, meta } = row(call.title, t("held.by", { name: name ?? call.routineId }));
        meta.append(el(doc, "span", { class: "desk-badge" }, t("held.answer")));
        held.append(li);
      }
      const ran = $("run-rows");
      ran.replaceChildren();
      for (const run of runs.runs) {
        const title = t("ran", { name: run.name, state: t(`ran.${run.state}`) });
        const at = momentText(run.startedAt, messages.language());
        ran.append(row(title, run.answer ?? at).li);
      }
    };

    /** Put the focus on a routine's button, or on its first when that one is gone. */
    const focusOn = (/** @type {string} */ id, /** @type {string} */ name) => {
      const li = [...$("routine-rows").children].find(
        (row) => /** @type {HTMLElement} */ (row).dataset.id === id,
      );
      const to = li?.querySelector(`[data-act="${name}"]`) ?? li?.querySelector("button");
      /** @type {HTMLElement | null | undefined} */ (to)?.focus();
    };

    /** Read both lists again; `asked` when the person pressed the button that does. */
    const refresh = async (asked = false) => {
      try {
        shown = await Promise.all([
          commands.run("desk.routines.list"),
          commands.run("desk.routines.runs", { limit: 20 }),
        ]);
        render();
        read = true;
        if (unread) showError($("error"), null);
        unread = false;
      } catch (e) {
        // Said once, not anew every few seconds while it lasts.
        const retry = () => void refresh(true);
        if (!unread || asked) failed({ title: t("failed.read"), error: e, retry });
        unread = true;
      }
      // What was read stays under the failure; two headings over nothing do not.
      for (const id of ["routines", "runs"]) $(id).hidden = !read;
    };

    /** Only the fields of the start that is chosen are asked for, and checked. */
    const kinds = () => {
      const every = new FormData(form).get("kind") === "every";
      /** @type {HTMLInputElement} */ for (const [
        name,
        off,
      ] of /** @type {[string, boolean][]} */ ([
        ["at", every],
        ["days", every],
        ["every", !every],
      ]))
        form.elements.namedItem(name).disabled = off;
    };
    form.addEventListener("change", kinds);
    $("new").addEventListener("click", () => {
      if (form.hidden) form.reset();
      kinds();
      form.hidden = false;
      /** @type {HTMLInputElement} */ (form.elements.namedItem("name")).focus();
    });
    $("cancel").addEventListener("click", () => {
      form.hidden = true;
    });
    /** Add what the form says. A refused routine keeps its form, so nothing typed is lost. */
    let adding = false;
    const add = async () => {
      if (adding) return;
      adding = true;
      const taken = routines.map((l) => l.routine.id);
      const routine = routineOf(form, zone, taken);
      if (await act("desk.routines.add", { routine }, () => void add())) form.hidden = true;
      adding = false;
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void add();
    });

    label(doc, words());
    messages.onChange(() => {
      label(doc, words());
      render();
    });
    await refresh();
    // The page lives as long as its window, so the timer needs no cleanup.
    setInterval(() => {
      if (doc.visibilityState !== "hidden") void refresh();
    }, EVERY_MS);
  },
};
