// @vitest-environment jsdom
// "Get more apps" on the launcher's page (ui/index.html, ui/view.js, ui/launcher.js) over a fake
// desk: its tiles come from desk.apps.official only, a press opens Settings › Market at the app or
// the group and keeps nothing in Recent, the arrows walk it, and a desk without the command keeps
// its two parts and Browse.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createLauncher } from "../ui/launcher.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const appInfo = (id: string, name: string) => ({
  id,
  status: "ready",
  enabled: true,
  manifest: { id, name, kind: "ui", surfaces: [{ id: "main", placement: "center" }] },
});
const official = (name: string, group?: string, installed = false) => ({
  id: `endue.${name.toLowerCase().replace(/ /g, "-")}`,
  name,
  icon: "layers",
  groups: group ? [group] : [],
  installed,
});
/** Docker and Database (a group) and Solar system to get, and Docker Studio unless installed. */
const answer = (studio: boolean) => ({
  apps: [
    official("Docker", "dev-tools"),
    official("Docker Studio", "dev-tools", studio),
    official("Database", "dev-tools"),
    { ...official("Solar system"), id: "endue.astronomy", icon: "moon" },
  ],
  groups: [
    {
      id: "dev-tools",
      name: "Developer tools",
      apps: ["endue.docker", "endue.docker-studio", "endue.database"],
    },
  ],
});

