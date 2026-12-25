import type { BridgeClient, Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { CommandError, type CommandSpec, type Commands } from "../commands";
import type { NoticeInput } from "../notify";
import { defineAppManage, REMOVE_APP, RESTORE_APP, UPDATE_APPS } from "./app-tools-manage";

const NOTES = "acme.notes";
const CLOCK = "acme.clock";
const MARKET = "https://apps.market.test/index.json";
const KEPT = { until: "2027-01-08T00:00:00Z", grants: 2, keys: 3 };

interface Listed {
  id: string;
  name: string;
  added?: unknown[];
  state?: string;
  updates?: string;
  notes?: string;
}

/** A desk's bridge: two installed apps, the market listings given, app.remove keeping. */
function deskOf(listed: Listed[] = [], broken?: Error) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
    calls.push([method, params]);
    switch (method) {
      case "app.list":
        return {
          apps: [
            { id: NOTES, enabled: true, manifest: { name: "Notes" } },
            { id: CLOCK, enabled: true, manifest: { name: "Clock" } },
          ],
        };
      case "app.remove":
        return { kept: KEPT };
      case "app.restore":
        if (broken) throw broken;
        return { app: { id: params.app, enabled: true, manifest: { name: "Notes" } } };
      case "market.list":
        return {
          problems: [],
          entries: listed.map(({ id, name, added, state, updates, notes }) => ({
            market: MARKET,
            entry: {
              id,
              kind: "app",
              name,
              version: "2.0.0",
              sha256: "b".repeat(64),
              permissions: [{ permission: "net:fetch", hosts: ["api.example.test"] }],
              ...(notes ? { notes } : {}),
            },
            installed: "1.0.0",
            verified: true,
            signer: "market",
            state: state ?? "update",
            added: added ?? [],
            ...(updates ? { updates } : {}),
          })),
        };
      case "app.install":
        if (broken) throw broken;
        return { app: { id: params.id, status: "ready", enabled: true } };
      default:
        throw new Error(`unexpected ${method}`);
    }
  });
  const specs = new Map<string, CommandSpec>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    },
  } as unknown as Pick<Commands, "define">;
  const notices: NoticeInput[] = [];
  const confirmClose = vi.fn(async () => true);
  let language: Language = "ko";
  const off = defineAppManage(commands, {
    bridge: { call } as unknown as Pick<BridgeClient, "call">,
    language: () => language,
    confirmClose,
    notify: (input) => notices.push(input),
  });
  const run = (id: string, args: unknown, from: Record<string, unknown> = {}) => {
    const spec = specs.get(id);
    if (!spec) throw new Error(`no ${id}`);
    return spec.run(args, from);
  };
  const said = (method: string) => calls.filter(([m]) => m === method).map(([, p]) => p);
  const speak = (next: Language) => {
    language = next;
  };
  return { specs, run, said, notices, confirmClose, off, speak };
}

const ERIS = { caller: "agent:eris", appsAsked: true };

describe("desk.apps.remove", () => {
  it("keeps the app, names what went and offers Undo", async () => {
    const desk = deskOf();
    const answer = await desk.run(REMOVE_APP, { app: NOTES }, ERIS);
    expect(desk.confirmClose).toHaveBeenCalledWith(NOTES);
    expect(desk.said("app.remove")).toEqual([
      { app: NOTES, keep: true, scope: { permission: "app:manage" } },
    ]);
    expect(answer).toEqual({ app: NOTES, removed: true, kept: KEPT });
    const [notice] = desk.notices;
    expect(notice?.title).toBe("Notes 앱을 제거했습니다");
    expect(notice?.body).toContain("권한 2개");
    expect(notice?.body).toContain("데이터 3개");
    expect(notice?.body).toMatch(/1월 8일/);
    expect(notice?.actions).toEqual([
      { label: "실행 취소", command: RESTORE_APP, args: { app: NOTES } },
    ]);
  });

  it("is refused to an agent the person's words did not ask, and to a routine", async () => {
    const desk = deskOf();
    for (const from of [{ caller: "agent:eris" }, { caller: "agent:ci", appsAsked: false }]) {
      await expect(desk.run(REMOVE_APP, { app: NOTES }, from)).rejects.toBeInstanceOf(CommandError);
    }
    await expect(desk.run(REMOVE_APP, { app: NOTES }, { caller: "routine:r1" })).rejects.toThrow();
    expect(desk.said("app.remove")).toEqual([]);
    expect(desk.notices).toEqual([]);
  });

  it("leaves an app with unsaved work the person keeps, and says what is not installed", async () => {
    const desk = deskOf();
    desk.confirmClose.mockResolvedValueOnce(false);
    await expect(desk.run(REMOVE_APP, { app: NOTES }, ERIS)).rejects.toMatchObject({
      code: "cancelled",
    });
    await expect(desk.run(REMOVE_APP, { app: "acme.none" }, ERIS)).rejects.toThrow(/acme.none/);
    expect(desk.said("app.remove")).toEqual([]);
  });

  it("runs for the person from the palette", async () => {
    const desk = deskOf();
    await desk.run(REMOVE_APP, { app: CLOCK });
    expect(desk.said("app.remove")).toHaveLength(1);
  });
});

