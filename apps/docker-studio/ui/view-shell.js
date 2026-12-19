// The frame every page sits in: the sidebar (the mark, the engine card, the sections with their
// counts, the assistant and clean-up at the bottom), the top bar (the page's title, the search,
// the page's own buttons) and the status bar (engine, resource use, disk, live).

import { button, dot, fill, h, icon } from "./dom.js";
import { errorText } from "./errors.js";
import { bytes, memory, percent } from "./format.js";
import { t } from "./words.js";

/**
 * @typedef {import("./dom.js").IconName} IconName
 * @typedef {{ id: string, icon: IconName, group: string, count?(state: any): string }} Section
 */

/** The sections, with their texts `shell.section.<id>` and, in a group, `shell.group.<group>`. @type {Section[]} */
export const SECTIONS = [
  { id: "dashboard", icon: "dashboard", group: "" },
  {
    id: "containers",
    icon: "container",
    group: "engine",
    count: (s) => {
      const running = s.containers.filter((/** @type {any} */ c) => c.state === "running").length;
      return s.containers.length ? `${running}/${s.containers.length}` : "";
    },
  },
  { id: "images", icon: "image", group: "engine", count: (s) => num(s.images) },
  {
    id: "volumes",
    icon: "volume",
    group: "engine",
    count: (s) => num(s.volumes),
  },
  {
    id: "networks",
    icon: "network",
    group: "engine",
    count: (s) => num(s.networks),
  },
  { id: "compose", icon: "stack", group: "engine", count: (s) => stacks(s) },
  { id: "builds", icon: "build", group: "build" },
  { id: "hub", icon: "hub", group: "build" },
  { id: "contexts", icon: "server", group: "connection" },
];

const num = (/** @type {unknown[]} */ list) => (list.length ? String(list.length) : "");
const stacks = (/** @type {any} */ s) => {
  const names = new Set([
    ...s.projects.map((/** @type {any} */ p) => p.name),
    ...s.containers.map((/** @type {any} */ c) => c.project).filter(Boolean),
  ]);
  return names.size ? String(names.size) : "";
};

/**
 * @param {Document} doc
 * @param {{ go(page: string): void, assistant(): void, cleanup(): void, settings(): void,
 *   refresh(): void, search(text: string): void, openDocker(): void }} on
 */
