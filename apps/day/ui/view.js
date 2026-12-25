// The Today card's page (ADR 0813): the date, where the day was read from, and a hairline list per
// part. A part shows up to SHOWN rows and names the rest as a count; a part not connected says what
// connecting it brings, with its button; a part with nothing today says so. The footer says whether
// the card opens by itself each morning, with the switch.
import { caught, errorPanel, showStatus } from "@endue-ai/ui";
import { dueOf, MOST, SHOWN, sourcesOf } from "./day.js";

/**
 * @typedef {import("./day.js").Day} Day
 * @typedef {(id: string, params?: Record<string, string | number>) => string} T
 * @typedef {{ connect(kind: string): void, all(): void, morning(on: boolean): void,
 *   again(): void }} Handlers
 */

/** The kind of item each part connects, for desk.connectors.open. */
const KIND = /** @type {const} */ ({ events: "event", tasks: "task", messages: "message" });
const DAY_MS = 24 * 3600_000;

export function createView(
  /** @type {Document} */ doc,
  /** @type {Handlers} */ handlers,
  /** @type {T} */ t,
  /** @type {() => string} */ language,
) {
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const part = (/** @type {keyof typeof KIND} */ name) =>
    /** @type {HTMLElement} */ (doc.querySelector(`[data-part="${name}"]`));
  const el = (
    /** @type {string} */ tag,
    /** @type {string} */ className,
    /** @type {string} */ text = "",
  ) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const hour = (/** @type {number} */ ms) =>
    new Intl.DateTimeFormat(language(), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(ms);

  /** One row: what is first (a time or a dot), the title with an optional line under it, and meta. */
  const row = (
    /** @type {HTMLElement | undefined} */ lead,
    /** @type {string} */ title,
    /** @type {string} */ desc,
    /** @type {string} */ meta,
  ) => {
    const li = el("li", "desk-list-row day-row");
    if (lead) li.append(lead);
    const text = el("span", "desk-list-text");
    text.append(el("span", "desk-list-title", title));
    if (desc) text.append(el("span", "desk-list-desc", desc));
    li.append(text);
    if (meta) li.append(el("span", "desk-list-meta", meta));
    return li;
  };
  /** A line in place of rows: nothing today, or what connecting the part brings, with its button. */
  const note = (/** @type {string} */ words, /** @type {string | undefined} */ kind) => {
    const li = el("li", "desk-list-row day-row day-note");
    li.append(el("span", "desk-list-desc day-note-text", words));
    if (kind) {
      const button = /** @type {HTMLButtonElement} */ (el("button", "desk-btn", t("connect")));
      button.type = "button";
      button.dataset.connect = kind;
      button.addEventListener("click", () => handlers.connect(kind));
      li.append(button);
    }
    return li;
  };

  /** A part that could not be read: why, and a button to read the day again. */
  const failure = (/** @type {string} */ name, /** @type {unknown} */ error) => {
    const li = el("li", "day-row");
    li.append(
      errorPanel(doc, {
        look: "compact",
        ...caught(error, t(`${name}.failed`)),
        retry: () => handlers.again(),
      }),
    );
    return li;
  };

  const fill = (
    /** @type {keyof typeof KIND} */ name,
    /** @type {{ connected: boolean, failed: boolean, error?: unknown }} */ got,
    /** @type {HTMLElement[]} */ rows,
    /** @type {string} */ count,
  ) => {
    const section = part(name);
    section.dataset.state = got.failed ? "failed" : got.connected ? "connected" : "unconnected";
    const counted = /** @type {HTMLElement} */ (section.querySelector("[data-count]"));
    counted.textContent = got.connected ? count : "";
    const list = /** @type {HTMLElement} */ (section.querySelector("[data-rows]"));
    if (got.failed) return list.replaceChildren(failure(name, got.error));
    if (!got.connected) return list.replaceChildren(note(t(`${name}.connect`), KIND[name]));
    if (rows.length === 0) return list.replaceChildren(note(t(`${name}.none`), undefined));
    const shown = rows.slice(0, SHOWN);
    const rest = rows.length - shown.length;
    list.replaceChildren(
      ...shown,
      ...(rest > 0 ? [note(t("more", { count: rest }), undefined)] : []),
    );
  };

  const events = (/** @type {Day} */ day) => {
    const { items, clashes } = day.events;
    const rows = items.map((event) => {
      const start = Date.parse(event.start);
      const end = Date.parse(event.end);
      const time = event.allDay ? t("events.allDay") : `${hour(start)}–${hour(end)}`;
      return row(
        el("span", "desk-list-meta day-time", time),
        event.title,
        "",
        event.location ?? "",
      );
    });
    fill("events", day.events, rows, String(items.length));
    const check = /** @type {HTMLElement} */ (part("events").querySelector("[data-check]"));
    check.hidden = items.length < 2;
    check.dataset.clash = String(clashes > 0);
    const dot = el("span", "desk-dot");
    dot.dataset.tone = clashes > 0 ? "warning" : "success";
    check.replaceChildren(
      dot,
      el("span", "", clashes > 0 ? t("events.clash", { count: clashes }) : t("events.clear")),
    );
  };

  const tasks = (/** @type {Day} */ day) => {
    const rows = day.tasks.items.map((task) => {
      const due = dueOf(task, day.from);
      const dot = el("span", "desk-dot");
      dot.dataset.tone = due.kind === "late" ? "danger" : due.kind === "by" ? "warning" : "info";
      const lead = el("span", "desk-list-lead");
      lead.append(dot);
      const meta =
        due.kind === "late"
          ? t("tasks.late")
          : due.kind === "by"
            ? t("tasks.by", { time: hour(due.at ?? 0) })
            : (due.list ?? "");
      return row(lead, task.title, "", meta);
    });
    fill("tasks", day.tasks, rows, String(rows.length));
  };

  /** When a message came: its hour today, "yesterday" and its hour, or its date before that. */
  const received = (/** @type {number} */ ms, /** @type {number} */ from) => {
    if (!Number.isFinite(ms)) return "";
    if (ms >= from) return hour(ms);
    if (ms >= from - DAY_MS) return t("messages.yesterday", { time: hour(ms) });
    return new Intl.DateTimeFormat(language(), { month: "short", day: "numeric" }).format(ms);
  };

  const messages = (/** @type {Day} */ day) => {
    const { items, count } = day.messages;
    const rows = items.map((message) => {
      const from = message.from?.name ?? message.from?.email ?? "";
      return row(
        undefined,
        message.title,
        from,
        received(Date.parse(message.receivedAt), day.from),
      );
    });
    fill(
      "messages",
      day.messages,
      rows,
      count >= MOST ? t("count.most", { count: MOST }) : String(count),
    );
  };

  return {
    /** Draw the day `now` is in. */
    draw(/** @type {Day} */ day, /** @type {number} */ now) {
      $("date").textContent = new Intl.DateTimeFormat(language(), {
        month: "long",
        day: "numeric",
        weekday: "long",
      }).format(now);
      const sources = sourcesOf(day).map((key) => t(key));
      // What could not be read says so in its own place: that is not "nothing is connected".
      const unread = day.events.failed || day.tasks.failed || day.messages.failed;
      const none = unread ? "" : t("source.none");
      $("sources").textContent =
        sources.length > 0 ? t("source.line", { sources: sources.join(" · ") }) : none;
      events(day);
      tasks(day);
      messages(day);
    },
    /** Say whether the card opens by itself each morning, and offer the other way. */
    morning(/** @type {boolean | undefined} */ on) {
      const button = /** @type {HTMLButtonElement} */ ($("morning-switch"));
      button.hidden = on === undefined;
      $("morning").textContent = on === false ? t("morning.off") : t("morning.on");
      button.textContent = on === false ? t("morning.start") : t("morning.stop");
      button.dataset.on = String(on !== false);
    },
    /** A line under the card: a failure, or nothing. */
    status(/** @type {import("@endue-ai/ui").Status} */ said) {
      showStatus($("status"), said);
    },
    /** The fixed words, in the desk's language. */
    label() {
      for (const node of doc.querySelectorAll("[data-t]")) {
        node.textContent = t(/** @type {HTMLElement} */ (node).dataset.t ?? "");
      }
      doc.title = t("title");
    },
    wire() {
      $("all").addEventListener("click", () => handlers.all());
      $("morning-switch").addEventListener("click", (event) => {
        const on = /** @type {HTMLElement} */ (event.currentTarget).dataset.on === "true";
        handlers.morning(!on);
      });
    },
  };
}