function mount(
  options: {
    said?: unknown;
    fails?: boolean;
    language?: "en" | "ko";
    studio?: boolean;
    refuses?: boolean;
  } = {},
) {
  const { fails = false, language = "en", studio = false, refuses = false } = options;
  const said = "said" in options ? options.said : answer(studio);
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  const t = sayIn(language);
  const calls: Array<[string, unknown]> = [];
  const ran: Array<[string, unknown]> = [];
  let visible = false;
  let app: ReturnType<typeof createLauncher> | undefined;
  const view = createView(
    document,
    {
      type: (text) => app?.type(text),
      move: (step) => app?.move(step),
      launch: (id) => void app?.launch(id),
      close: () => app?.close(),
    },
    t,
  );
  label(document, t);
  view.status("");
  view.columns = () => 3;
  const apps = [
    appInfo("endue.terminal", "Terminal"),
    appInfo("endue.browser", "Browser"),
    appInfo("endue.notes", "Notes"),
    ...(studio ? [appInfo("endue.docker-studio", "Docker Studio")] : []),
  ];
  app = createLauncher(
    {
      call: async (method: string, params: object) => {
        calls.push([method, params]);
        if (method === "app.list") return { apps };
        if (method === "store.get") return { value: [] };
        return {};
      },
      run: async (command, args) => {
        ran.push([command, args]);
        if (refuses) throw new Error("The settings window is unavailable.");
      },
      official: async () => {
        if (fails) throw new Error("unknown command desk.apps.official");
        return said;
      },
      language: () => language,
      show: () => {
        visible = true;
      },
      hide: () => {
        visible = false;
      },
      t,
    },
    view,
  );
  const names = (id: string) =>
    [...document.querySelectorAll(`#${id} .tile .name`)].map((n) => n.textContent);
  const ids = (id: string) =>
    [...document.querySelectorAll(`#${id} .tile`)].map((n) => (n as HTMLElement).dataset.app);
  const selected = () =>
    [...document.querySelectorAll('.tile[aria-selected="true"]')].map(
      (tile) => (tile as HTMLElement).dataset.app,
    );
  const key = (name: string) =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  const press = (id: string) =>
    (document.querySelector(`[data-app="${id}"]`) as HTMLElement).click();
  return { app, calls, ran, names, ids, selected, key, press, t, visible: () => visible };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const type = (text: string) => {
  const find = document.getElementById("find") as HTMLInputElement;
  find.value = text;
  find.dispatchEvent(new Event("input"));
};

describe("the launcher's Get more apps", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = "";
  });

  it("stands last: the group, then the apps in no group with a tile, then Browse", async () => {
    const { app, ids, names, t } = mount({ studio: true });
    await app.toggle();
    expect(names("all")).toEqual(["Browser", "Notes", "Terminal", "Docker Studio"]);
    expect(document.getElementById("get-group")?.hidden).toBe(false);
    expect(document.getElementById("get-title")?.textContent).toBe(t("get"));
    expect(ids("get")).toEqual(["group:dev-tools", "endue.astronomy", "market"]);
    expect(names("get")).toEqual(["Developer tools", "Solar system", t("get.browse")]);
    const group = document.querySelector('[data-app="group:dev-tools"]');
    expect(group?.querySelector(".count")?.textContent).toBe(t("get.count", { count: 2 }));
    expect(group?.textContent).toContain("2 apps");
    // Docker Studio is installed: its tile stands where it does today, and not here.
    expect(ids("get")).not.toContain("endue.docker-studio");
  });

  it("opens an official app's detail and a group's row from their tiles", async () => {
    const { app, calls, ran, press, visible } = mount();
    await app.toggle();
    press("endue.astronomy");
    await settle();
    expect(ran).toEqual([["desk.market.get", { app: "endue.astronomy" }]]);
    expect(visible()).toBe(false);
    await app.toggle();
    press("group:dev-tools");
    await settle();
    expect(ran.at(-1)).toEqual(["desk.market.get", { group: "dev-tools" }]);
    expect(visible()).toBe(false);
    // Nothing was opened: Recent is as it was.
    expect(calls.some(([method]) => method === "store.set")).toBe(false);
    await app.toggle();
    expect(document.getElementById("recent-group")?.hidden).toBe(true);
  });

  it("browses the market", async () => {
    const { app, ran, press, visible } = mount();
    await app.toggle();
    press("market");
    await settle();
    expect(ran).toEqual([["desk.market.open", {}]]);
    expect(visible()).toBe(false);
  });

  it("says on the desk when Settings › Market did not open", async () => {
    const { app, calls, press, t } = mount({ refuses: true });
    await app.toggle();
    press("endue.astronomy");
    await settle();
    await settle();
    expect(calls.find(([method]) => method === "ui.notify")?.[1]).toEqual({
      title: t("notify.get"),
      body: "The settings window is unavailable.",
      level: "error",
      scope: { permission: "ui:notify" },
    });
  });

  it("keeps working on a desk that answers no official list", async () => {
    for (const options of [{ fails: true }, { said: {} }]) {
      const { app, ids, names, ran, press, t } = mount(options);
      await app.toggle();
      expect(names("all")).toEqual(["Browser", "Notes", "Terminal"]);
      expect(ids("get")).toEqual(["market"]);
      expect(document.getElementById("failed")?.hidden).toBe(true);
      expect(document.getElementById("status")?.textContent).toBe(t("hint"));
      type("dock");
      expect(names("all")).toEqual([]);
      type("");
      press("endue.notes");
      await settle();
      expect(ran).toEqual([["desk.apps.open", { app: "endue.notes" }]]);
    }
  });

  it("finds an official app that is not installed by what is typed, after the installed ones", async () => {
    const { app, ids, t } = mount({ studio: true });
    await app.toggle();
    type("dock");
    expect(ids("all")).toEqual(["endue.docker-studio", "endue.docker"]);
    expect(document.getElementById("get-group")?.hidden).toBe(true);
    expect(document.getElementById("more")?.hidden).toBe(true);
    const docker = document.querySelector('#all [data-app="endue.docker"]');
    expect(docker?.getAttribute("aria-label")).toBe(t("get.label", { name: "Docker" }));
    // Enter on a found app to get opens its detail; the line about apps without a tile is unmoved.
    const other = mount();
    await other.app.toggle();
    type("datab");
    expect(other.selected()).toEqual(["endue.database"]);
    other.key("Enter");
    await settle();
    expect(other.ran).toEqual([["desk.market.get", { app: "endue.database" }]]);
    expect(other.calls.some(([method]) => method === "store.set")).toBe(false);
  });

  it("says a get tile in words", async () => {
    const en = mount();
    await en.app.toggle();
    type("studio");
    const tile = document.querySelector('[data-app="endue.docker-studio"]');
    expect(tile?.getAttribute("aria-label")).toBe("Docker Studio, get");
    // That it is to download is the set's icon at its mark's corner, hidden beside the words.
    const mark = tile?.querySelector(".desk-app-mark");
    expect(mark?.querySelector(".to-get desk-icon")?.getAttribute("name")).toBe("download");
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    const group = document.querySelector('[data-app="group:dev-tools"]');
    expect(group).toBeNull();
    type("");
    expect(document.querySelector('[data-app="group:dev-tools"]')?.getAttribute("aria-label")).toBe(
      "Developer tools, 3 apps, get",
    );

    const ko = mount({ language: "ko" });
    await ko.app.toggle();
    expect(document.getElementById("get-title")?.textContent).toBe(ko.t("get"));
    const group2 = document.querySelector('[data-app="group:dev-tools"]');
    expect(group2?.getAttribute("aria-label")).toBe(
      ko.t("get.group", { name: "Developer tools", count: 3 }),
    );
    expect(group2?.getAttribute("aria-label")).not.toBe("Developer tools, 3 apps, get");
    expect(ko.names("get").at(-1)).toBe(ko.t("get.browse"));
    type("studio");
    expect(
      document.querySelector('[data-app="endue.docker-studio"]')?.getAttribute("aria-label"),
    ).toBe(ko.t("get.label", { name: "Docker Studio" }));
  });

  it("walks the get part with the arrows, and Enter opens the detail", async () => {
    const { app, key, ran, selected, visible } = mount();
    await app.toggle();
    expect(selected()).toEqual(["endue.browser"]);
    key("ArrowDown");
    expect(selected()).toEqual(["group:dev-tools"]);
    key("ArrowRight");
    expect(selected()).toEqual(["endue.astronomy"]);
    key("ArrowRight");
    expect(selected()).toEqual(["market"]);
    key("ArrowUp");
    expect(selected()).toEqual(["endue.terminal"]);
    key("ArrowDown");
    key("ArrowLeft");
    key("ArrowLeft");
    expect(selected()).toEqual(["group:dev-tools"]);
    key("Enter");
    await settle();
    expect(ran).toEqual([["desk.market.get", { group: "dev-tools" }]]);
    expect(visible()).toBe(false);
    await app.toggle();
    key("Escape");
    expect(visible()).toBe(false);
    await app.toggle();
    document.getElementById("launcher")?.click();
    expect(visible()).toBe(false);
  });
});
