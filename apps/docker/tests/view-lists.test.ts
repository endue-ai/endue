import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crumbs } from "../ui/dom.js";
import { hints } from "../ui/keys.js";
import { overviewModel } from "../ui/overview.js";
import { parseDiskUse, parseStats, parseVersion } from "../ui/parse-engine.js";
import {
  parseContainers,
  parseImages,
  parseNetworks,
  parseProjects,
  parseVolumes,
} from "../ui/parse-list.js";
import { fillMetrics } from "../ui/sparkline.js";
import { createHistory, parseStatsLine } from "../ui/stats.js";
import { createTree } from "../ui/tree.js";
import { groupWords } from "../ui/view-containers.js";
import { renderJson } from "../ui/view-json.js";
import { renderCompose, renderContainers, renderImages, renderNetworks } from "../ui/view-lists.js";
import { renderOverview } from "../ui/view-overview.js";
import { renderFiles } from "../ui/view-panels.js";
import { type FakeNode, fakeDocument, texts } from "./fake-dom";
import {
  DB_ID,
  DISK,
  IMAGES,
  NETWORKS,
  PROJECTS,
  PS,
  STATS,
  VERSION,
  VOLUMES,
  WEB_ID,
} from "./fixtures";
import { STATS_STREAM } from "./fixtures-more";
import { surface } from "./surface";
import { useEnglish } from "./words";

useEnglish();

const doc = fakeDocument();
const prefs = (query = "", key = "name", desc = false) => ({ query, sort: { key, desc } });
const containers = { containers: parseContainers(PS), stats: parseStats(STATS), all: true };

describe("the list renderers", () => {
  it("group containers by Compose project by service, with ports as links, the rest last", () => {
    const { rows, nodes } = renderContainers(doc, containers, prefs(), new Set());
    expect(texts(rows)).toEqual([
      "shop all 2 running",
      "db postgres:17 127.0.0.1:5432→5432 – – – Up 6 hours (healthy)",
      "web node:22-bookworm-slim 8080→80 – – – Up 6 hours",
      "Other containers not running",
      "scratch alpine:3.20 – – – – Exited 2 days ago",
    ]);
    // A column header with a sort button per sortable column comes first.
    const head = nodes[0] as unknown as FakeNode;
    expect(head.all("button").map((b) => b.attributes["data-sort"])).toEqual([
      "name",
      "image",
      "cpu",
      "memory",
      "uptime",
    ]);
    expect(rows[1]?.item).toMatchObject({ kind: "container", name: "shop-db-1", project: "shop" });
    expect(rows[1]?.markable).toBe(true);
    expect(rows[0]?.group).toEqual([`container:${DB_ID}`, `container:${WEB_ID}`]);
    const link = (rows[2]?.el as unknown as FakeNode | undefined)?.querySelector("a");
    expect(link?.attributes).toMatchObject({ href: "http://localhost:8080/", "data-port": "8080" });
    const dot = (rows[1]?.el as unknown as FakeNode | undefined)?.children[0];
    expect(dot?.attributes["aria-label"]).toBe("running, healthy");
    expect(
      texts(renderContainers(doc, containers, prefs(), new Set(["project:shop"])).rows),
    ).toHaveLength(3);
    expect(texts(renderContainers(doc, containers, prefs("is:stopped"), new Set()).rows)).toEqual([
      "Other containers not running",
      "scratch alpine:3.20 – – – – Exited 2 days ago",
    ]);
    expect(texts(renderContainers(doc, containers, prefs("zzz"), new Set()).rows)).toEqual([
      "Nothing matches “zzz”. Esc clears the search.",
    ]);
    expect(
      texts(
        renderContainers(doc, { ...containers, containers: [], all: false }, prefs(), new Set())
          .rows,
      ),
    ).toEqual(["No running containers. a shows the stopped ones too."]);
  });

  it("show Compose projects with their services, images with a size bar, and networks", () => {
    const compose = {
      projects: parseProjects(PROJECTS),
      containers: parseContainers(PS).filter((c) => c.project),
    };
    const projects = texts(renderCompose(doc, compose, prefs(), new Set()).rows);
    expect(projects[0]).toBe("old-demo 4 exited, 1 running ~/demo/compose.yaml");
    expect(projects.slice(1).map((t) => t.split(" ")[0])).toEqual(["shop", "db", "web"]);
    const images = renderImages(doc, { images: parseImages(IMAGES) }, prefs("", "size", true)).rows;
    expect(texts(images)).toEqual([
      expect.stringMatching(
        /^ghcr\.io\/acme\/api@sha256:4f53cda18c2b… e45cdcfd2c0e 1\.2GB 2026-10-30/,
      ),
      "postgres:17 9431865c385c 438MB 2026-10-20 13:38:33 1 container",
      "<none> 0e4a9e06ad09 394MB 2026-10-31 09:29:36 unused",
    ]);
    const fill = (images[1]?.el as unknown as FakeNode | undefined)?.querySelector("span.fill");
    expect(fill?.style.width).toBe("37%");
    expect(texts(renderNetworks(doc, { networks: parseNetworks(NETWORKS) }, prefs()).rows)).toEqual(
      [
        "bridge bridge local built in",
        "backplane bridge local internal",
        "shop_default bridge local shop",
      ],
    );
  });

  it("fill a row's metric cells with sparklines from the stats stream", () => {
    const history = createHistory({ spacing: () => 1000 });
    let now = 0;
    for (const raw of STATS_STREAM) {
      const sample = parseStatsLine(raw);
      if (sample) history.feed(sample, now);
      else now += 1000;
    }
    const cells = {
      cpu: doc.createElement("span"),
      mem: doc.createElement("span"),
      net: doc.createElement("span"),
    };
    fillMetrics(doc, cells, history.snapshot(DB_ID));
    const cpu = cells.cpu as unknown as FakeNode;
    expect(cpu.textContent.trim()).toBe("50%");
    expect(cpu.children[0]?.attributes).toMatchObject({
      class: "spark cpu",
      "aria-label": "CPU 50%",
    });
    expect(cpu.children[0]?.children.map((c) => c.tag)).toEqual(["polygon", "polyline"]);
    expect((cells.mem as unknown as FakeNode).textContent.trim()).toBe("64MiB");
    expect((cells.net as unknown as FakeNode).textContent.trim()).toBe("0 B/s");
  });
});

