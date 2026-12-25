// The surface's DOM wired as index.html lays it out, on a fake document (no jsdom): the keys go to
// where the focus is, the overview's lines lead somewhere, marks show their bar, the toolbar sets
// the query, the pane opens beside the list with its tabs, and resource use patches the rows.
import { describe, expect, it } from "vitest";
import { detailExtras, firstOf, inspectModel } from "../ui/inspect.js";
import { hints } from "../ui/keys.js";
import { overviewModel } from "../ui/overview.js";
import { parseStats, parseVersion } from "../ui/parse-engine.js";
import { parseContainers, parseImages, parseProjects } from "../ui/parse-list.js";
import { TERMS } from "../ui/query.js";
import { FORMS } from "../ui/query-forms.js";
import { createHistory, parseStatsLine } from "../ui/stats.js";
import type { FakeNode } from "./fake-dom";
import { DB_ID, IMAGES, INSPECT, PROJECTS, PS, STATS, VERSION } from "./fixtures";
import { STATS_STREAM } from "./fixtures-more";
import { html, surface } from "./surface";

describe("the surface", () => {
  it("tabs carry their names, with the key in the title and aria-keyshortcuts", () => {
    const { view, acts, byId, cursor } = surface();
    const tabs = byId("tabs").children;
    const names = ["Overview", "Containers", "Compose", "Images", "Volumes", "Networks"];
    expect(tabs.map((t) => t.textContent.trim())).toEqual(names);
    expect(tabs.map((t) => t.attributes["aria-keyshortcuts"])).toEqual(
      names.map((_, i) => String(i + 1)),
    );
    expect(tabs.map((t) => t.attributes.title)).toEqual(names.map((n, i) => `${n} (${i + 1})`));
    view.show("containers", hints("containers"));
    view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
    cursor()?.focus();
    cursor()?.key("3");
    expect(acts.at(-1)).toEqual(["compose"]);
    // The keys card says what the digits do.
    cursor()?.key("?");
    expect(byId("keys").textContent.replace(/\s+/g, " ")).toMatch(/1–6 lists/i);
  });

  it("the app's name shows only in its h1", () => {
    const { doc, view, byId } = surface();
    // The bar is the page's header: its title names the page once (LK-07).
    expect(html.match(/<h1\b[^>]*>[^<]*<\/h1>/g)).toEqual([
      '<h1 class="desk-bar-title" data-t="head.title">Docker</h1>',
    ]);
    const body = doc.body as unknown as FakeNode;
    const sentence = () => byId("head").textContent.replace(/\s+/g, " ").trim();
    expect(sentence()).toBe("Checking Docker…");
    view.header({ context: "desktop-linux", engine: "Docker 29.8.1", problem: "", live: true });
    expect(sentence()).toBe("Running on desktop-linux · Docker 29.8.1 · live");
    expect(byId("context").attributes.title).toBe(
      "The Docker context every call uses (c switches)",
    );
    view.header({ context: "", engine: "", problem: "Docker is not running.", live: false });
    expect(sentence()).toBe("Docker is not answering");
    // No dot, version string or badge of its own: the tabs start the row, the sentence ends it.
    expect(byId("engine-dot")).toBeNull();
    const top = byId("tabs").parent as FakeNode;
    // Open Docker Studio ends it, a quiet button after the sentence (#1762).
    expect(top.children.map((c) => c.id || c.tag)).toEqual([
      "h1",
      "tabs",
      "head",
      "busy",
      "open-studio",
    ]);
    expect(body.all("h1")).toHaveLength(1);
    const named = body.all("span").filter((s) => s.textContent.trim() === "Docker");
    expect(named).toEqual([]);
  });

  it("opens on the overview: Enter on a line opens a list filtered, or runs its action", () => {
    const { view, acts, byId, cursor } = surface();
    const containers = parseContainers(PS);
    view.show("overview", hints("overview"));
    view.list(
      "overview",
      overviewModel({
        containers,
        projects: parseProjects(PROJECTS),
        version: parseVersion(VERSION),
      }),
    );
    expect(byId("toolbar").hidden).toBe(true);
    expect(byId("tab-overview").attributes["aria-selected"]).toBe("true");
    expect(cursor()?.textContent).toMatch(/Docker 29\.8\.1/);
    cursor()?.focus();
    cursor()?.key("Enter");
    expect(acts.at(-1)).toEqual(["refresh"]);
    for (let i = 0; i < 2; i++) cursor()?.key("ArrowDown");
    cursor()?.key("Enter");
    expect(acts.at(-1)).toEqual(["goto", "containers", "is:running"]);
    cursor()?.key("c");
    expect(acts.at(-1)).toEqual(["switchContext"]);
    cursor()?.key("4");
    expect(acts.at(-1)).toEqual(["images"]);
    // Mod chords are the desk's.
    const chord = cursor()?.fire("keydown", {
      key: "k",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    });
    expect(chord?.defaultPrevented).toBe(false);
  });

  it("marks containers with Space, shows the marks bar, and searches from the toolbar", () => {
    const { doc, view, acts, byId, cursor } = surface();
    view.show("containers", hints("containers"));
    view.list("containers", {
      containers: parseContainers(PS),
      stats: parseStats(STATS),
      all: true,
    });
    expect(byId("toolbar").hidden).toBe(false);
    expect(byId("chips").children.map((c) => c.textContent.trim())).toEqual([
      "All",
      "Running",
      "Unhealthy",
      "Stopped",
    ]);
    cursor()?.focus();
    cursor()?.key("ArrowDown");
    cursor()?.key(" ");
    cursor()?.key(" ");
    expect(view.marked().map((i) => (i.kind === "container" ? i.name : ""))).toEqual([
      "shop-db-1",
      "shop-web-1",
    ]);
    expect(byId("marks").hidden).toBe(false);
    expect(byId("marks-count").textContent.trim()).toBe("2 marked");
    expect(byId("marks-actions").children.map((b) => b.dataset.act)).toEqual([
      "start",
      "stop",
      "restart",
      "togglePause",
      "remove",
    ]);
    byId("marks-actions").children[1]?.fire("click");
    expect(acts.at(-1)).toEqual(["stop"]);
    cursor()?.key("Escape");
    expect(view.marked()).toEqual([]);
    expect(byId("marks").hidden).toBe(true);
    const search = byId("search");
    search.value = "is:running";
    search.fire("input");
    expect(acts.at(-1)).toEqual(["query", "is:running"]);
    byId("chips").children[3]?.fire("click");
    expect(acts.at(-1)).toEqual(["query", "is:stopped"]);
    cursor()?.key("/");
    expect(doc.activeElement).toBe(search);
  });

  it("opens the pane beside the list, switches its tabs, and patches resource use in place", () => {
    const { doc, view, acts, byId } = surface();
    view.show("containers", hints("containers"));
    view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
    const json = firstOf(INSPECT);
    const detail = { ...inspectModel(json), ...detailExtras(json) };
    const item = {
      kind: "container",
      id: DB_ID,
      name: "shop-db-1",
      state: "running",
      project: "shop",
    } as const;
    const tabs = ["info", "logs", "stats", "env", "ports", "json", "files"];
    view.pane({
      kind: "container",
      key: `container:${DB_ID}`,
      title: "shop-db-1",
      subtitle: "postgres:17",
      state: "running",
      tab: "env",
      tabs,
      item,
      detail,
      files: null,
    });
    view.show("inspect", hints("inspect"));
    expect(byId("pane").hidden).toBe(false);
    expect(byId("split").classList.contains("with-pane")).toBe(true);
    expect(byId("pane-tabs").children.map((t) => t.textContent.trim())).toEqual([
      "Info",
      "Logs",
      "Stats",
      "Env",
      "Ports",
      "Inspect",
      "Files",
    ]);
    expect(byId("pane-body").textContent).toMatch(/POSTGRES_PASSWORD\s+••••••/);
    expect(byId("pane-actions").children.map((b) => b.dataset.act)).toEqual([
      "stop",
      "restart",
      "shell",
      "remove",
    ]);
    const row = byId("pane-body").querySelector("div.is-cursor");
    row?.focus();
    row?.key("]");
    expect(acts.at(-1)).toEqual(["paneTab", "ports"]);
    expect(acts).toContainEqual(["focused", "pane"]);
    byId("pane-tabs").children[0]?.fire("click");
    expect(acts.at(-1)).toEqual(["paneTab", "info"]);
    row?.key("q");
    expect(acts.at(-1)).toEqual(["back"]);
    // A click on the pane's Stop (which WebKit does not focus) acts on the pane's container.
    byId("view").querySelector("div.is-cursor")?.focus();
    byId("pane-actions").children[0]?.fire("click");
    expect(acts.slice(-2)).toEqual([["focused", "pane"], ["stop"]]);
    const history = createHistory({ spacing: () => 1000 });
    for (const raw of STATS_STREAM) {
      const sample = parseStatsLine(raw);
      if (sample) history.feed(sample, 0);
    }
    view.stats(
      Object.assign((id: string) => history.snapshot(id), { latest: () => history.latest() }),
    );
    const db = byId("view")
      .all("div.container")
      .find((r) => r.textContent.includes("postgres:17"));
    expect(db?.querySelector("span.cpu")?.textContent.trim()).toBe("50%");
    expect(db?.querySelector("svg")?.attributes.class).toBe("spark cpu");
    view.pane(null);
    expect(byId("pane").hidden).toBe(true);
    void doc;
  });

  it("says what is wrong with a way to try again, on the overview's card or the banner", () => {
    const { view, acts, byId } = surface();
    view.show("overview", hints("overview"));
    view.list("overview", overviewModel({ version: parseVersion(VERSION) }));
    view.header({ context: "build", engine: "", problem: "Docker is not running.", live: false });
    // The overview says it in its engine card; the banner would say it twice.
    expect(byId("problem").hidden).toBe(true);
    expect(byId("view").querySelector("div.desk-error-panel")?.textContent).toMatch(
      /Docker is not running/,
    );
    view.show("images", hints("images"));
    expect(byId("problem").hidden).toBe(false);
    expect(byId("problem").querySelector("p.desk-error-title")?.textContent.trim()).toBe(
      "Docker is not running",
    );
    expect(byId("head").textContent.trim()).toBe("Docker is not answering");
    byId("problem").querySelector("button")?.fire("click");
    expect(acts.at(-1)).toEqual(["refresh"]);
    view.logs({
      title: "docker logs: web",
      target: { kind: "container", id: "w", name: "web" },
      lines: [{ n: 0, stream: "stderr", time: "", source: "", text: "boom" }],
      first: 0,
      follow: true,
      running: true,
      ended: "",
      generation: 1,
      timestamps: false,
      filter: "",
    });
    expect(byId("log-lines").children[0]?.className).toBe("line stderr");
    expect(byId("log-follow").attributes["aria-pressed"]).toBe("true");
  });
});

