/// <reference types="vite/client" />
// Test page: the desk shell on the browser bridge stubs (the core's and the shell's), a manual clock
// and in-memory storage. ?lang=en (ko by default), ?hey=1 (a wake engine, fixture/hey.ts), ?persist=1 (the core's store and the desk folder in localStorage), ?reduced=1
// (desk.theme.motion: reduce), ?init={...} (more init.yaml settings), ?themes=1 (the test theme
// app installed), ?studio=1 (the theme studio open once the desk is ready; ?studio=<theme id>
// previews that theme too; ?edit=<theme id> opens the editor on a copy of it; ?describe=<sentence>
// runs Describe on it; ?say=<sentence> says it to Eris through the composer; ?market=1 lists the
// fixture market, e2e/themes/market served at /market/, as https://market.test/index.json, and
// ?market=tab opens the studio's Market tab, ?market=<theme id> previews that theme there). brain.ask
// answers as examples/brain-echo does (propose_theme from the words of the prompt's last line).
// ?views=1 installs desk.views and desk.universal, and brain.ask answers propose_universal_view,
// propose_view, propose_profile and propose_key_bindings for desk.propose as
// src/propose/fixtures.ts scripts them. ?apps=1 installs
// endue.notes and a terminal stand-in, for the profile and key bindings Eris proposes. ?endue=1 gives
// the shell the studio stub's sample endue agents and spaces (ADR 0129), shown once it signs in;
// ?endue=signed-in starts signed in. ?account=1 serves account.* from src/bridge/account-stub.ts,
// signed in with the sample account (ADR 0130); ?account=signedout starts signed out. ?many=<n>
// (with ?testApps=1) adds n more centre windows, test.many-1 to test.many-<n>, each the hello-ui page
// whose count lives in desk:state, for the live budget (#37). With ?files=1 and ?apps=1, ?heavy=1
// adds a long note and a large image (heavy-files.ts, #38). With ?files=1, ?viewers=1 adds every app
// that opens files. ?hang=1 adds test.hang, a window whose frame stops answering the desk on command
// and whose net.fetch the core never answers (#39); ?hang=late wedges it once mounted and
// ?hang=stopped stops it once late (for screenshots). ?astronomy=1 adds endue.astronomy, whose titles
// are in the desk's languages. ?day=1 adds endue.day, the Today card, over a sample day of
// today's hours (fixture/day-items.ts) in place of the stub's sample items; ?day=empty, over none.
// ?work=1 gives the core its `work.*` (src/work/testing.ts, ADR 0892). ?installed=1 adds apps from
// every origin for Settings › Apps, with their market and grants (fixture/installed.ts, ADR 0930).
// ?official=1 offers Docker from this release's list, to install at once and undo
// (fixture/official.ts, ADR 0901). ?made=1 adds local.todo, an app Eris made with two commands its
// page answers (fixture/made.ts, ADR 0947). ?build=1, with ?local-agents, answers app.build and
// app.save as the core does and ends a build on command (fixture/build.ts, ADR 0952). ?together=1
// adds a list she made and a friend to use it with (fixture/together.ts, ADR 0964). Never shipped.
import { type AppManifest, fixtureItems, resolveLanguage } from "@endue-ai/bridge";
import "../../src/desk.css";
import "../../src/shell/styles";
import { proposeTheme } from "../../../../examples/brain-echo/theme.mjs";
import { accountStub } from "../../src/bridge/account-stub";
import { browserBridge, type Envelope, SAMPLE_PROFILE } from "../../src/bridge/browser";
import { browserCore, localStore, memoryStore } from "../../src/bridge/core";
import erisReply from "../../src/bridge/envelopes/eris-reply.json";
import userHello from "../../src/bridge/envelopes/user-hello.json";
import { studioHandlers } from "../../src/bridge/studio";
import { ManualClock } from "../../src/clock";
import { openApps } from "../../src/frames/testing";
import { proposalFor } from "../../src/propose/fixtures";
import { mountDesk } from "../../src/shell/Desk";
import { sampleState } from "../../src/shell/state";
import { workFake } from "../../src/work/testing";
import testTheme from "../themes/test-theme/app.json";
import { buildFake } from "./build";
import { dayItems } from "./day-items";
import { fileHandlers, files as fixtureFiles, grantFileApps } from "./file-viewers";
import { heavyHandlers } from "./heavy-files";
import { withHey } from "./hey";
import { INSTALLED_MANIFESTS, installedHandlers, markOrigins } from "./installed";
import { made } from "./made";
import { officialHandlers } from "./official";
import { LIST, list, togetherFake } from "./together";
import { VIEWERS } from "./viewers";
import { fixtureWm } from "./wm";
import { pageWindowManager } from "./wm-host";