/** `docker ps` lines for projects of one, two and three containers and two no project started. */
const GROUPS = [
  ["blog-app-1", "blog", "app", "running"],
  ["mail-imap-1", "mail", "imap", "exited"],
  ["mail-smtp-1", "mail", "smtp", "running"],
  ["shop-api-1", "shop", "api", "running"],
  ["shop-db-1", "shop", "db", "running"],
  ["shop-web-1", "shop", "web", "running"],
  ["cron", "", "", "exited"],
  ["proxy", "", "", "running"],
]
  .map(([names = "", project, service, state]) =>
    JSON.stringify({
      id: `${names.replace(/-/g, "")}0000`,
      names,
      image: "alpine:3.20",
      state,
      status: state === "running" ? "Up 1 hour" : "Exited (0) 1 hour ago",
      ports: "",
      created: "2026-11-01 10:00:00 +0900 KST",
      command: '"sh"',
      project,
      service,
    }),
  )
  .join("\n");

describe("the containers' groups", () => {
  const model = { containers: parseContainers(GROUPS), stats: new Map(), all: true };
  /** A heading's whole text, a container row's name cell. */
  const lines = (rows: Array<{ el: unknown; item?: { kind: string } }>) =>
    rows.map((r) => {
      const el = r.el as FakeNode;
      const cell = r.item?.kind === "container" ? el.querySelector("span.name") : el;
      return (cell?.textContent ?? "").replace(/\s+/g, " ").trim();
    });

  it("a one-container project is one row", () => {
    const { rows } = renderContainers(doc, model, prefs(), new Set());
    expect(lines(rows)).toEqual([
      "blog blog-app-1",
      "mail 1 of 2 running",
      "imap",
      "smtp",
      "shop all 3 running",
      "api",
      "db",
      "web",
      "Other containers 1 of 2 running",
      "cron",
      "proxy",
    ]);
    // The row is the container's: no heading, no fold, marked and acted on as any container.
    expect(rows[0]).toMatchObject({ level: 1, markable: true, key: "container:blogapp10000" });
    expect(rows[0]?.fold).toBeUndefined();
    expect(rows[0]?.item).toMatchObject({ kind: "container", name: "blog-app-1", project: "blog" });
    const cell = (rows[0]?.el as unknown as FakeNode | undefined)?.querySelector("span.name");
    const parts = cell?.children.filter((c) => c.tag !== "#text").map((c) => c.className);
    expect(parts).toEqual(["project", "muted"]);
    // The search finds it by its project.
    expect(lines(renderContainers(doc, model, prefs("project:blog"), new Set()).rows)).toEqual([
      "blog blog-app-1",
    ]);
    // It opens, shows its logs, stops and marks.
    const { view, acts, cursor } = surface();
    view.show("containers", hints("containers"));
    view.list("containers", model);
    cursor()?.focus();
    expect(view.selection()).toMatchObject({ kind: "container", name: "blog-app-1" });
    for (const [key, act] of [
      ["Enter", "inspect"],
      ["l", "logs"],
      ["x", "stop"],
    ]) {
      cursor()?.key(key ?? "");
      expect(acts.at(-1), key).toEqual([act]);
    }
    cursor()?.key(" ");
    expect(view.marked()).toMatchObject([{ kind: "container", name: "blog-app-1" }]);
  });

  it("group headings count running containers in words", () => {
    expect(
      [
        [2, 3],
        [0, 2],
        [3, 3],
        [1, 1],
        [0, 1],
      ].map(([running = 0, total = 0]) => groupWords(running, total)),
    ).toEqual(["2 of 3 running", "none of 2 running", "all 3 running", "running", "not running"]);
    // Words, not a badge: the heading's count is plain muted text.
    const { rows } = renderContainers(doc, model, prefs(), new Set());
    const count = (rows[1]?.el as unknown as FakeNode | undefined)?.children.at(-1);
    expect(count?.className).toBe("tally");
    // The cells of a second-level row line up with their headings: the indent is the name's alone.
    const css = readFileSync(join(import.meta.dirname, "../ui/list.css"), "utf8");
    const rule = (selector: string) => {
      const at = css.indexOf(`${selector} {`);
      return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
    };
    expect(rule('.row.container[aria-level="2"]')).toContain("padding-left: var(--desk-space-3)");
    expect(rule('.row.container[aria-level="2"] > .name')).toContain(
      "padding-left: var(--desk-space-4)",
    );
    expect(rule(".row")).toContain("padding: 0 var(--desk-space-3)");
  });
});