export function createShell(doc, on) {
  const nav = h("nav.side-nav", { "aria-label": t("shell.sections") });
  const engineCard = h("button.desk-btn.desk-btn-quiet.engine-card", {
    type: "button",
    title: t("shell.engineTip"),
    onClick: () => on.go("contexts"),
  });
  const cleanupNote = h("small.side-note");
  const side = h(
    "aside.side",
    { "aria-label": "Docker Studio" },
    h(
      "div.brand",
      null,
      h("span.brand-mark", null, icon("mark", 20)),
      h(
        "div.brand-text",
        null,
        h("b", null, "Docker Studio"),
        h("small", null, t("shell.tagline")),
      ),
    ),
    engineCard,
    nav,
    h("div.side-spacer"),
    h(
      "div.side-foot",
      null,
      h(
        "button.desk-btn.desk-btn-quiet.side-item.ai-item",
        { type: "button", onClick: () => on.assistant() },
        icon("sparkle"),
        h("span.side-label", null, t("shell.askAi")),
        h("kbd", null, "A"),
      ),
      h(
        "button.desk-btn.desk-btn-quiet.side-item",
        { type: "button", onClick: () => on.cleanup() },
        icon("broom"),
        h("span.side-label", null, t("shell.cleanUp")),
        cleanupNote,
      ),
      h(
        "button.desk-btn.desk-btn-quiet.side-item",
        { type: "button", onClick: () => on.settings() },
        icon("settings"),
        h("span.side-label", null, t("shell.settings")),
      ),
    ),
  );

  const title = h("h1.page-title.desk-header-title");
  const subtitle = h("p.page-sub.desk-header-desc");
  const tools = h("div.page-tools.desk-header-actions");
  // Docker, the pair's keyboard-first app (ADR 0263), one press away after the page's own buttons.
  const pair = button({
    label: t("shell.openDocker"),
    icon: "external",
    kind: "desk-btn-quiet",
    onClick: () => on.openDocker(),
  });
  const search = /** @type {HTMLInputElement} */ (
    h("input.desk-field.top-search", {
      type: "search",
      placeholder: t("shell.searchPlaceholder"),
      "aria-label": t("common.search"),
      spellcheck: "false",
      autocomplete: "off",
      onInput: () => on.search(search.value),
    })
  );
  const top = h(
    "header.top.desk-header",
    null,
    h("div.page-head.desk-header-text", null, title, subtitle),
    h("label.search-wrap", null, icon("search"), search, h("kbd", null, "/")),
    fill(tools, pair),
  );
  const banner = h("div.banner", { hidden: true, role: "alert" });
  const content = h("main.content", { tabindex: "-1" });
  const status = h("footer.statusbar", { role: "status" });
  const root = h("div.studio", null, side, h("div.main", null, top, banner, content), status);
  doc.body.append(root);

  /** @type {Map<string, HTMLElement>} */
  const items = new Map();
  let group = "";
  for (const section of SECTIONS) {
    if (section.group !== group) {
      group = section.group;
      nav.append(h("p.side-group", null, t(`shell.group.${group}`)));
    }
    const badge = h("span.side-count");
    const item = h(
      "button.desk-btn.desk-btn-quiet.side-item",
      { type: "button", dataset: { page: section.id }, onClick: () => on.go(section.id) },
      icon(section.icon),
      h("span.side-label", null, t(`shell.section.${section.id}`)),
      badge,
    );
    items.set(section.id, item);
    nav.append(item);
  }

  return {
    root,
    content,
    tools,
    search,
    /** @param {string} page */
    current(page) {
      for (const [id, item] of items) {
        item.classList.toggle("active", id === page);
        if (id === page) item.setAttribute("aria-current", "page");
        else item.removeAttribute("aria-current");
      }
    },
    /** @param {string} text @param {string} [sub] */
    heading(text, sub = "") {
      title.textContent = text;
      subtitle.textContent = sub;
      subtitle.hidden = sub === "";
    },
    /** @param {any} state */
    counts(state) {
      for (const section of SECTIONS) {
        const badge = items.get(section.id)?.querySelector(".side-count");
        if (badge) badge.textContent = section.count?.(state) ?? "";
      }
      const reclaim = state.disk.reduce(
        (/** @type {number} */ sum, /** @type {any} */ d) => sum + d.reclaimable,
        0,
      );
      cleanupNote.textContent = reclaim > 0 ? bytes(reclaim) : "";
    },
    /** @param {any} state */
    engine(state) {
      const e = state.engine;
      const info = e.info;
      const label = t(`shell.engine.${e.status}`);
      fill(
        engineCard,
        dot(e.status === "up" ? "running" : e.status === "down" ? "dead" : "created", label),
        h(
          "span.engine-text",
          null,
          h("b", null, t(`shell.engineState.${e.status}`)),
          h(
            "small",
            null,
            [state.context || info?.context || "default", info?.server ? `v${info.server}` : ""]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
        icon("chevronRight", 14),
      );
      if (e.status === "down" && e.problem) {
        fill(
          banner,
          icon("alert", 18),
          h("p", null, e.fault ? errorText({ fault: e.fault, params: e.params }) : e.problem),
          button({ label: t("common.retry"), icon: "restart", onClick: () => on.refresh() }),
        );
        banner.hidden = false;
      } else banner.hidden = true;
    },
    /**
     * @param {any} state
     * @param {{ cpu: number[], mem: number[] }} total
     */
    status(state, total) {
      const e = state.engine;
      const info = e.info;
      const running = state.containers.filter(
        (/** @type {any} */ c) => c.state === "running",
      ).length;
      const cpu = total.cpu.at(-1);
      const mem = total.mem.at(-1);
      const diskTotal = state.disk.reduce(
        (/** @type {number} */ s, /** @type {any} */ d) => s + d.size,
        0,
      );
      fill(
        status,
        h(
          "span.sb-item",
          null,
          dot(
            e.status === "up" ? "running" : e.status === "down" ? "dead" : "created",
            t(`shell.engine.${e.status}`),
          ),
          e.status === "connecting" ? t("shell.connecting") : t(`shell.engineState.${e.status}`),
        ),
        info
          ? h("span.sb-item", null, icon("server", 13), state.context || info.context || "default")
          : null,
        e.status === "up"
          ? [
              h(
                "span.sb-item",
                { title: t("shell.tip.cpu") },
                icon("cpu", 13),
                cpu === undefined ? "CPU –" : `CPU ${percent(cpu / Math.max(1, info?.cpus ?? 1))}`,
              ),
              h(
                "span.sb-item",
                { title: t("shell.tip.memory") },
                icon("memory", 13),
                mem === undefined
                  ? t("shell.memoryNone")
                  : t("shell.memoryOf", { used: memory(mem), total: memory(info?.memory ?? 0) }),
              ),
              diskTotal > 0
                ? h(
                    "span.sb-item",
                    { title: t("shell.tip.disk") },
                    icon("disk", 13),
                    bytes(diskTotal),
                  )
                : null,
              h(
                "span.sb-item",
                null,
                icon("container", 13),
                t("shell.running", { count: running }),
              ),
            ]
          : null,
        h("span.sb-spacer"),
        state.busy > 0
          ? h("span.sb-item.sb-busy", null, h("span.spinner"), t("shell.working"))
          : null,
        e.status === "up"
          ? h(
              "span.sb-item.live",
              { title: t("shell.tip.live") },
              h("span.live-dot"),
              t("shell.live"),
            )
          : null,
        info
          ? h("span.sb-item.muted", null, `Docker ${info.server} · ${info.os || info.platform}`)
          : null,
      );
    },
    /** The top bar's buttons of the page on screen. @param {...HTMLElement} buttons */
    pageTools(...buttons) {
      fill(tools, ...buttons, pair);
    },
  };
}

/** @typedef {ReturnType<typeof createShell>} Shell */