const root = document.getElementById("desk");
if (!root) throw new Error("no #desk element");
const params = new URLSearchParams(location.search);
const clock = new ManualClock();
// The desk.* policies (the shell's own included) and the palette: the app chrome the shell
// replaces (dock, toolbar, sidebar) is not installed here, nor the view engines (desk.views and
// desk.universal, which ?views=1 adds) and the view apps (views.html has them).
const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
// ?testApps=1 adds centre test surfaces; ?edges=1 adds the actual left and right app panels.
const testApps: AppManifest[] = [
  {
    id: "test.counter",
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    surfaces: [{ id: "main", title: "Counter", placement: "center" }],
  },
  {
    id: "example.hello-ui",
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    surfaces: [{ id: "main", title: "Hello", placement: "center" }],
  },
];
// ?many=<n>: the hello-ui page under n more ids (e2e/vite.config.ts serves test.many-* from it).
const many: AppManifest[] = Array.from(
  { length: Math.min(Number(params.get("many")) || 0, 50) },
  (_, i) => ({
    id: `test.many-${i + 1}`,
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    surfaces: [{ id: "main", title: `Hello ${i + 1}`, placement: "center" }],
  }),
);
const MARKET = "https://market.test/";
/** Where ?persist=1 keeps the desk folder's files. */
const FOLDER = "desk.folder";
const market = params.has("market");
// ?apps=1: the notes app, and the counter's page standing in for the terminal with the
// terminal's name, its two first commands and its key (Mod+Shift+T opens a new one).
const terminal: AppManifest = {
  id: "endue.terminal",
  name: "Terminal",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: "Terminal", placement: "center" }],
  contributes: {
    commands: [
      { id: "endue.terminal.new", title: "New terminal" },
      { id: "endue.terminal.focus", title: "Focus the terminal" },
    ],
    keys: [{ key: "Mod+Shift+T", command: "endue.terminal.new" }],
  },
};
const apps = Object.values(manifests).filter((m) => m.id === "endue.notes");
const viewers = params.has("viewers") ? VIEWERS : [];
const files = params.has("heavy") ? await heavyHandlers(fileHandlers) : fileHandlers;
const hang: AppManifest = {
  id: "test.hang",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: "Hang", placement: "center" }],
};
// The account's events go out on the core stub, as the core's account.changed does.
const account = params.has("account")
  ? accountStub((event) => core.stub.emit(event), {
      signedIn: params.get("account") !== "signedout",
    })
  : undefined;
const work = params.has("work")
  ? workFake((event) => core.stub.emit(event), params.get("work") ?? "")
  : undefined;
const build = params.has("build")
  ? buildFake(
      () => core,
      () => bridge,
    )
  : undefined;