describe("what the surface says when it has nothing", () => {
  it("says a list could not be read, and why when it is the engine, instead of Reading… for ever", () => {
    const { view, byId } = surface();
    const row = () => byId("view").textContent.replace(/\s+/g, " ").trim();
    view.show("images", hints("images"));
    expect(row()).toBe("Reading…");
    view.unread("images");
    expect(row()).toBe("Could not read the images.");
    view.header({ context: "", engine: "", problem: "Docker is not reachable at x.", live: false });
    expect(row()).toBe("Could not read the images: Docker is not reachable.");
    view.show("compose", hints("compose"));
    expect(row()).toBe("Reading…");
    view.unread("compose");
    expect(row()).toBe("Could not read the Compose projects: Docker is not reachable.");
    view.list("compose", { projects: parseProjects(PROJECTS), containers: [] });
    expect(row()).not.toMatch(/Could not read/);
  });

  it("closes the keys card with Escape, from the list or from its button, before anything else", () => {
    const { view, byId, cursor } = surface();
    view.show("containers", hints("containers"));
    view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
    cursor()?.focus();
    cursor()?.key(" ");
    expect(byId("marks").hidden).toBe(false);
    cursor()?.key("?");
    expect(byId("keys").hidden).toBe(false);
    expect(cursor()?.key("Escape").defaultPrevented).toBe(true);
    expect(byId("keys").hidden).toBe(true);
    expect(byId("keys-btn").attributes["aria-expanded"]).toBe("false");
    // The marks stay: that Escape was the card's.
    expect(byId("marks").hidden).toBe(false);
    byId("keys-btn").fire("click");
    expect(byId("keys").hidden).toBe(false);
    expect(byId("keys-btn").key("Escape").defaultPrevented).toBe(true);
    expect(byId("keys").hidden).toBe(true);
    // With the card closed, Escape in the header is not the app's.
    expect(byId("keys-btn").key("Escape").defaultPrevented).toBe(false);
  });
});

