// ?installed=1 on the desk page (ADR 0930): the apps Settings › Apps manages, from every origin. The
// desk's own apps and the Apps list come with endue; Notes is an official app the release carried;
// Clock came from a signed market, which offers 1.1.0 and keeps 0.9.0 to go back to; Weather came
// from it too, and its 2.1.0 asks to reach a new host; both updates say what changed (ADR 0933).
// Timer is one Eris made; the hello page runs from a folder and is held off by safe mode. market.list,
// perm.list, app.install, app.go_back, app.set_updates and app.remove answer over that, and change
// what app.list says next, as the core does. Never shipped.
import type { AppInfo, AppManifest, MarketListing, StubHandlers } from "@endue-ai/bridge";
import type { BrowserCore } from "../../src/bridge/core";

const SIGNED = "https://apps.market.test/index.json";
const DAY = "2027-01-02T12:00:00Z";
const LATER = "2027-01-09T12:00:00Z";

const ui = (id: string, name: string, version: string, title = name): AppManifest => ({
  id,
  name,
  version,
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title, placement: "center" }],
});

/** The apps the page adds, beside the desk's own and the Apps list. */
export const INSTALLED_MANIFESTS: AppManifest[] = [
  ui("market.clock", "Clock", "1.0.0"),
  ui("market.weather", "Weather", "2.0.0"),
  ui("local.timer", "Timer", "0.1.0", "Focus timer"),
  ui("example.hello-ui", "Hello", "0.1.0"),
];

const ORIGINS: Record<string, Pick<AppInfo, "origin" | "installed" | "folder">> = {
  "endue.notes": { origin: "official", installed: { at: DAY, why: "release" } },
  "market.clock": { origin: "market", installed: { at: DAY, why: "person" } },
  "market.weather": { origin: "market", installed: { at: DAY, why: "person" } },
  "local.timer": { origin: "made", installed: { at: LATER } },
  "example.hello-ui": { origin: "developer", folder: "/Users/dev/apps/hello" },
};

/** Says where each app came from: the desk's own are the installer's (base). */
export function markOrigins(apps: AppInfo[]): void {
  for (const app of apps) {
    Object.assign(app, ORIGINS[app.id] ?? { origin: "base" });
    if (app.id === "example.hello-ui") Object.assign(app, { enabled: false, heldOff: "safe-mode" });
  }
}

export function installedHandlers(core: () => BrowserCore): StubHandlers {
  const clock: MarketListing = {
    market: SIGNED,
    entry: {
      id: "market.clock",
      kind: "app",
      name: "Clock",
      version: "1.1.0",
      publisher: "Clockmakers",
      license: "MIT",
      url: "https://apps.market.test/clock-1.1.0.desk-app",
      sha256: "c".repeat(64),
      size: 2_400_000,
      permissions: [{ permission: "ui:notify" }],
      notes:
        "Alarms ring on every desk you are signed in to.\nThe minute hand keeps time after sleep.",
    },
    verified: true,
    signer: "market",
    state: "update",
    installed: "1.0.0",
    previous: "0.9.0",
    updates: "automatic",
    added: [],
  };
  const reach = { permission: "net:fetch" as const, hosts: ["api.weather.test"] };
  const weather: MarketListing = {
    market: SIGNED,
    entry: {
      id: "market.weather",
      kind: "app",
      name: "Weather",
      version: "2.1.0",
      publisher: "Clockmakers",
      license: "MIT",
      url: "https://apps.market.test/weather-2.1.0.desk-app",
      sha256: "e".repeat(64),
      size: 1_800_000,
      permissions: [{ permission: "ui:notify" }, reach],
      notes:
        "Hourly forecasts from a new source, api.weather.test.\n<b>Rain alerts</b> an hour ahead.",
    },
    verified: true,
    signer: "market",
    state: "update",
    installed: "2.0.0",
    updates: "ask",
    added: [reach],
  };
  const notes: MarketListing = {
    market: "https://releases.endue.test/v1/apps.json",
    entry: {
      ...clock.entry,
      id: "endue.notes",
      name: "Notes",
      version: "0.1.0",
      publisher: "Team endue",
      notes: undefined,
    },
    verified: true,
    signer: "release",
    state: "installed",
    installed: "0.1.0",
    added: [],
  };
  const listings = [clock, weather, notes];
  const changed = (app: string, change: "updated" | "removed") => {
    const info = core().apps.find((a) => a.id === app);
    queueMicrotask(() =>
      core().stub.emit({
        event: "app.changed",
        data: { app, change, revision: info?.revision ?? 1 },
      }),
    );
  };
  const versionOf = (app: string, version: string, why: "person" | "back") => {
    const info = core().apps.find((a) => a.id === app);
    if (!info?.manifest) throw new Error(`no app ${app}`);
    info.manifest = { ...info.manifest, version };
    info.installed = { at: new Date().toISOString(), why };
    info.revision += 1;
    changed(app, "updated");
    return info;
  };
  return {
    "market.list": () => ({ entries: structuredClone(listings), problems: [] }),
    "perm.list": ({ caller }) => ({
      grants:
        caller === "market.clock"
          ? [
              {
                caller,
                grant: {
                  grantId: "clock-notify",
                  permission: { permission: "ui:notify" as const },
                  duration: "always" as const,
                  grantedAt: DAY,
                },
              },
            ]
          : [],
    }),
    "app.install": ({ id }) => {
      const found = listings.find((l) => l.entry.id === id);
      if (!found) throw new Error(`no listing ${id}`);
      Object.assign(found, {
        state: "installed",
        previous: found.installed,
        installed: found.entry.version,
      });
      return { app: versionOf(id, found.entry.version, "person") };
    },
    "app.go_back": ({ app }) => {
      const found = listings.find((l) => l.entry.id === app);
      if (!found?.previous || !found.installed) throw new Error(`no earlier version of ${app}`);
      const back = { from: found.installed, to: found.previous };
      // The version it replaced is not offered again until a newer one (ADR 0912).
      Object.assign(found, { installed: back.to, previous: undefined, state: "installed" });
      return { app: versionOf(app, back.to, "back"), ...back };
    },
    "app.set_updates": ({ app, updates }) => {
      const found = listings.find((l) => l.entry.id === app);
      if (found) found.updates = updates;
      return { app, updates };
    },
    "app.remove": ({ app }) => {
      const apps = core().apps;
      const at = apps.findIndex((a) => a.id === app);
      if (at < 0) throw new Error(`no app ${app}`);
      apps.splice(at, 1);
      changed(app, "removed");
      return {};
    },
  };
}
