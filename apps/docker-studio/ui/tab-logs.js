// The log viewer, for a container or a whole stack: lines that follow as they are written (a scroll
// up pauses, Jump to latest resumes), a search that marks what it finds, levels to show, times,
// wrapping, a colour per service, JSON lines as their message and fields, and AI that explains.

import { button, h, icon } from "./dom.js";
import { failedPart } from "./errors.js";
import { clock } from "./format.js";
import { createRing, filterLines, levelCounts, logArgs, sourcesOf, stampOf } from "./logs.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").App} App
 * @typedef {import("./logs.js").Line} Line
 * @typedef {import("./logs.js").Level} Level
 */

const LEVELS = /** @type {const} */ ([
  ["error", "logs.errors"],
  ["warn", "logs.warnings"],
  ["info", "logs.info"],
]);

/** @param {App} app @param {import("./logs.js").Target} target @param {{ name: string, running: boolean }} about */
export function createLogView(app, target, about) {
  const ring = createRing(app.settings.logMax ?? 5000);
  const prefs = app.prefs("logs", { times: true, wrap: false });
  let follow = true;
  let search = "";
  /** @type {Set<Level>} */
  const levels = new Set();
  /** @type {import("./run.js").StreamHandle | null} */
  let stream = null;
  /** @type {Line[]} */
  let pending = [];
  let queued = false;
  let ended = "";
  /** Counts the streams started, so one that was let go is not heard any more. */
  let turn = 0;
  /** A stream runs, or is starting. */
  let on = false;
  /** The stream waits until somebody sees the page. */
  let resting = false;
  /** The time of the last line read, as docker wrote it. */
  let stamp = "";

  const lines = h("div.log-lines", {
    role: "log",
    "aria-label": t("logs.of", { name: about.name }),
    tabindex: "0",
  });
  const count = h("span.log-count");
  const jump = button({
    label: t("logs.jump"),
    icon: "arrowDown",
    kind: "desk-btn-primary jump",
    onClick: () => resume(),
  });
  jump.hidden = true;
  const searchBox = /** @type {HTMLInputElement} */ (
    h("input.desk-field.log-search", {
      type: "search",
      placeholder: t("logs.searchLines"),
      "aria-label": t("logs.searchLines"),
      spellcheck: "false",
      onInput: () => {
        search = searchBox.value;
        redraw();
      },
    })
  );
  const chips = h("div.level-chips", { role: "group", "aria-label": t("logs.levels") });
  const toggle = (
    /** @type {string} */ label,
    /** @type {import("./dom.js").IconName} */ name,
    /** @type {() => boolean} */ get,
    /** @type {() => void} */ flip,
  ) => {
    const b = button({
      label,
      icon: name,
      kind: "desk-btn-quiet toggle-btn",
      onClick: () => {
        flip();
        b.setAttribute("aria-pressed", String(get()));
      },
    });
    b.setAttribute("aria-pressed", String(get()));
    return b;
  };
  const bar = h(
    "div.log-bar",
    null,
    searchBox,
    chips,
    count,
    h("span.grow"),
    toggle(
      t("logs.follow"),
      "arrowDown",
      () => follow,
      () => (follow ? pause() : resume()),
    ),
    toggle(
      t("logs.times"),
      "clock",
      () => prefs.times,
      () => {
        prefs.times = !prefs.times;
        app.savePrefs("logs", prefs);
        redraw();
      },
    ),
    toggle(
      t("logs.wrap"),
      "wrap",
      () => prefs.wrap,
      () => {
        prefs.wrap = !prefs.wrap;
        app.savePrefs("logs", prefs);
        lines.classList.toggle("wrap", prefs.wrap);
      },
    ),
    button({
      label: t("logs.copyLines"),
      icon: "copy",
      hideLabel: true,
      onClick: () =>
        void app.act.copy(
          shown()
            .map((l) => l.text)
            .join("\n"),
          t("logs.theLines"),
        ),
    }),
    button({
      label: t("logs.clear"),
      icon: "x",
      hideLabel: true,
      onClick: () => {
        ring.clear();
        redraw();
      },
    }),
    button({
      label: t("logs.explain"),
      icon: "sparkle",
      kind: "desk-btn-quiet ai",
      onClick: () => app.ai.explainLogs(about.name, shown().slice(-200)),
    }),
  );
  const element = h("section.logs-view", null, bar, h("div.log-host", null, lines, jump));
  lines.classList.toggle("wrap", prefs.wrap);

  const shown = () => filterLines(ring.lines, search, levels);
  let sources = /** @type {string[]} */ ([]);

  const marked = (/** @type {string} */ text) => {
    const needle = search.trim().toLowerCase();
    if (!needle) return [text];
    /** @type {(string | HTMLElement)[]} */
    const out = [];
    let at = 0;
    const lower = text.toLowerCase();
    for (let i = lower.indexOf(needle); i >= 0; i = lower.indexOf(needle, at)) {
      out.push(text.slice(at, i), h("mark", null, text.slice(i, i + needle.length)));
      at = i + needle.length;
    }
    out.push(text.slice(at));
    return out;
  };

  const lineOf = (/** @type {Line} */ l) => {
    const src = l.source ? sources.indexOf(l.source) : -1;
    return h(
      `div.log-line${l.level ? `.lv-${l.level}` : ""}${l.stream === "stderr" ? ".err" : ""}`,
      null,
      prefs.times && l.time ? h("time.log-time", null, clock(l.time)) : null,
      src >= 0
        ? h(
            "span.log-source",
            { style: { "--series": `var(--desk-chart-${(src % 8) + 1})` } },
            l.source,
          )
        : null,
      l.level === "error" || l.level === "warn"
        ? h(`span.log-level.${l.level}`, null, l.level === "error" ? "ERR" : "WARN")
        : null,
      h(
        "span.log-text",
        null,
        l.fields.length
          ? [
              h("span.log-msg", null, marked(l.message)),
              ...l.fields
                .slice(0, 8)
                .map(([k, v]) => h("span.log-field", null, h("i", null, `${k}=`), marked(v))),
            ]
          : marked(l.text),
      ),
    );
  };

  const chipOf = LEVELS.map(([id, message]) => {
    const n = h("span.tab-count", null, "0");
    const chip = h(
      `button.desk-btn.desk-btn-quiet.level-chip.lv-${id}`,
      {
        type: "button",
        "aria-pressed": "false",
        onClick: () => {
          if (levels.has(id)) levels.delete(id);
          else levels.add(id);
          chip.setAttribute("aria-pressed", String(levels.has(id)));
          redraw();
        },
      },
      h("span.level-dot"),
      t(message),
      n,
    );
    return { id, n, chip };
  });
  chips.append(...chipOf.map(({ chip }) => chip));
  const drawChips = () => {
    const counts = levelCounts(ring.lines);
    for (const { id, n } of chipOf) n.textContent = String(counts[id] ?? 0);
  };

  const atBottom = () => lines.scrollHeight - lines.scrollTop - lines.clientHeight < 24;
  const toBottom = () => {
    lines.scrollTop = lines.scrollHeight;
  };

  const redraw = () => {
    sources = sourcesOf(ring.lines);
    const list = shown();
    lines.replaceChildren(...list.map(lineOf), ...(ended ? [h("p.log-ended", null, ended)] : []));
    if (list.length === 0)
      lines.append(h("p.log-empty", null, ring.lines.length ? t("logs.noMatch") : t("logs.none")));
    count.textContent =
      search || levels.size
        ? t("logs.countOf", { shown: list.length, total: ring.lines.length })
        : t("logs.count", { count: ring.lines.length });
    drawChips();
    if (follow) toBottom();
  };

  const flush = () => {
    queued = false;
    const fresh = pending;
    pending = [];
    if (fresh.length === 0) return;
    const before = sources.length;
    sources = sourcesOf(ring.lines);
    if (sources.length !== before || lines.querySelector(".log-empty")) return redraw();
    const keep = new Set(filterLines(fresh, search, levels));
    for (const l of fresh) if (keep.has(l)) lines.append(lineOf(l));
    while (lines.childElementCount > ring.lines.length + 1) lines.firstElementChild?.remove();
    count.textContent =
      search || levels.size
        ? t("logs.countOf", { shown: shown().length, total: ring.lines.length })
        : t("logs.count", { count: ring.lines.length });
    drawChips();
    if (follow) toBottom();
  };

  const pause = () => {
    follow = false;
    jump.hidden = false;
  };
  const resume = () => {
    follow = true;
    jump.hidden = true;
    toBottom();
  };
  lines.addEventListener("scroll", () => {
    if (!atBottom() && follow) pause();
    else if (atBottom() && !follow) resume();
  });

  const start = async () => {
    const prefixed = target.kind === "project";
    const mine = ++turn;
    on = true;
    const since = stamp;
    const tail = since ? (app.settings.logMax ?? 5000) : app.settings.logTail;
    try {
      const started = await app.runner.stream(
        logArgs(target, { tail, follow: about.running, since }),
        {
          own: true,
          onLine: (which, raw) => {
            if (mine !== turn) return;
            const at = stampOf(raw, prefixed);
            // docker's --since answers the line of that time too.
            if (since && at && at <= since) return;
            if (at > stamp) stamp = at;
            pending.push(ring.push(raw, which, prefixed));
            if (!queued) {
              queued = true;
              requestAnimationFrame(flush);
            }
          },
          onExit: (outcome) => {
            if (mine !== turn) return;
            ended = about.running && outcome.signal === null ? t("logs.ended") : "";
            on = false;
            stream = null;
            requestAnimationFrame(() => {
              flush();
              if (ended) lines.append(h("p.log-ended", null, ended));
            });
          },
        },
      );
      if (mine !== turn) await started.stop();
      else if (on) stream = started;
    } catch (error) {
      if (mine === turn) on = false;
      lines.replaceChildren(
        h(
          "div.log-empty",
          null,
          failedPart(error, t("logs.failed"), () => void start()),
        ),
      );
    }
  };

  const letGo = () => {
    turn += 1;
    on = false;
    void stream?.stop();
    stream = null;
  };
  /** A follow rests while nobody sees the page, and goes on after the last line read. */
  const seen = () => {
    const hidden = document.visibilityState === "hidden";
    if (hidden && on && about.running) {
      resting = true;
      letGo();
    } else if (!hidden && resting) {
      resting = false;
      void start();
    }
  };
  document.addEventListener("visibilitychange", seen);

  redraw();
  if (document.visibilityState === "hidden") resting = true;
  else void start();
  return {
    element,
    focusSearch: () => searchBox.focus(),
    keep: true,
    dispose() {
      document.removeEventListener("visibilitychange", seen);
      letGo();
    },
  };
}