describe("the overview's cards", () => {
  const model = overviewModel({
    containers: parseContainers(PS),
    projects: parseProjects(PROJECTS),
    images: parseImages(IMAGES),
    volumes: parseVolumes(VOLUMES),
    networks: parseNetworks(NETWORKS),
    disk: parseDiskUse(DISK),
    version: parseVersion(VERSION),
  });

  it("make every line that leads somewhere a row of one cursor", () => {
    const { rows, nodes } = renderOverview(doc, model);
    const cards = (nodes[0] as unknown as FakeNode).all("section").map((s) => s.className);
    expect(cards).toEqual([
      "card desk-card engine",
      "card desk-card containers",
      "card desk-card stacks",
      "card desk-card busiest",
      "card desk-card disk",
      "card desk-card objects",
    ]);
    const goes = rows.flatMap((r) =>
      r.item?.kind === "goto" ? [`${r.item.list} ${r.item.query}`.trim()] : [],
    );
    expect(goes.slice(0, 7)).toEqual([
      "@refresh",
      "@switchContext",
      "containers is:running",
      "containers is:unhealthy",
      "containers is:paused",
      "containers is:stopped",
      "containers project:old-demo",
    ]);
    expect(goes).toContain("@pruneSystem");
    expect(goes).toContain("images is:dangling");
    expect(texts(rows.slice(2, 6))).toEqual([
      "2 Running",
      "0 Unhealthy",
      "0 Paused or restarting",
      "1 Stopped",
    ]);
  });

  it("say what is wrong with the engine, with a way to try again", () => {
    const down = overviewModel({ problem: "Docker is not running: start Docker Desktop." });
    const { nodes, rows } = renderOverview(doc, down);
    const root = nodes[0] as unknown as FakeNode;
    expect(root.all("section")).toHaveLength(1);
    const panel = root.querySelector("div.desk-error-panel");
    expect(panel?.attributes.role).toBe("alert");
    expect(panel?.querySelector("p.desk-error-title")?.textContent.trim()).toBe(
      "Docker is not running",
    );
    expect(panel?.querySelector("p.desk-error-fix")?.textContent.trim()).toBe(
      "Start Docker Desktop.",
    );
    expect(root.querySelector("button")?.attributes["data-act"]).toBe("refresh");
    expect(texts(rows)[0]).toBe("Not reachable");
  });
});

