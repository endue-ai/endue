// A window's icon (ADR 0273): an app names its own in its manifest, one of the desk's line icons,
// and the page reports each view's as path data for the canvas map.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AppInfo, AppManifest } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { appIcon, appIconsFrom, viewIcon } from "./app-icons";
import { iconPath } from "./icons";
import { Store, sampleState } from "./state";
import { viewIcons } from "./view-icons";

const APPS = join(__dirname, "../../../../apps");

/** The built-in apps, as the runtime lists them. */
function builtIn(): AppInfo[] {
  return readdirSync(APPS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      try {
        const manifest: AppManifest = JSON.parse(
          readFileSync(join(APPS, d.name, "app.json"), "utf8"),
        );
        return [{ id: manifest.id, manifest } as AppInfo];
      } catch {
        return [];
      }
    });
}

/** Those whose surfaces open in a window: not the overlays. */
const windowed = (apps: AppInfo[]) =>
  apps
    .filter((app) =>
      (app.manifest?.surfaces ?? []).some((s) => s.placement && s.placement !== "overlay"),
    )
    .map((app) => app.id);

const app = (id: string, icon?: string) =>
  ({ id, manifest: { id, version: "0.1.0", kind: "ui", ...(icon ? { icon } : {}) } }) as AppInfo;

describe("a window's icon", () => {
  afterEach(() => appIconsFrom(() => []));

  it("is the icon its manifest names", () => {
    // Before the apps are listed there is nothing to read.
    expect(appIcon("example.sheets")).toBe("box");
    appIconsFrom(() => [
      app("example.sheets", "table"),
      app("example.plain"),
      app("example.later", "no-such-icon"),
    ]);
    expect(appIcon("example.sheets")).toBe("table");
    expect(appIcon("example.plain"), "an app that names none").toBe("box");
    expect(appIcon("example.later"), "a name the set lacks").toBe("box");
    expect(appIcon("example.gone"), "an app it does not know").toBe("box");
  });

  it("every built-in app that opens a window names an icon of the set", () => {
    const all = builtIn();
    appIconsFrom(() => all);
    const ids = windowed(all);
    expect(ids).toContain("endue.terminal");
    for (const id of ids) expect(appIcon(id), id).not.toBe("box");
  });

  it("is the shell's own view's, as its title bar shows it", () => {
    appIconsFrom(builtIn);
    expect(viewIcon("app:endue.git")).toBe("branch");
    expect(viewIcon("calendar")).toBe("calendar");
    expect(viewIcon("launcher")).toBe("plus");
    expect(viewIcon("agent:a1")).toBe("user");
    expect(viewIcon("file:notes.md")).toBe("file");
    expect(viewIcon("recent:x")).toBe("sparkle");
  });

  it("is reported for every view of the desktop in front, by view as the window manager resolves it", () => {
    appIconsFrom(builtIn);
    const store = new Store(sampleState("en", 0));
    const s = store.get();
    const mail = { id: "endue.mail", app: "endue.mail", panes: null };
    const split = {
      id: "window-2",
      panes: {
        id: "s",
        kind: "split",
        dir: "row",
        ratio: 0.5,
        a: { id: "p1", kind: "view", view: "keys" },
        b: { id: "p2", kind: "view", view: "app:endue.git" },
      },
    };
    const elsewhere = { id: "endue.chat", app: "endue.chat", panes: null };
    store.set({
      adopted: [{ id: "endue.mail", title: "Mail" }],
      wm: { ...s.wm, here: "1", windows: { "1": [mail, split], "2": [elsewhere] } } as never,
    });
    expect(viewIcons(store)).toEqual({
      "app:endue.mail": iconPath("mail"),
      keys: iconPath("settings"),
      "app:endue.git": iconPath("branch"),
    });
  });
});
