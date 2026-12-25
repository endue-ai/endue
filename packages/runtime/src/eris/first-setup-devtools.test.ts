// @vitest-environment jsdom
// "Get developer tools" on the first run's card (ADR 0809, #1845): the survey names the apps of the
// catalog's dev-tools group app.list does not hold, the press only keeps the choice, and once the
// first run has closed the desk opens the group's review in Settings › Market (ADR 0865), before
// the walk through the permissions (ADR 0813). The review's Install is the only yes.
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import type { OfficialApp } from "../official/catalog";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { APPLY, FINISH, FIRST_RUN_APP, mountFirstSetup, PENDING_KEY, SURVEY } from "./first-setup";
import { GUIDE } from "./setup-guide";

const MARKET_GET = "desk.market.get";

const named = (en: string, ko: string) => ({ en, ko, ja: en, zh: en, fr: en, de: en });
const officialApp = (id: string, groups: string[], names: OfficialApp["names"]): OfficialApp => ({
  id,
  groups,
  icon: null,
  names,
  commands: [],
});
/** Three apps of the test's own: two developer tools, with Korean names, and one in no group. */
const CATALOG: OfficialApp[] = [
  officialApp("endue.docker", ["dev-tools"], named("Docker", "도커")),
  officialApp("endue.notes", [], named("Notes", "노트")),
  officialApp("endue.database", ["dev-tools"], named("Database", "데이터베이스")),
];
const BOTH = ["endue.docker", "endue.database"];

interface Options {
  /** The ids app.list holds; `"fails"` where it cannot be read. */
  installed?: string[] | "fails";
  /** desk.market.get answers once the test lets it: `"rejects"` fails it at once. */
  market?: "held" | "rejects";
}

function desk(options: Options = {}) {
  const { installed = [], market = "held" } = options;
  const settings = new Settings();
  settings.setDefaults({ ...CORE_SETTINGS });
  const kept = new Map<string, unknown>();
  const commands = new Map<string, (args: unknown, from: { caller?: string }) => unknown>();
  /** Each command the desk ran: its id, its args and its caller. */
  const ran: Array<[string, unknown, string | undefined]> = [];
  let answerMarket: () => void = () => {};
  const call = vi.fn(async (method: string, _params?: unknown) => {
    if (method === "system.access") return { needs: [] };
    if (method === "brain.connections.list") return { connections: [], found: [] };
    if (method === "app.list") {
      if (installed === "fails") throw Error("permission_denied");
      return { apps: installed.map((id) => ({ id })) };
    }
    throw Error(`unexpected ${method}`);
  });
  const ctx = {
    store: new Store(emptyState("ko")),
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
      audio: { capture: () => null, wake: {} },
      localAgents: { list: async () => [] },
    },
    runtime: {
      settings,
      commands: {
        define: (id: string, spec: { run(args: unknown, from: { caller?: string }): unknown }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: (id: string, args?: unknown, caller?: string) => {
          ran.push([id, args, caller]);
          if (id !== MARKET_GET) return Promise.resolve();
          if (market === "rejects") return Promise.reject(Error("market.list failed"));
          return new Promise<void>((resolve) => {
            answerMarket = resolve;
          });
        },
      },
    },
  } as unknown as Pick<ShellCtx, "bridge" | "runtime" | "store">;
  mountFirstSetup(ctx, { call } as never, { guideAfter: 0, catalog: CATALOG });
  const run = (
    id: string,
    args?: unknown,
    from: { caller?: string } = { caller: FIRST_RUN_APP },
  ) => {
    const command = commands.get(id);
    if (!command) throw Error(`no ${id}`);
    return Promise.resolve().then(() => command(args, from));
  };
  const methods = () => call.mock.calls.map(([method]) => method);
  return { kept, call, run, ran, methods, letMarketAnswer: () => answerMarket() };
}

