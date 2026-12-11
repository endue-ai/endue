// The Routines window (ADR 0500, ADR 0501): the routines with when each runs next or what starts
// it and what it reads, Run now, Pause or Resume and Remove; the calls they held for the person,
// with Approve and Deny; and the recent runs. All of it goes through the desk's desk.routines.*
// commands. It reads again after each act, and every few seconds while it shows, so a run that
// ends shows without a click.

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

/** What starts a routine an event starts, in words (ADR 0501). @param {any} on */
function onText(on) {
  if (on.items) {
    const from = on.items.sources?.length ? ` from ${on.items.sources.join(", ")}` : "";
    return `When ${on.items.kinds.join(", ")} items${from} appear or change`;
  }
  if (on.calendar) return `${on.calendar.before} minutes before each calendar event`;
  if (on.path) return `When something changes in ${on.path.path}`;
  if (on.ended?.run) return `When a run named "${on.ended.run}" ends`;
  return `When the program ${on.ended?.command} ends`;
}

/** What a routine reads under its own grant, in words. @param {any[] | undefined} reads */
export function readsText(reads) {
  const parts = (reads ?? []).map((/** @type {any} */ read) =>
    read.permission === "fs:read"
      ? read.paths.join(", ")
      : `${(read.kinds ?? []).join(", ")} items${read.sources ? ` from ${read.sources.join(", ")}` : ""}`,
  );
  return parts.length ? `Reads ${parts.join("; ")}` : "";
}

/** When a routine runs, in words. @param {any} when */
export function whenText(when) {
  if (when.on) return onText(when.on);
  if (when.every) return `Every ${when.every} minutes`;
  const days = when.days ?? [];
  const on =
    days.length === 0 || days.length === 7
      ? "every day"
      : days.join(",") === WEEKDAYS.join(",")
        ? "on weekdays"
        : `on ${days.join(", ")}`;
  return `At ${(when.at ?? []).join(", ")} ${on} (${when.zone})`;
}

/** A routine from the form's fields. @param {HTMLFormElement} form @param {string} zone */
export function routineOf(form, zone) {
  const data = new FormData(form);
  const text = (/** @type {string} */ name) => String(data.get(name) ?? "").trim();
  const name = text("name");
  const id =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "routine";
  const when =
    text("kind") === "every"
      ? { every: Number(text("every")) }
      : {
          at: text("at")
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          ...(text("days") === "weekdays" ? { days: WEEKDAYS } : {}),
          zone,
        };
  return {
    id: form.dataset.id || id,
    name,
    when,
    line: text("line"),
    allow: text("allow")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean),
    output: text("output") || "notice",
    missed: data.get("missed") ? "once" : "skip",
    enabled: form.dataset.enabled !== "false",
  };
}

export const app = {
  /** @param {import("@endue-ai/app-sdk").AppContext} ctx */
  async mount(ctx) {
    const doc = document;
    const { commands } = ctx;
    const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
    const form = /** @type {HTMLFormElement} */ ($("edit"));
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    /** @type {any[]} */
    let routines = [];

    const failed = (/** @type {unknown} */ e) => {
      $("error").hidden = false;
      $("error").textContent = `${e instanceof Error ? e.message : String(e)}. Try again.`;
    };
    /** Run a desk command, then read everything again. @param {string} id @param {unknown} [args] */
    const act = async (id, args) => {
      try {
        await commands.run(id, args);
        $("error").hidden = true;
      } catch (e) {
        failed(e);
      }
      await refresh();
    };

    const row = (/** @type {string} */ title, /** @type {string} */ desc) => {
      const li = el(doc, "li", { class: "desk-list-row" });
      const text = el(doc, "div", { class: "desk-list-text" });
      text.append(el(doc, "span", { class: "desk-list-title" }, title));
      text.append(el(doc, "span", { class: "desk-list-desc" }, desc));
      const meta = el(doc, "div", { class: "desk-list-meta" });
      li.append(text, meta);
      return { li, meta };
    };
    const button = (/** @type {string} */ label, /** @type {() => void} */ run, variant = "") => {
      const b = el(doc, "button", { type: "button", class: `desk-btn ${variant}`.trim() }, label);
      b.addEventListener("click", run);
      return b;
    };

    const render = (/** @type {any} */ listed, /** @type {any} */ runs) => {
      routines = listed.routines;
      const rows = $("routine-rows");
      rows.replaceChildren();
      $("empty").hidden = routines.length > 0;
      for (const { routine, nextAt, running, reads, waiting } of routines) {
        const next = !routine.enabled
          ? "Paused"
          : running
            ? "Running now"
            : nextAt
              ? `Next ${new Date(nextAt).toLocaleString()}`
              : waiting
                ? `${waiting} waiting for the next run`
                : "";
        const what = [whenText(routine.when), readsText(reads), next].filter(Boolean);
        const { li, meta } = row(routine.name, `${what.join(". ")}`);
        li.dataset.id = routine.id;
        meta.append(
          running
            ? button("Stop", () => act("desk.routines.stop", { id: routine.id }))
            : button("Run now", () => act("desk.routines.run", { id: routine.id })),
          button(routine.enabled ? "Pause" : "Resume", () =>
            act("desk.routines.pause", { id: routine.id, paused: routine.enabled }),
          ),
          button(
            "Remove",
            () => act("desk.routines.remove", { id: routine.id }),
            "desk-btn-danger",
          ),
        );
        rows.append(li);
      }
      const held = $("held-rows");
      held.replaceChildren();
      $("held").hidden = listed.held.length === 0;
      for (const call of listed.held) {
        const name = routines.find((l) => l.routine.id === call.routineId)?.routine.name;
        const { li, meta } = row(call.title, `${name ?? call.routineId} held it for you.`);
        const answer = (/** @type {string} */ a) =>
          act("desk.routines.answer", { heldId: call.heldId, answer: a });
        meta.append(
          button("Deny", () => answer("deny")),
          button("Approve", () => answer("approve"), "desk-btn-primary"),
        );
        held.append(li);
      }
      const ran = $("run-rows");
      ran.replaceChildren();
      for (const run of runs.runs) {
        const at = new Date(run.startedAt).toLocaleString();
        const { li } = row(`${run.name}: ${run.state}`, run.answer ?? at);
        ran.append(li);
      }
    };

    const refresh = async () => {
      try {
        const [listed, runs] = await Promise.all([
          commands.run("desk.routines.list"),
          commands.run("desk.routines.runs", { limit: 20 }),
        ]);
        render(listed, runs);
      } catch (e) {
        failed(e);
      }
    };

    const open = (/** @type {any} */ routine) => {
      form.reset();
      form.hidden = false;
      form.dataset.id = routine?.id ?? "";
      form.dataset.enabled = String(routine?.enabled ?? true);
      $("edit-title").textContent = routine ? `Change ${routine.name}` : "New routine";
      /** @type {HTMLInputElement} */ (form.elements.namedItem("name")).focus();
    };
    $("new").addEventListener("click", () => open(undefined));
    $("cancel").addEventListener("click", () => {
      form.hidden = true;
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const routine = routineOf(form, zone);
      const change = routines.some((l) => l.routine.id === routine.id);
      form.hidden = true;
      void act(change ? "desk.routines.change" : "desk.routines.add", { routine });
    });

    await refresh();
    // The page lives as long as its window, so the timer needs no cleanup.
    setInterval(() => {
      if (doc.visibilityState !== "hidden") void refresh();
    }, EVERY_MS);
  },
};
