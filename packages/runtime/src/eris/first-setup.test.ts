// @vitest-environment jsdom
// "Start as suggested" (ADR 0809): the first run reads what this computer has and keeps the
// person's one press: the desk's own microphone, lasting, start at login, the morning briefing,
// and Listening at the first run's end. Only the first-run app may run the three commands.
import type { LocalAgent, SystemAccessNeed } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { kindKey, partKey } from "../briefing/settings";
import { CORE_SETTINGS } from "../core/defaults";
import { sourceKey } from "../feed/settings";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import {
  APPLY,
  choiceOf,
  DESK_MIC,
  FINISH,
  FIRST_RUN_APP,
  LEARN,
  LOGIN_SETTING,
  mountFirstSetup,
  PENDING_KEY,
  type SetupSurvey,
  SURVEY,
} from "./first-setup";
import { HEY_SETTING } from "./hey";
import { GUIDE } from "./setup-guide";
import { SETUP_OFFERED_KEY } from "./setup-walk";

const agent = (id: "claude" | "codex", program?: string): LocalAgent => ({
  id,
  name: id,
  vendor: id,
  ...(program ? { program } : {}),
  sessions: 0,
  archived: 0,
  imported: 0,
  running: 0,
});

const ACCESS: SystemAccessNeed[] = [
  { need: "microphone", state: "notAsked" },
  { need: "accessibility", state: "denied" },
  { need: "camera", state: "unsupported" },
];

interface Options {
  wake?: boolean;
  /** The desk's ear and wake engine, where a test hears her name. */
  audio?: { capture: unknown; wake: unknown };
  login?: boolean;
  agents?: LocalAgent[];
  grant?: "ok" | "refused";
}