describe("the tree's cursor and marks", () => {
  it("keeps the cursor on its row across draws, marks rows and a stack's rows at once", () => {
    const root = doc.createElement("div");
    const tree = createTree(doc, root);
    const draw = () => tree.set(renderContainers(doc, containers, prefs(), tree.folded).rows);
    draw();
    tree.move("next");
    tree.mark();
    expect(tree.marked().map((i) => (i.kind === "container" ? i.name : ""))).toEqual(["shop-db-1"]);
    tree.move("first");
    tree.mark();
    expect(tree.marked()).toHaveLength(2);
    tree.move("first");
    tree.mark();
    expect(tree.marked()).toHaveLength(0);
    tree.markAll();
    expect(tree.marked()).toHaveLength(3);
    draw();
    expect(tree.marked()).toHaveLength(3);
    tree.moveTo(4);
    expect(tree.selection()).toMatchObject({ name: "scratch" });
    expect(tree.fold(false)).toBe(false);
    expect(tree.selection()).toMatchObject({ kind: "section", section: "standalone" });
    expect(tree.fold(false)).toBe(true);
    draw();
    expect(texts(tree.rows()).at(-1)).toBe("Other containers not running");
    expect(tree.rows().at(-1)?.el.getAttribute("aria-expanded")).toBe("false");
    expect(tree.clearMarks()).toBe(true);
  });

  it("shows JSON with deep levels folded until opened, and files as a drop target", () => {
    const folded = new Set<string>();
    const json = { Id: "abc", State: { Health: { Status: "healthy" } }, Args: [1, true, null] };
    expect(texts(renderJson(doc, json, folded))).toEqual([
      "{3}",
      'Id "abc"',
      "State {1}",
      "Health {1}",
      "Args [3]",
      "0 1",
      "1 true",
      "2 null",
    ]);
    folded.add("+$/State/Health");
    expect(texts(renderJson(doc, json, folded))).toContain('Status "healthy"');
    const files = renderFiles(
      doc,
      { path: "/etc", entries: [], problem: "", loading: false },
      DB_ID,
    );
    const list = (files.nodes?.[1] ?? null) as unknown as FakeNode;
    expect(list.attributes).toMatchObject({
      "data-drop": "files",
      "data-container": DB_ID,
      "data-path": "/etc",
    });
    expect(texts(files.rows)).toEqual([
      ".. the folder above",
      "This folder is empty. Y copies a file of this computer into it.",
    ]);
  });

  it("says the way to a folder, each one over it a press away", () => {
    const steps = (path: string) => {
      const way = crumbs(doc, path) as unknown as FakeNode;
      return way.children.map((li) => {
        const step = li.children[0] as FakeNode;
        return [step.textContent, step.attributes["data-path"] ?? step.attributes["aria-current"]];
      });
    };
    expect(steps("/")).toEqual([["/", "page"]]);
    expect(steps("/etc/nginx/사이트 설정")).toEqual([
      ["/", "/"],
      ["etc", "/etc"],
      ["nginx", "/etc/nginx"],
      ["사이트 설정", "page"],
    ]);
  });
});
