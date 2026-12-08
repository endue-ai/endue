// Idle memory with the apps' windows open (fresh data folder, no dev app): the summed RSS of the app
// and its descendants five minutes after the app started, as `ps` reports it, and by kind of
// process (#312). The app is the process support/driver.ts started; its CEF helpers are under it.
// Then what each of those processes holds and which surfaces it shows (#932), kept beside the total
// and printed. DESK_APP names another desk to measure, such as a release bundle.
import { execFileSync } from "node:child_process";
import { browser } from "@wdio/globals";
import { shellCommand } from "../support/compositor";
import { shellReady } from "../support/desk";
import { APP_STARTED_VAR, appPid, HOME_VAR } from "../support/driver";
import { openApps } from "../support/windows";
import { checkTotal, type Drawn, type Holder, holders, markdown, surfacesOf } from "./lib/holders";
import { kinds, type Proc, parsePs, rssMb, treeOf } from "./lib/memory";
import { APPS } from "./support/apps";
import { listed, pagesOf } from "./support/holders";
import { measured } from "./support/out";

const AFTER_S = 300;

// The whole command line, so each helper's kind (its --type) is known (#312).
const ps = () =>
  parsePs(execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss=,command="], { encoding: "utf8" }));

/** The app's process and how many seconds it has run. */
function theApp(procs: readonly Proc[]): { app: Proc; elapsed: number } {
  const pid = appPid();
  const app = procs.find((p) => p.pid === pid);
  if (!app) throw new Error(`no desk process (${pid})`);
  const started = Number(process.env[APP_STARTED_VAR]);
  return { app, elapsed: (Date.now() - started) / 1000 };
}

/** What each process of `tree` holds, as the desk and its DevTools say now. */
async function asked(tree: readonly Proc[]): Promise<Holder[]> {
  const home = process.env[HOME_VAR];
  const caps = browser.requestedCapabilities as {
    "goog:chromeOptions"?: { debuggerAddress?: string };
  };
  const port = caps["goog:chromeOptions"]?.debuggerAddress?.split(":")[1];
  if (!home || !port) throw new Error("no desk to ask: run through just perf-app");
  const { surfaces } = await shellCommand<{ surfaces: Drawn }>("compositor_stats");
  const shown = surfacesOf(await listed(home), surfaces);
  const { pages, dumps } = await pagesOf(Number(port));
  return holders(tree, pages, dumps, shown);
}

describe("idle memory: the apps' windows open, five minutes after start", () => {
  let tree: Proc[] = [];
  const idleMemory = () => ({
    rssMb: rssMb(tree),
    afterMs: AFTER_S * 1000,
    kinds: kinds(tree),
    processes: tree.map((p) => ({ pid: p.pid, name: p.name, rssMb: rssMb([p]) })),
  });

  it("sums the RSS of the app and its engine's processes", async () => {
    await shellReady();
    await openApps(...APPS);
    const { app, elapsed } = theApp(ps());
    await browser.pause(Math.max(0, AFTER_S - elapsed) * 1000);
    tree = treeOf(ps(), app.pid);
    measured("memory", { idleMemory: idleMemory() });
  });

  it("says what each of those processes holds, the largest first", async () => {
    const rows = await asked(tree);
    measured("memory", { idleMemory: { ...idleMemory(), holders: rows } });
    console.log(`What each process holds\n\n${markdown(rows)}\n`);
    checkTotal(rows, kinds(tree).renderer?.rssMb ?? 0);
  });
});