const together = params.has("together") ? togetherFake(() => core) : undefined;
const core = browserCore({
  manifests: [
    ...Object.values(manifests).filter(
      (m) =>
        m.id.startsWith("desk.") &&
        ((m.id !== "desk.views" && m.id !== "desk.universal") || params.has("views")) &&
        // View apps and packs are views.html's, where the view engines are (ADR 0108).
        m.kind !== "view" &&
        m.kind !== "pack",
    ),
    ...(params.has("testApps") ? [...testApps, ...many] : []),
    ...(params.has("edges")
      ? Object.values(manifests).filter((m) => ["endue.sidebar", "endue.toolbar"].includes(m.id))
      : []),
    ...(params.has("themes") ? [testTheme as AppManifest] : []),
    // ?designs=1: the built-in design systems (ADR 0090).
    ...(params.has("designs")
      ? Object.values(manifests).filter((m) => m.kind === "design-system")
      : []),
    ...(params.has("apps") ? [...apps, terminal] : []),
    ...(params.has("hang") ? [hang] : []),
    ...(params.has("files")
      ? Object.values(manifests).filter((m) =>
          ["endue.images", "endue.explorer", ...viewers].includes(m.id),
        )
      : []),
    ...(params.has("astronomy")
      ? Object.values(manifests).filter((m) => m.id === "endue.astronomy")
      : []),
    ...(params.has("day") ? Object.values(manifests).filter((m) => m.id === "endue.day") : []),
    ...(params.has("imageStudio")
      ? Object.values(manifests).filter((m) => m.id === "endue.image-studio")
      : []),
    ...(params.has("installed") ? [...apps, ...INSTALLED_MANIFESTS] : []),
    ...(params.has("made") ? [made().manifest] : []),
    ...(together ? [list().manifest] : []),
  ],
  handlers: {
    ...(params.has("installed") ? installedHandlers(() => core) : {}),
    ...(params.has("official") ? officialHandlers(() => core) : {}),
    ...(params.has("files") ? files : {}),
    ...(account ? account.handlers : {}),
    ...(work ? work.handlers : {}),
    ...(build ? build.handlers : {}),
    ...(together ? together.handlers : {}),
    // ?version=<version>: the running build, up to date, as its updater says it.
    ...(params.has("version")
      ? {
          "update.status": () => ({
            state: "up-to-date" as const,
            current: { version: params.get("version") ?? "", commit: "3988d433efe604d1" },
            channel: "stable" as const,
            checkedAt: "2026-12-20T10:15:12Z",
          }),
        }
      : {}),
    // A slow call: the network that never answers.
    ...(params.has("hang") ? { "net.fetch": () => new Promise<never>(() => {}) } : {}),
  },
  store: params.has("persist") ? localStore("desk.core.") : memoryStore(),
  // The desk folder (~/.desk: keys.yaml, saved profiles) survives a reload with ?persist=1 too.
  ...(params.has("persist")
    ? {
        files: JSON.parse(localStorage.getItem(FOLDER) ?? "{}") as Record<string, string>,
        keepFiles: (files: Record<string, string>) =>
          localStorage.setItem(FOLDER, JSON.stringify(files)),
      }
    : {}),
  ask: (prompt, tool) =>
    tool === "propose_theme"
      ? proposeTheme(prompt)
      : params.has("views")
        ? proposalFor(prompt, tool)
        : undefined,
  ...(market ? { download: fromFixtureMarket } : {}),
  init: {
    profile: "morning",
    settings: {
      ...(params.has("reduced")
        ? { "desk.theme.motion": "reduce" }
        : { "desk.theme.motion": "full" }),
      ...(market ? { "desk.theme.markets": [`${MARKET}index.json`] } : {}),
      // Windows stay where they open, and a pile of them is left so, as every spec but the
      // tidying's own expects (ADR 0803, ADR 0814); the edges show every way there, as every spec
      // but their own expects (ADR 0816), with no words under their buttons (ADR 0817).
      // ?shellEdges=default leaves the edges to the desk's own default (ADR 0841).
      "desk.windows.making-room": "off",
      "desk.windows.piling": "off",
      ...(params.get("shellEdges") === "default" ? {} : { "desk.shell.edges": "all" }),
      "desk.shell.names": "off",
      ...JSON.parse(params.get("init") ?? "{}"),
    },
  },
});
// ?on=<app>: an autoload app the last start turned on for a file, which desk-core keeps on.
for (const app of core.apps) if (params.get("on") === app.id) app.enabled = true;
if (together) await core.client.call("store.set", { key: "eris.apps", value: [LIST] });
if (params.has("installed")) markOrigins(core.apps);
if (params.has("day")) {
  for (const item of fixtureItems()) core.remove(item.source, item.id);
  if (params.get("day") !== "empty") for (const item of dayItems()) core.upsert(item);
  // Built in, it holds what its manifest declares, as the core grants it at install.
  await grantFileApps(core, ["endue.day"]);
}
if (params.has("files")) {
  const more = [
    ...(params.has("heavy") ? ["endue.notes"] : []),
    ...viewers,
    ...(params.has("imageStudio") ? ["endue.image-studio"] : []),
  ];
  await grantFileApps(core, more);
}
// Snapshots use a fixed wall clock and macOS shortcuts. Input tests can request the other platform.
const epoch = Date.parse("2026-10-28T09:00:00.000Z");
const endue = params.has("endue") ? studioHandlers({ epoch }) : undefined;
const bridge = browserBridge({
  now: () => clock.now(),
  epoch,
  ...(params.has("local-agents") ? { localAgents: {} } : {}),
  ...(endue ? { studio: endue } : {}),
  ...(params.has("localAgents") ? { localAgents: {} } : {}),
});
// The first-run name, with no name saved. The desk keeps its own copy of the bridge, so a test
// changes the name by replacing this object's `info`, which both copies share.
bridge.user = { info: async () => ({}) };
if (params.has("holdHelpers") && bridge.studio?.ask) {
  const studio = bridge.studio;
  const send = bridge.studio.ask;
  studio.ask = async (question) => {
    await new Promise((resolve) =>
      window.addEventListener("finish-helper", resolve, { once: true }),
    );
    return send(question);
  };
}
if (params.get("endue") === "signed-in")
  bridge.fake.setAccount({ state: "signed-in", profile: { ...SAMPLE_PROFILE } });