describe("the toolbar", () => {
  it("toolbar placeholders, count words and the query help card", () => {
    const { view, byId } = surface();
    const search = byId("search") as unknown as { placeholder: string };
    const count = () => byId("count").textContent.trim();
    const placeholders: Record<string, string> = {
      containers: "Search containers",
      compose: "Search projects",
      images: "Search images",
      volumes: "Search volumes",
      networks: "Search networks",
    };
    for (const [list, words] of Object.entries(placeholders)) {
      view.show(list as "containers", "");
      expect(search.placeholder, list).toBe(words);
    }
    // The count names the noun: many, filtered, one, none.
    view.show("containers", "");
    view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
    expect(count()).toBe("3 containers");
    view.prefs("containers", { query: "is:running", sort: { key: "name", desc: false } });
    expect(count()).toBe("2 of 3 containers");
    view.prefs("containers", { query: "is:paused", sort: { key: "name", desc: false } });
    expect(count()).toBe("0 of 3 containers");
    view.show("images", "");
    const images = parseImages(IMAGES);
    view.list("images", { images });
    expect(count()).toBe("3 images");
    view.list("images", { images: images.slice(0, 1) });
    expect(count()).toBe("1 image");
    view.prefs("images", { query: "zzz", sort: { key: "name", desc: false } });
    expect(count()).toBe("0 of 1 image");
    view.list("images", { images: [] });
    expect(count()).toBe("No images");
    // ? at the field's end lists the forms the list's search knows, one a line.
    const help = byId("query-help");
    const card = byId("query-card");
    expect(card.hidden).toBe(true);
    for (const list of Object.keys(placeholders)) {
      view.show(list as "containers", "");
      help.fire("click");
      expect(card.hidden, list).toBe(false);
      expect(help.attributes["aria-expanded"]).toBe("true");
      const forms = card.all("code").map((c) => c.textContent.trim());
      expect(forms, list).toEqual((FORMS[list] ?? []).map((f) => f.form));
      // Exactly the term keys query.js knows for the list: none missing, none made up.
      const keys = (FORMS[list] ?? []).flatMap((f) => f.keys).sort();
      expect(keys, list).toEqual(Object.keys(TERMS[list] ?? {}).sort());
      expect(help.key("Escape").defaultPrevented).toBe(true);
      expect(card.hidden).toBe(true);
    }
    view.show("containers", "");
    help.fire("click");
    expect(card.textContent).toContain("Publishes or exposes the port");
    help.fire("click");
    expect(card.hidden).toBe(true);
  });
});