/** Past the timer that starts after the first run's end, and what it ran after. */
const later = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("desk.setup.survey's developer tools", () => {
  it("names the developer tools the desk lacks, in its language and the catalog's order", async () => {
    const d = desk({ installed: ["endue.notes"] });
    const survey = (await d.run(SURVEY)) as { devtools: string[] };
    expect(survey.devtools).toEqual(["도커", "데이터베이스"]);
    expect(survey.devtools).not.toContain("노트");
    expect(d.call).toHaveBeenCalledWith("app.list", { scope: { permission: "app:manage" } });
  });

  it("names none where every developer tool is installed or the apps cannot be listed", async () => {
    const all = desk({ installed: BOTH });
    expect(((await all.run(SURVEY)) as { devtools: string[] }).devtools).toEqual([]);
    const failing = desk({ installed: "fails" });
    const survey = (await failing.run(SURVEY)) as Record<string, unknown>;
    expect(survey.devtools).toEqual([]);
    expect(survey).toMatchObject({
      agents: [],
      servers: [],
      hey: { can: true, on: false },
      briefing: { on: true, at: "07:00" },
      access: [],
      walk: [],
    });
  });
});

describe("desk.setup.apply and desk.setup.finish with the developer tools", () => {
  it("keeps the choice without installing, granting or asking a market", async () => {
    const d = desk();
    expect(await d.run(APPLY, { devtools: true })).toEqual({ devtools: true });
    expect(d.kept.get(PENDING_KEY)).toEqual({ devtools: true });
    for (const method of ["app.install", "perm.grant", "market.list"])
      expect(d.methods()).not.toContain(method);
    expect(d.ran).toEqual([]);
  });

  it("keeps no developer tools where the group has nothing left to install", async () => {
    const d = desk({ installed: BOTH });
    expect(await d.run(APPLY, { devtools: true })).toEqual({ devtools: false });
    expect(d.kept.get(PENDING_KEY)).toEqual({ devtools: false });
    await d.run(FINISH);
    await later();
    expect(d.ran).toEqual([]);
  });

  it("opens the group's review once the first run has answered", async () => {
    const d = desk();
    await d.run(APPLY, { devtools: true });
    expect(await d.run(FINISH)).toEqual({ hey: false, walk: false });
    expect(d.ran).toEqual([]);
    expect(d.kept.get(PENDING_KEY)).toBeNull();
    await later();
    expect(d.ran).toEqual([[MARKET_GET, { group: "dev-tools", wait: true }, undefined]]);
  });

  it("puts the review before the walk", async () => {
    const d = desk();
    await d.run(APPLY, { devtools: true, walk: true });
    expect(await d.run(FINISH)).toEqual({ hey: false, walk: true });
    await later();
    expect(d.ran.map(([id]) => id)).toEqual([MARKET_GET]);
    d.letMarketAnswer();
    await later();
    expect(d.ran.map(([id]) => id)).toEqual([MARKET_GET, GUIDE]);
    expect(d.ran[1]?.[2]).toBeUndefined();

    // A market that fails still leaves the walk to start, once.
    const failing = desk({ market: "rejects" });
    await failing.run(APPLY, { devtools: true, walk: true });
    await failing.run(FINISH);
    await later();
    expect(failing.ran.map(([id]) => id)).toEqual([MARKET_GET, GUIDE]);
  });

  it("leaves the walk as it was without developer tools", async () => {
    const d = desk();
    await d.run(APPLY, { walk: true, devtools: false });
    await d.run(FINISH);
    await later();
    expect(d.ran).toEqual([[GUIDE, undefined, undefined]]);
  });

  it("answers the first run only", async () => {
    const d = desk();
    for (const from of [{ caller: "agent:eris" }, { caller: "endue.launcher" }, {}])
      await expect(d.run(APPLY, { devtools: true }, from), JSON.stringify(from)).rejects.toThrow(
        /first run/,
      );
    expect(d.kept.has(PENDING_KEY)).toBe(false);
    expect(d.methods()).toEqual([]);
  });
});
