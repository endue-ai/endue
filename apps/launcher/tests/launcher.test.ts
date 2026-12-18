// @vitest-environment jsdom
// The launcher on its page (ui/index.html, ui/view.js, ui/launcher.js) over a fake desk: it shows
// on its command, lists Recent then All, filters, moves with the arrows, opens with Enter or a
// press, and goes away with Escape or a press on the ground.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createLauncher } from "../ui/launcher.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const appInfo = (id: string, name: string, more: Record<string, unknown> = {}) => {
  const { icon, ...rest } = more;
  return {
    id,
    status: "ready",
    enabled: true,
    manifest: {
      id,
      name,
      kind: "ui",
      ...(icon ? { icon } : {}),
      surfaces: [{ id: "main", placement: "center" }],
    },
    ...rest,
  };
};

function mount(
  kept: unknown = ["endue.notes"],
  listed = true,
  opens = true,
  named?: Array<{ id: string; name: string }>,
) {
  const answers = { listed, opens };
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  const calls: Array<[string, any]> = [];
  const ran: Array<[string, any]> = [];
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
    say,
    // The desk's set, as far as these tests go.
    (name: string) => name === "terminal",
  );
  label(document, say);
  view.status("");
  // jsdom lays nothing out: three tiles a row.
  view.columns = () => 3;
  app = createLauncher(
    {
      call: async (method: string, params: object) => {
        calls.push([method, params]);
        if (method === "app.list") {
          if (!answers.listed) throw new Error("permission_denied");
          return {
            apps: [
              appInfo("endue.terminal", "Terminal", { icon: "terminal" }),
              appInfo("endue.browser", "Browser", { enabled: false }),
              appInfo("endue.notes", "Notes"),
              appInfo("endue.git", "Git", { status: "failed", error: "entry is missing" }),
              appInfo("endue.calendar", "Calendar", { icon: "no-such-icon" }),
            ],
          };
        }
        if (method === "store.get") return { value: kept };
        return {};
      },
      run: async (command, args) => {
        ran.push([command, args]);
        if (!answers.opens) throw new Error("The app's entry did not load.");
      },
      ...(named ? { names: async () => ({ apps: named }) } : {}),
      show: () => {
        visible = true;
      },
      hide: () => {
        visible = false;
      },
      t: say,
    },
    view,
  );
  const names = (id: string) =>
    [...document.querySelectorAll(`#${id} .tile .name`)].map((n) => n.textContent);
  const selected = () =>
    [...document.querySelectorAll('.tile[aria-selected="true"]')].map(
      (t) => (t as HTMLElement).dataset.app,
    );
  const key = (name: string) =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  return { app, answers, calls, ran, names, selected, key, visible: () => visible };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the launcher", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = "";
  });

  it("shows on its command with Recent first, then every app by name, the field focused", async () => {
    const { app, names, selected, visible } = mount();
    expect(visible()).toBe(false);
    await app.toggle();
    expect(visible()).toBe(true);
    expect(names("recent")).toEqual(["Notes"]);
    // In parts by what the apps are for, each part titled.
    expect(names("all")).toEqual(["Browser", "Calendar", "Notes", "Git", "Terminal"]);
    expect([...document.querySelectorAll("#all .part h3")].map((h) => h.textContent)).toEqual([
      say("part.daily"),
      say("part.dev"),
    ]);
    expect(document.querySelector("#all .part")?.getAttribute("role")).toBe("group");
    expect(selected()).toEqual(["endue.notes"]);
    expect(document.activeElement?.id).toBe("find");
    // The same command puts it away.
    await app.toggle();
    expect(visible()).toBe(false);
  });

  it("names a tile as its app's window, and finds it by the manifest's name too", async () => {
    const { app, names } = mount([], true, true, [
      { id: "endue.notes", name: "메모" },
      { id: "endue.browser", name: "브라우저" },
    ]);
    await app.toggle();
    expect(names("all")).toContain("메모");
    const find = document.getElementById("find") as HTMLInputElement;
    find.value = "notes";
    find.dispatchEvent(new Event("input"));
    expect(names("all")).toEqual(["메모"]);
    // Found apps are one list with no part titles.
    expect(document.querySelector("#all .part h3")).toBeNull();
  });

  it("a tile shows its app's icon, and its letters when it names none", async () => {
    const { app } = mount();
    await app.toggle();
    const face = (id: string) => document.querySelector(`#all .tile[data-app="${id}"] .face`);
    const icon = face("endue.terminal")?.querySelector("desk-icon");
    expect(icon?.getAttribute("name")).toBe("terminal");
    expect(icon?.getAttribute("size")).toBe("20");
    expect(face("endue.terminal")?.textContent).toBe("");
    expect(face("endue.notes")?.textContent).toBe("N");
    // A name the desk's set lacks is no icon: the letters tell such apps apart.
    expect(face("endue.calendar")?.textContent).toBe("C");
    expect(face("endue.calendar")?.querySelector("desk-icon")).toBeNull();
    expect(face("endue.terminal")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("filters as the person types, and says when no app has that name", async () => {
    const { app, names, selected } = mount();
    await app.toggle();
    const find = document.getElementById("find") as HTMLInputElement;
    find.value = "cal";
    find.dispatchEvent(new Event("input"));
    expect(document.getElementById("recent-group")?.hidden).toBe(true);
    expect(names("all")).toEqual(["Calendar"]);
    expect(selected()).toEqual(["endue.calendar"]);
    find.value = "zzz";
    find.dispatchEvent(new Event("input"));
    expect(document.getElementById("none")?.hidden).toBe(false);
  });

  it("moves with the arrows and opens the selected app on Enter, remembering it", async () => {
    const { app, calls, ran, key, selected, visible } = mount([]);
    await app.toggle();
    expect(selected()).toEqual(["endue.browser"]);
    key("ArrowRight");
    expect(selected()).toEqual(["endue.calendar"]);
    key("ArrowDown");
    expect(selected()).toEqual(["endue.terminal"]);
    key("Enter");
    await settle();
    expect(ran).toEqual([["desk.apps.open", { app: "endue.terminal" }]]);
    expect(visible()).toBe(false);
    expect(calls.at(-1)).toEqual(["store.set", { key: "recent", value: ["endue.terminal"] }]);
  });

  it("opens an app that is off on a press, and says why a failed one cannot open", async () => {
    const { app, ran, visible } = mount();
    await app.toggle();
    (document.querySelector('#all [data-app="endue.git"]') as HTMLElement).click();
    await settle();
    expect(ran).toEqual([]);
    expect(visible()).toBe(true);
    expect(document.getElementById("status")?.textContent).toBe(
      say("status.cannot", { name: "Git", reason: "entry is missing" }),
    );
    (document.querySelector('#all [data-app="endue.browser"]') as HTMLElement).click();
    await settle();
    expect(ran).toEqual([["desk.apps.open", { app: "endue.browser" }]]);
  });

  it("a reopened launcher says its hint again, not the last failure", async () => {
    const { app, key } = mount();
    await app.toggle();
    (document.querySelector('#all [data-app="endue.git"]') as HTMLElement).click();
    await settle();
    expect(document.getElementById("status")?.textContent).toContain(
      say("status.cannot", { name: "Git", reason: "entry is missing" }),
    );
    key("Escape");
    await app.toggle();
    expect(document.getElementById("status")?.textContent).toBe(say("hint"));
  });

  it("goes away on Escape and on a press on the ground, not on a press on the field", async () => {
    const { app, key, visible } = mount();
    await app.toggle();
    document.getElementById("find")?.click();
    expect(visible()).toBe(true);
    key("Escape");
    expect(visible()).toBe(false);
    await app.toggle();
    document.getElementById("launcher")?.click();
    expect(visible()).toBe(false);
  });

  it("still shows when the apps cannot be listed, says why, and Try again lists them", async () => {
    const { app, answers, names, visible } = mount([], false);
    await app.toggle();
    expect(visible()).toBe(true);
    expect(names("all")).toEqual([]);
    const failed = document.getElementById("failed") as HTMLElement;
    expect(failed.hidden).toBe(false);
    expect(failed.textContent).toContain(say("failed.list", { reason: "permission_denied" }));
    answers.listed = true;
    // Enter on Try again is Try again's, not the (absent) selected tile's.
    const retry = document.getElementById("retry") as HTMLButtonElement;
    retry.focus();
    retry.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(names("all")).toEqual([]);
    retry.click();
    await settle();
    expect(names("all")).toEqual(["Browser", "Calendar", "Notes", "Git", "Terminal"]);
    expect(failed.hidden).toBe(true);
    expect(visible()).toBe(true);
  });

  it("an app that does not open is said on the desk, with why (SH-05)", async () => {
    const { app, calls } = mount([], true, false);
    await app.toggle();
    (document.querySelector('#all [data-app="endue.notes"]') as HTMLElement).click();
    await settle();
    await settle();
    expect(calls.find(([method]) => method === "ui.notify")?.[1]).toEqual({
      title: say("notify.title", { name: "Notes" }),
      body: say("notify.body", { reason: "The app's entry did not load" }),
      level: "error",
      scope: { permission: "ui:notify" },
    });
  });

  it("the field is a combobox that names the selected option; a failed app says why in text", async () => {
    const { app, key } = mount([]);
    await app.toggle();
    const find = document.getElementById("find") as HTMLElement;
    expect(find.getAttribute("role")).toBe("combobox");
    expect(document.getElementById("all")?.getAttribute("role")).toBe("listbox");
    expect(find.getAttribute("aria-activedescendant")).toBe("all-endue.browser");
    key("ArrowRight");
    const chosen = document.getElementById(find.getAttribute("aria-activedescendant") ?? "");
    expect(chosen?.getAttribute("role")).toBe("option");
    expect(chosen?.dataset.app).toBe("endue.calendar");
    const git = document.querySelector('#all [data-app="endue.git"]') as HTMLElement;
    expect(git.querySelector(".reason")?.textContent).toBe(
      say("tile.cannot", { reason: "entry is missing" }),
    );
    expect(git.title).toBe("");
  });
});