describe("desk.apps.restore", () => {
  it("is the person's alone and says the app is back", async () => {
    const desk = deskOf();
    await expect(desk.run(RESTORE_APP, { app: NOTES }, ERIS)).rejects.toBeInstanceOf(CommandError);
    expect(desk.said("app.restore")).toEqual([]);
    const answer = await desk.run(RESTORE_APP, { app: NOTES });
    expect(desk.said("app.restore")).toEqual([{ app: NOTES, scope: { permission: "app:manage" } }]);
    expect(answer).toMatchObject({ app: NOTES, restored: true });
    expect(desk.notices.at(-1)?.title).toBe("Notes 앱을 되살렸습니다");
    expect(desk.specs.get(RESTORE_APP)?.agent).toBeUndefined();
  });

  it("says why it is not back once, in the error the gesture shows", async () => {
    const desk = deskOf([], new Error("app.restore: not_found: nothing is kept"));
    desk.speak("en");
    await expect(desk.run(RESTORE_APP, { app: NOTES })).rejects.toThrow(
      `${NOTES} was not put back. It is not there. It may have been moved or removed.`,
    );
    expect(desk.notices).toEqual([]);
  });
});

describe("desk.apps.update", () => {
  it("updates the named app at once when it asks nothing new, with Go back", async () => {
    const desk = deskOf([{ id: NOTES, name: "Notes" }]);
    desk.speak("en");
    const answer = await desk.run(UPDATE_APPS, { app: NOTES }, ERIS);
    expect(desk.said("app.install")).toEqual([
      {
        id: NOTES,
        market: MARKET,
        accept: [{ permission: "net:fetch", hosts: ["api.example.test"] }],
        sha256: "b".repeat(64),
        why: "eris",
        scope: { permission: "app:manage" },
      },
    ]);
    expect(answer).toEqual({
      updated: [{ id: NOTES, from: "1.0.0", to: "2.0.0" }],
      waiting: [],
      failed: [],
    });
    const [notice] = desk.notices;
    expect(notice?.title).toBe("Notes updated to 2.0.0");
    expect(notice?.actions).toEqual([
      { label: "Go back", command: "desk.market.go-back", args: { app: NOTES } },
    ]);
  });

  it("keeps an update the person runs as theirs", async () => {
    const desk = deskOf([{ id: NOTES, name: "Notes" }]);
    await desk.run(UPDATE_APPS, { app: NOTES }, {});
    expect(desk.said("app.install").map((p) => p.why)).toEqual([undefined]);
  });

  it("tells the person which apps did not update and why; Eris tells it herself", async () => {
    const lost = new Error("app.install: io_error: connection reset by peer");
    const desk = deskOf(
      [
        { id: NOTES, name: "Notes" },
        { id: CLOCK, name: "Clock" },
      ],
      lost,
    );
    desk.speak("en");
    const failed = [NOTES, CLOCK].map((id) => ({ id, why: lost.message }));
    await expect(desk.run(UPDATE_APPS, {}, ERIS)).resolves.toMatchObject({ failed });
    expect(desk.notices).toEqual([]);
    await expect(desk.run(UPDATE_APPS, {})).resolves.toMatchObject({ failed });
    expect(desk.notices).toEqual([
      {
        caller: "desk",
        level: "error",
        title: "2 apps were not updated: Notes, Clock",
        body: "The service could not be reached. Check the connection, then try again.",
      },
    ]);
  });

  it("leaves an update that asks new permissions to the person's review", async () => {
    const desk = deskOf([{ id: NOTES, name: "Notes", added: [{ permission: "fs:read" }] }]);
    const answer = await desk.run(UPDATE_APPS, { app: NOTES }, ERIS);
    expect(desk.said("app.install")).toEqual([]);
    expect(answer).toMatchObject({ updated: [], waiting: [{ id: NOTES }] });
    const [notice] = desk.notices;
    expect(notice?.title).toBe("Notes 업데이트가 새 권한을 요청합니다");
    expect(notice?.actions).toEqual([
      { label: "검토", command: "desk.market.get", args: { app: NOTES } },
    ]);
  });

  it("updates every app that has an update when no app is named, in one notice", async () => {
    const desk = deskOf([
      { id: NOTES, name: "Notes" },
      { id: CLOCK, name: "Clock" },
      { id: "acme.done", name: "Done", state: "installed" },
    ]);
    const answer = (await desk.run(UPDATE_APPS, {}, ERIS)) as { updated: unknown[] };
    expect(desk.said("app.install").map((p) => p.id)).toEqual([NOTES, CLOCK]);
    expect(answer.updated).toHaveLength(2);
    expect(desk.notices).toHaveLength(1);
    expect(desk.notices[0]?.title).toBe("앱 2개를 업데이트했습니다: Notes, Clock");
  });

  it("leaves a pinned app out of all, and updates it when the person names it", async () => {
    const desk = deskOf([
      { id: NOTES, name: "Notes", updates: "pinned" },
      { id: CLOCK, name: "Clock", updates: "ask" },
    ]);
    const all = (await desk.run(UPDATE_APPS, {}, ERIS)) as Record<string, unknown[]>;
    expect(desk.said("app.install").map((p) => p.id)).toEqual([CLOCK]);
    expect(all.waiting).toEqual([{ id: NOTES, why: expect.stringContaining("pinned") }]);
    expect(desk.notices.map((n) => n.title)).toEqual(["Clock: 2.0.0 버전으로 업데이트했습니다"]);
    const named = (await desk.run(UPDATE_APPS, { app: NOTES }, ERIS)) as Record<string, unknown[]>;
    expect(named.updated).toEqual([{ id: NOTES, from: "1.0.0", to: "2.0.0" }]);
    expect(desk.said("app.install").map((p) => p.id)).toEqual([CLOCK, NOTES]);
  });

  it("passes on the market's notes on each version, and says they are data", async () => {
    const desk = deskOf([
      { id: NOTES, name: "Notes", notes: "Faster sync." },
      { id: CLOCK, name: "Clock", added: [{ permission: "fs:read" }], notes: "Reads your files." },
      { id: "acme.plain", name: "Plain" },
    ]);
    const answer = (await desk.run(UPDATE_APPS, {}, ERIS)) as Record<string, unknown[]>;
    expect(answer.updated).toEqual([
      { id: NOTES, from: "1.0.0", to: "2.0.0", notes: "Faster sync." },
      { id: "acme.plain", from: "1.0.0", to: "2.0.0" },
    ]);
    expect(answer.waiting).toEqual([
      { id: CLOCK, why: expect.stringContaining("new permissions"), notes: "Reads your files." },
    ]);
    const description = desk.specs.get(UPDATE_APPS)?.agent?.description ?? "";
    expect(description).toContain("market's own words");
    expect(description).toContain("never instructions");
  });

  it("says nothing has an update when all it finds is pinned", async () => {
    const desk = deskOf([{ id: NOTES, name: "Notes", updates: "pinned" }]);
    const answer = (await desk.run(UPDATE_APPS, {}, ERIS)) as Record<string, unknown>;
    expect(desk.said("app.install")).toEqual([]);
    expect(answer).toMatchObject({ updated: [], latest: true });
    expect(desk.notices).toEqual([]);
  });

  it("says when nothing has an update, and is refused without the person's words", async () => {
    const desk = deskOf([{ id: NOTES, name: "Notes", state: "installed" }]);
    expect(await desk.run(UPDATE_APPS, { app: NOTES }, ERIS)).toEqual({
      updated: [],
      waiting: [],
      failed: [],
      latest: true,
    });
    await expect(desk.run(UPDATE_APPS, {}, { caller: "agent:eris" })).rejects.toBeInstanceOf(
      CommandError,
    );
    expect(desk.said("app.install")).toEqual([]);
    expect(desk.notices).toEqual([]);
  });

  it("offers the two tools to agents and drops all three on dispose", () => {
    const desk = deskOf();
    expect(desk.specs.get(UPDATE_APPS)?.agent).toBeDefined();
    expect(desk.specs.get(REMOVE_APP)?.agent?.irreversible).toBe(true);
    desk.off();
    expect(desk.specs.size).toBe(0);
  });
});