const lang = resolveLanguage(params.get("lang") ?? "ko", []);
// desk-wm as WebAssembly: this page has no compositor (#83).
const windowManager = await pageWindowManager();
// ?hey=1: a wake engine the test wakes by hand (#1120).
const hey = params.has("hey") ? withHey(bridge) : undefined;
const shellBridge = hey?.bridge ?? bridge;
const desk = mountDesk({
  windowManager,
  root,
  bridge: shellBridge,
  core: core.client,
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
  clock,
  epoch,
  platform: params.get("platform") === "other" ? "other" : "mac",
  lang,
  seed: sampleState(lang, epoch),
});

/** The fixture market's files, as the network would answer its https URLs. */
async function fromFixtureMarket(url: string): Promise<ArrayBuffer> {
  const answer = await fetch(url.replace(MARKET, "/market/"));
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return answer.arrayBuffer();
}

/** Advance the clock in 16 ms frames, ending exactly at `ms` later. */
function step(ms: number): void {
  let left = ms;
  while (left > 0) {
    const d = Math.min(16, left);
    clock.advance(d);
    left -= d;
  }
}

window.__shell = {
  desk,
  wm: fixtureWm(desk, windowManager),
  clock,
  bridge,
  stub: core.stub,
  files: fixtureFiles,
  step,
  envelopes: { user: userHello as Envelope, eris: erisReply as Envelope },
  hey: hey?.fake,
  work,
  build,
  together,
};

if (params.has("studio")) {
  const previewed = params.get("studio") ?? "1";
  void desk.ready
    .then(() => desk.runtime.commands.run("desk.theme.studio"))
    .then(() => previewed !== "1" && desk.runtime.themes.preview(previewed));
}

if (params.has("edit")) {
  void desk.ready.then(() =>
    desk.runtime.commands.run("desk.theme.edit", { id: params.get("edit") }),
  );
}

if (params.has("describe")) {
  void desk.ready.then(() =>
    desk.runtime.commands.run("desk.theme.describe", { text: params.get("describe") }),
  );
}

const marketView = params.get("market");
if (marketView && marketView !== "1") {
  const press = (selector: string, tries = 50): void => {
    const button = document.querySelector<HTMLElement>(selector);
    if (button) button.click();
    else if (tries > 0) setTimeout(() => press(selector, tries - 1), 50);
  };
  void desk.ready.then(async () => {
    await desk.runtime.commands.run("desk.theme.studio");
    press('[data-key="market"]');
    if (marketView !== "tab") press(`[data-theme="${marketView}"] [data-key="market-preview"]`);
  });
}

if (params.has("say")) {
  void desk.ready.then(() => {
    const input = document.querySelector<HTMLInputElement>("#composer-input");
    if (!input) return;
    input.focus();
    input.value = params.get("say") ?? "";
    input.dispatchEvent(new Event("input"));
    // The last choice says it to Eris.
    for (const key of ["ArrowUp", "Enter"])
      input.dispatchEvent(new KeyboardEvent("keydown", { key }));
    // Once her answer is in, run her clock until she says it.
    setTimeout(() => step(2500), 100);
  });
}

// ?hang=late: test.hang stops answering once the desk watches it; ?hang=stopped: and is stopped
// once its window says it is not responding (#39).
const hangMode = params.get("hang");
if (hangMode === "late" || hangMode === "stopped") {
  void openApps(desk.runtime, ["test.hang"]);
  desk.runtime.frames.onChange((id, state) => {
    if (id !== "test.hang") return;
    if (state === "responding") desk.runtime.apps?.command(id, "wedge");
    if (state === "late" && hangMode === "stopped") desk.runtime.frames.stop(id);
  });
}