function desk(options: Options = {}) {
  const { wake = true, login = true, grant = "ok" } = options;
  const settings = new Settings();
  settings.setDefaults({
    ...CORE_SETTINGS,
    ...(login ? { [LOGIN_SETTING]: { kind: "boolean", default: false } } : {}),
  });
  const kept = new Map<string, unknown>();
  const commands = new Map<string, (args: unknown, from: { caller?: string }) => unknown>();
  const ran: string[] = [];
  const call = vi.fn(async (method: string, _params?: unknown) => {
    if (method === "system.access") return { needs: ACCESS };
    if (method === "brain.connections.list")
      return {
        connections: [],
        found: [{ name: "Ollama", url: "http://127.0.0.1:11434", models: [] }],
      };
    if (method === "perm.grant") {
      if (grant === "refused") throw Error("permission_denied");
      return { grant: {} };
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
      audio: options.audio ?? (wake ? { capture: () => null, wake: {} } : { capture: () => null }),
      localAgents: {
        list: async () => options.agents ?? [agent("claude"), agent("codex", "/usr/bin/codex")],
      },
    },
    runtime: {
      settings,
      commands: {
        define: (id: string, spec: { run(args: unknown, from: { caller?: string }): unknown }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: async (id: string) => void ran.push(id),
      },
    },
  } as unknown as Pick<ShellCtx, "bridge" | "runtime" | "store">;
  const off = mountFirstSetup(ctx, { call } as never, { guideAfter: 0 });
  const run = (
    id: string,
    args?: unknown,
    from: { caller?: string } = { caller: FIRST_RUN_APP },
  ) => {
    const command = commands.get(id);
    if (!command) throw Error(`no ${id}`);
    return Promise.resolve().then(() => command(args, from));
  };
  return { settings, kept, call, off, run, commands, ran };
}

describe("desk.setup.survey", () => {
  it("names the agents that can take work, the servers found and what can be switched on", async () => {
    const d = desk();
    const survey = (await d.run(SURVEY)) as SetupSurvey;
    expect(survey).toEqual({
      agents: ["codex"],
      servers: ["Ollama"],
      hey: { can: true, on: false },
      login: { can: true, on: false },
      briefing: { on: true, at: "07:00" },
      access: ACCESS.filter((need) => need.state !== "unsupported"),
      walk: ["accessibility"],
      devtools: [],
    });
  });

  it("offers neither her name nor login where the desk has no wake engine or login setting", async () => {
    const d = desk({ wake: false, login: false, agents: [] });
    const survey = (await d.run(SURVEY)) as SetupSurvey;
    expect(survey.hey.can).toBe(false);
    expect(survey.login.can).toBe(false);
    expect(survey.agents).toEqual([]);
  });

  it("answers the first run only", async () => {
    const d = desk();
    // The person, from the palette, and any other caller.
    await expect(d.run(SURVEY, undefined, {})).rejects.toThrow(/first run/);
    await expect(d.run(APPLY, { login: true }, { caller: "endue.mail" })).rejects.toThrow(
      /first run/,
    );
    await expect(d.run(FINISH, undefined, { caller: "agent:x" })).rejects.toThrow(/first run/);
    expect(d.settings.get(LOGIN_SETTING)).toBe(false);
  });
});

describe("desk.setup.apply and desk.setup.finish", () => {
  it("keeps the microphone for the desk at once and turns Listening on only at the end", async () => {
    const d = desk();
    const done = await d.run(APPLY, { hey: true, login: true, briefing: true });
    expect(done).toEqual({ hey: true, login: true, briefing: true });
    expect(d.call).toHaveBeenCalledWith("perm.grant", {
      caller: "desk",
      permission: DESK_MIC,
      duration: "always",
      reason: expect.any(String),
      scope: { permission: "perm:manage" },
    });
    expect(d.settings.get(LOGIN_SETTING)).toBe(true);
    expect(d.settings.get(kindKey("morning"))).toBe(true);
    // Her name does not wake her while the first run still talks.
    expect(d.settings.get(HEY_SETTING)).toBe(false);
    expect(d.kept.get(PENDING_KEY)).toEqual({ hey: true });
    expect(await d.run(FINISH)).toEqual({ hey: true, walk: false });
    expect(d.settings.get(HEY_SETTING)).toBe(true);
    expect(d.kept.get(PENDING_KEY)).toBeNull();
    // A second finish switches nothing.
    d.settings.set(HEY_SETTING, false);
    expect(await d.run(FINISH)).toEqual({ hey: false, walk: false });
    expect(d.settings.get(HEY_SETTING)).toBe(false);
  });

  it("switches off what the person turned off, and leaves alone what they did not name", async () => {
    const d = desk();
    d.settings.set(LOGIN_SETTING, true);
    expect(await d.run(APPLY, { hey: false, briefing: false })).toEqual({
      hey: false,
      briefing: false,
    });
    expect(d.call).not.toHaveBeenCalledWith("perm.grant", expect.anything());
    expect(d.settings.get(kindKey("morning"))).toBe(false);
    expect(d.settings.get(LOGIN_SETTING)).toBe(true);
    expect(await d.run(FINISH)).toEqual({ hey: false, walk: false });
    expect(d.settings.get(HEY_SETTING)).toBe(false);
  });

  it("leaves Listening off when the core refuses the grant", async () => {
    const d = desk({ grant: "refused" });
    expect(await d.run(APPLY, { hey: true, login: true })).toEqual({ hey: false, login: true });
    expect(await d.run(FINISH)).toEqual({ hey: false, walk: false });
    expect(d.settings.get(HEY_SETTING)).toBe(false);
  });

  it("asks nothing of a desk with no wake engine, and has no login to switch where none is", async () => {
    const d = desk({ wake: false, login: false });
    expect(await d.run(APPLY, { hey: true, login: true, briefing: true })).toEqual({
      briefing: true,
    });
    expect(d.call).not.toHaveBeenCalled();
  });

  it("reads only booleans from the press", () => {
    expect(choiceOf({ hey: true, login: "yes", briefing: false, other: 1 })).toEqual({
      hey: true,
      briefing: false,
    });
    expect(choiceOf(null)).toEqual({});
  });

  // ADR 0998: what the person let her see in the first run is their answer to the desk as well.
  describe("the first run's sources", () => {
    const READ = (kind: "event" | "message") => ({
      caller: "desk",
      permission: { permission: "data:read", kinds: [kind] },
      duration: "always",
      reason: expect.any(String),
      scope: { permission: "perm:manage" },
    });
    const switches = (d: ReturnType<typeof desk>) =>
      [sourceKey("calendar"), partKey("schedule"), sourceKey("mail"), partKey("mail")].map(
        (key) => d.settings.get<unknown>(key, true) !== false,
      );

    it("a source the person chose is read without asking: the desk holds its grant", async () => {
      const d = desk();
      const done = await d.run(APPLY, { sources: { calendar: true, mail: true } });
      expect(done).toEqual({ sources: { calendar: true, mail: true } });
      expect(d.call).toHaveBeenCalledWith("perm.grant", READ("event"));
      expect(d.call).toHaveBeenCalledWith("perm.grant", READ("message"));
      expect(switches(d)).toEqual([true, true, true, true]);
      // Nothing waits for the first run's end: the feed reads as soon as the desk stands.
      expect(d.kept.get(PENDING_KEY)).toBeUndefined();
    });

    it("a source they left out is switched off where it is read, and never granted", async () => {
      const d = desk();
      expect(await d.run(APPLY, { sources: { calendar: true, mail: false } })).toEqual({
        sources: { calendar: true, mail: false },
      });
      expect(d.call).toHaveBeenCalledTimes(1);
      expect(d.call).toHaveBeenCalledWith("perm.grant", READ("event"));
      expect(switches(d)).toEqual([true, true, false, false]);
      // Nothing chosen at all ("Later"): both off, nothing granted.
      const none = desk();
      await none.run(APPLY, { sources: { calendar: false, mail: false } });
      expect(none.call).not.toHaveBeenCalled();
      expect(switches(none)).toEqual([false, false, false, false]);
    });

    it("leaves a source it was not told about as it is, and one the core refuses to the desk's own question", async () => {
      const d = desk();
      d.settings.set(sourceKey("mail"), false);
      expect(await d.run(APPLY, { sources: { calendar: true } })).toEqual({
        sources: { calendar: true },
      });
      expect(switches(d)).toEqual([true, true, false, true]);
      // A grant the core refuses: the source stays on, and the desk asks as it always did.
      const refused = desk({ grant: "refused" });
      expect(await refused.run(APPLY, { sources: { calendar: true, mail: true } })).toEqual({
        sources: { calendar: false, mail: false },
      });
      expect(switches(refused)).toEqual([true, true, true, true]);
    });

    it("comes with the other switches of the press, and twice is the same as once", async () => {
      const d = desk();
      const press = { briefing: false, sources: { calendar: true, mail: false } };
      expect(await d.run(APPLY, press)).toEqual(press);
      expect(await d.run(APPLY, press)).toEqual(press);
      expect(d.settings.get(kindKey("morning"))).toBe(false);
      expect(switches(d)).toEqual([true, true, false, false]);
    });

    it("is the first run's alone, and reads only the two sources as booleans", async () => {
      const d = desk();
      await expect(
        d.run(APPLY, { sources: { calendar: true } }, { caller: "example.notes" }),
      ).rejects.toThrow();
      expect(d.call).not.toHaveBeenCalled();
      expect(
        choiceOf({ sources: { calendar: true, mail: "yes", folder: true, files: 3 } }),
      ).toEqual({
        sources: { calendar: true },
      });
      for (const odd of [null, "calendar", 7, [], {}, { calendar: 1 }, ["calendar", "mail"]]) {
        expect(choiceOf({ sources: odd }), JSON.stringify(odd)).toEqual({});
      }
    });
  });

  it("takes its commands away when unmounted", () => {
    const d = desk();
    expect([...d.commands.keys()].sort()).toEqual([APPLY, FINISH, LEARN, SURVEY].sort());
    d.off();
    expect(d.commands.size).toBe(0);
  });
});

/** A capture that hears `loud` frames of speech, then quiet: one saying. */
const saying =
  (loud = 20) =>
  async (onFrame: (frame: { samples: Int16Array; rmsDb: number }) => void) => {
    for (let i = 0; i < 5; i++) onFrame({ samples: new Int16Array(320), rmsDb: -80 });
    for (let i = 0; i < loud; i++) onFrame({ samples: new Int16Array(320).fill(9000), rmsDb: -20 });
    for (let i = 0; i < 40; i++) onFrame({ samples: new Int16Array(320), rmsDb: -80 });
    return { captureId: "c1", stop: async () => {} };
  };

describe("desk.setup.learn", () => {
  it("hears one saying of her name on the desk's ear and gives it to the wake engine", async () => {
    const learn = vi.fn(async (_samples: Int16Array) => 2);
    const d = desk({ audio: { capture: saying(), wake: { learn, forget: async () => {} } } });
    expect(await d.run(LEARN)).toEqual({ sayings: 2, heard: true });
    expect(learn).toHaveBeenCalledTimes(1);
    // The saying, with a little quiet before it, not the quiet after it.
    expect(learn.mock.calls[0]?.[0].length).toBeGreaterThan(20 * 320);
  });

  it("says nothing was heard when the microphone hears no saying, or the engine refuses it", async () => {
    const none = desk({
      audio: { capture: async () => null, wake: { learn: async () => 1, forget: async () => {} } },
    });
    expect(await none.run(LEARN)).toEqual({ heard: false });
    const refused = desk({
      audio: {
        capture: saying(),
        wake: {
          learn: async () => Promise.reject(Error("invalid_params")),
          forget: async () => {},
        },
      },
    });
    expect(await refused.run(LEARN)).toEqual({ heard: false });
  });

  it("is refused where the desk has no wake engine, and to every caller but the first run", async () => {
    await expect(desk({ wake: false }).run(LEARN)).rejects.toThrow(/wake engine/);
    await expect(desk().run(LEARN, undefined, { caller: "endue.notes" })).rejects.toThrow(
      /first run/,
    );
  });
});

describe("the walk through the permissions after the first run (ADR 0813)", () => {
  it("is kept by the press and starts once the first run has closed, in place of her offer", async () => {
    const d = desk();
    expect(await d.run(APPLY, { hey: true, walk: true })).toEqual({ hey: true, walk: true });
    expect(d.kept.get(PENDING_KEY)).toEqual({ hey: true, walk: true });
    expect(d.ran).toEqual([]);
    expect(await d.run(FINISH)).toEqual({ hey: true, walk: true });
    expect(d.kept.get(SETUP_OFFERED_KEY)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(d.ran).toEqual([GUIDE]);
  });

  it("does not start where the person turned it off", async () => {
    const d = desk();
    await d.run(APPLY, { hey: true, walk: false });
    expect(await d.run(FINISH)).toEqual({ hey: true, walk: false });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(d.ran).toEqual([]);
    expect(d.kept.get(SETUP_OFFERED_KEY)).toBeUndefined();
  });
});
