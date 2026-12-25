// @vitest-environment jsdom
// The real view on the real index.html, worded again when the language changes: every text of the
// page and of what it holds follows, and nothing the person had is lost (the search typed, the
// marks, the selection, the log search, the pane and its tab).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hints } from "../ui/keys.js";
import { parseContainers } from "../ui/parse-list.js";
import { createView } from "../ui/view.js";
import { useMessages } from "../ui/words.js";
import { DB_ID, PS } from "./fixtures";
import { app, words } from "./words";

const html = readFileSync(join(app, "ui/index.html"), "utf8");
const query = "shop";
const prefs = { query, sort: { key: "name", desc: false } };
const item = { kind: "container", id: DB_ID, name: "shop-db-1", state: "running", project: "shop" };

const $ = (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
const text = (selector: string) => $(selector).textContent?.replace(/\s+/g, " ").trim();
const attr = (selector: string, name: string) => $(selector).getAttribute(name);

describe("the view in the desk's language", () => {
  let view: ReturnType<typeof createView>;
  const acts: unknown[][] = [];
  const messages = {} as Record<string, Awaited<ReturnType<typeof words>>>;

  beforeAll(async () => {
    for (const language of ["en", "ko", "de"]) messages[language] = await words(language);
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
    useMessages(messages.en ?? null);
    view = createView(document, (...args) => acts.push(args));
    view.prefs("containers", prefs);
    view.show("containers", hints("containers"));
    view.header({ context: "desktop-linux", engine: "Docker 29.8.1", problem: "", live: true });
    view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
    view.pane({
      kind: "container",
      key: `container:${DB_ID}`,
      title: "shop-db-1",
      subtitle: "postgres:17",
      state: "running",
      tab: "info",
      tabs: ["info", "logs", "stats", "env", "ports", "json", "files"],
      item,
      detail: null,
      files: null,
    } as never);
  });
  afterAll(() => useMessages(null));

  /** What the page says, in the words of `m`. */
  const says = (m: (typeof messages)[string]) => {
    const t = m?.t.bind(m) as (id: string, params?: Record<string, string | number>) => string;
    const rows = document.querySelectorAll("#view .row.container").length;
    return [
      [text("#tab-containers"), t("common.containers")],
      [attr("#tab-containers", "title"), `${t("common.containers")} (2)`],
      [text("#keys-btn span"), t("keys.all")],
      [attr("#search", "aria-label"), t("toolbar.searchLabel")],
      [($("#search") as HTMLInputElement).placeholder, t("toolbar.search.containers")],
      [text("#chips button"), t("common.all")],
      [text("#count"), t("toolbar.countOf.containers", { shown: rows, total: 3, count: 3 })],
      [attr("#sort-dir", "aria-label"), t("toolbar.sortedAsc")],
      [text('#view [data-sort="name"]'), `${t("common.name")} ↑`],
      [attr('#view [data-sort="name"]', "title"), t("list.sortBy.name")],
      [attr("#view", "aria-label"), t("list.aria.containers")],
      [text("#marks-count"), t("toolbar.marked", { count: view.marked().length })],
      [text("#marks-actions button"), t("common.start")],
      [text("#pane-tab-info"), t("pane.tab.info")],
      [text("#pane-tab-json"), t("common.inspect")],
      [text("#pane-body .empty"), t("pane.readingContainer")],
      [text("#pane-actions button"), t("common.stop")],
      [attr("#pane-tabs", "aria-label"), t("pane.detail")],
      [($("#log-search") as HTMLInputElement).placeholder, t("logs.searchPlaceholder")],
      [attr("#log-follow", "title"), t("logs.followTitle")],
      [text("#log-follow"), t("logs.follow")],
      [text("#log-times"), t("logs.times")],
      [
        text("#head"),
        t("head.runningOn", { context: "desktop-linux", engine: "Docker 29.8.1" }) +
          ` ${t("head.live")}`,
      ],
      [attr("#context", "title"), t("head.contextTitle")],
      [text("#keys-btn"), `?${t("keys.all")}`],
      [attr("#keys", "aria-label"), t("keys.label")],
    ];
  };

  it("words every text again in another language and keeps what the person had", () => {
    // What the person did: typed a search, marked a row, moved the cursor, typed in the log search.
    const search = $("#search") as HTMLInputElement;
    search.value = query;
    const logSearch = $("#log-search") as HTMLInputElement;
    logSearch.value = "error";
    ($("#view .is-cursor") ?? $("#view .row")).dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true }),
    );
    expect(view.marked().length).toBeGreaterThan(0);
    const cursor = $("#view .is-cursor")?.textContent;
    const marked = view.marked().map((m) => JSON.stringify(m));
    const rows = $("#view").children.length;

    for (const language of ["ko", "de", "en"]) {
      useMessages(messages[language] ?? null);
      view.relabel();
      for (const [shown, expected] of says(messages[language] as (typeof messages)[string]))
        expect(shown, `${language}: ${expected}`).toBe(expected);
      expect(search.value).toBe(query);
      expect(logSearch.value).toBe("error");
      expect(view.marked().map((m) => JSON.stringify(m))).toEqual(marked);
      expect($("#view .is-cursor")?.textContent).toBe(cursor);
      expect($("#view").children).toHaveLength(rows);
      expect($("#pane").hidden).toBe(false);
      expect(attr("#pane-tab-info", "aria-selected")).toBe("true");
      expect(document.getElementById("tabs")?.children).toHaveLength(6);
    }
    // The page's own title and its fixed markup follow too.
    useMessages(messages.ko ?? null);
    view.relabel();
    expect(text("#pane-sub")).toBe("postgres:17");
    // Nothing was asked of the controller (no query, sort, pane or list change); focus moves only.
    expect(acts.filter(([name]) => name !== "focused")).toEqual([]);
  });

  it("shows the keys card in the new language when it is open", () => {
    useMessages(messages.en ?? null);
    view.relabel();
    $("#keys-btn").click();
    expect($("#keys").hidden).toBe(false);
    expect(text("#keys h2")).toBe(
      messages.en?.t("keys.cardList", { list: messages.en.t("common.containers") }),
    );
    useMessages(messages.de ?? null);
    view.relabel();
    expect($("#keys").hidden).toBe(false);
    expect(text("#keys h2")).toBe(
      messages.de?.t("keys.cardList", { list: messages.de.t("common.containers") }),
    );
    expect(text("#keys p")).toBe(messages.de?.t("keys.tabMoves"));
  });
});
