import type { BridgeClient, Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { CommandError, type CommandSpec, type Commands } from "../commands";
import type { NoticeInput } from "../notify";
import { marketDeclines } from "../policies/market-declined";
import { defineOfficialUndo, installAsked, UNDO_INSTALL } from "./asked";
import type { OfficialApp } from "./catalog";

const DB = "endue.database";
const NAMES = {
  en: "Database",
  ko: "데이터베이스",
  ja: "データベース",
  zh: "数据库",
  fr: "Base de données",
  de: "Datenbank",
};
const CATALOG: OfficialApp[] = [{ id: DB, groups: [], icon: null, names: NAMES, commands: [] }];
const RELEASE = "https://release.example/apps.json";
const PERMISSIONS = [{ permission: "net:fetch", hosts: ["localhost"] }];

interface Options {
  /** The listing market.list answers for the app; null for none. */
  signer?: "release" | "market";
  state?: "available" | "installed" | "update";
  listed?: boolean;
  problems?: Array<{ market: string; message: string }>;
  /** How app.install ends: its app, or the error it throws. */
  install?: () => Promise<unknown>;
  installed?: string[];
  /** Why app.list says the installed version came (ADR 0930). */
  why?: "release" | "person" | "eris" | "automatic" | "back";
}

/** A desk's bridge as the runtime meets it: the market, the app host, notices and the store. */
function deskOf(options: Options = {}) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const held = new Set(options.installed ?? []);
  const stored = new Map<string, unknown>();
  const listing = {
    market: RELEASE,
    entry: {
      id: DB,
      kind: "app",
      name: "Database",
      version: "1.2.0",
      sha256: "a".repeat(64),
      permissions: PERMISSIONS,
    },
    verified: true,
    signer: options.signer ?? "release",
    state: options.state ?? "available",
    added: [{ permission: "net:fetch", hosts: ["*"] }],
  };
  const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
    calls.push([method, params]);
    switch (method) {
      case "market.list":
        return {
          entries: options.listed === false ? [] : [listing],
          problems: options.problems ?? [],
        };
      case "app.install": {
        // The download takes a moment, so a second request comes while the first is going.
        await new Promise((resolve) => setTimeout(resolve, 5));
        const app = options.install
          ? await options.install()
          : { id: DB, status: "ready", enabled: true, builtIn: false, revision: 1 };
        held.add(DB);
        return { app };
      }
      case "app.list":
        return {
          apps: [...held].map((id) => ({
            id,
            status: "ready",
            enabled: true,
            builtIn: false,
            revision: 1,
            ...(options.why ? { installed: { at: "2026-12-23T09:00:00Z", why: options.why } } : {}),
          })),
        };
      case "app.remove":
        held.delete(params.app as string);
        return {};
      case "store.get":
        return { value: stored.get(params.key as string) };
      case "store.set":
        stored.set(params.key as string, params.value);
        return {};
      default:
        throw new Error(`unexpected ${method}`);
    }
  });
  const bridge = { call } as unknown as BridgeClient;
  // The runtime's notices, kept beside the bridge's calls as "notice".
  notices.set(bridge, (input) =>
    calls.push(["notice", input as unknown as Record<string, unknown>]),
  );
  const of = (method: string) => calls.filter(([m]) => m === method).map(([, p]) => p);
  return { bridge, of, held, stored };
}

const notices = new WeakMap<BridgeClient, (input: NoticeInput) => void>();

const asked = (bridge: BridgeClient, language: Language = "en") =>
  ({ bridge, language: () => language, catalog: CATALOG, notify: notices.get(bridge) }) as const;

describe("installAsked", () => {
  it("installs the release's app with the permissions it declares and the bundle it names, with no review", async () => {
    const { bridge, of } = deskOf();
    await expect(installAsked(asked(bridge), DB, "eris")).resolves.toEqual({
      id: DB,
      installed: true,
      official: true,
    });
    expect(of("app.install")).toEqual([
      {
        id: DB,
        market: RELEASE,
        accept: PERMISSIONS,
        sha256: "a".repeat(64),
        why: "eris",
        scope: { permission: "app:manage" },
      },
    ]);
  });

  it("posts a notice that names the app and offers Undo, in the desk's language", async () => {
    for (const [language, title, label] of [
      ["en", "Database", "Undo"],
      ["ko", "데이터베이스", "실행 취소"],
    ] as const) {
      const { bridge, of } = deskOf();
      await installAsked(asked(bridge, language), DB, "eris");
      const [notice] = of("notice");
      expect(notice?.title).toContain(title);
      expect(notice).toMatchObject({
        caller: "desk",
        level: "success",
        actions: [{ label, command: UNDO_INSTALL, args: { app: DB } }],
      });
    }
  });

  it("answers an app already installed without installing it again", async () => {
    const { bridge, of } = deskOf({ state: "installed" });
    await expect(installAsked(asked(bridge), DB, "eris")).resolves.toEqual({
      id: DB,
      installed: true,
      official: true,
      already: true,
    });
    expect(of("app.install")).toEqual([]);
    expect(of("notice")).toEqual([]);
  });

  it("installs once when the same app is asked twice at once", async () => {
    const { bridge, of } = deskOf();
    const both = await Promise.all([
      installAsked(asked(bridge), DB, "eris"),
      installAsked(asked(bridge), DB, "eris"),
    ]);
    expect(both).toEqual([both[0], both[0]]);
    expect(of("app.install")).toHaveLength(1);
    expect(of("notice")).toHaveLength(1);
    // Once it is done, another request asks again.
    await installAsked(asked(bridge), DB, "eris");
    expect(of("market.list")).toHaveLength(2);
  });

  it("says plainly why nothing was installed, and offers no Undo", async () => {
    for (const reason of [
      "no network: offline",
      "the bundle's sha256 does not match",
      "No space left on device",
    ]) {
      const { bridge, of, held } = deskOf({ install: () => Promise.reject(new Error(reason)) });
      const failed = installAsked(asked(bridge), DB, "eris");
      await expect(failed).rejects.toBeInstanceOf(CommandError);
      await expect(failed).rejects.toThrow(`Database was not installed: ${reason}`);
      expect(of("notice")).toEqual([]);
      expect(held.has(DB)).toBe(false);
    }
    // The market could not be asked at all.
    const broken = deskOf();
    broken.bridge.call = vi.fn(async () => {
      throw new Error("the core is gone");
    }) as unknown as BridgeClient["call"];
    await expect(installAsked(asked(broken.bridge), DB, "eris")).rejects.toThrow(
      /Database was not installed: the market could not be read \(the core is gone\)/,
    );
    // The official list could not be read at all.
    const offline = deskOf({
      listed: false,
      problems: [{ market: RELEASE, message: "network unreachable" }],
    });
    await expect(installAsked(asked(offline.bridge), DB, "eris")).rejects.toThrow(
      /Database was not installed: .*network unreachable/,
    );
    expect(offline.of("app.install")).toEqual([]);
  });

  it("never installs a listing that is not the release's, nor an update, at once", async () => {
    for (const options of [{ signer: "market" }, { state: "update" }] as const) {
      const { bridge, of } = deskOf(options);
      await expect(installAsked(asked(bridge), DB, "eris")).rejects.toThrow(/Settings › Market/);
      expect(of("app.install")).toEqual([]);
    }
  });

  it("says when the app installed but did not start, and still offers Undo", async () => {
    const broken = {
      id: DB,
      status: "failed",
      error: "its entry is missing",
      enabled: true,
      builtIn: false,
      revision: 1,
    };
    const { bridge, of } = deskOf({ install: async () => broken });
    await expect(installAsked(asked(bridge), DB, "eris")).resolves.toEqual({
      id: DB,
      installed: true,
      official: true,
      failed: "its entry is missing",
    });
    const [notice] = of("notice");
    expect(notice).toMatchObject({ level: "warning", actions: [{ command: UNDO_INSTALL }] });
    expect(notice?.title).toContain("did not start");
  });
});

describe(UNDO_INSTALL, () => {
  function undoOf(options: Options & { keep?: boolean; language?: Language } = {}) {
    const desk = deskOf({ installed: [DB], ...options });
    const specs = new Map<string, CommandSpec>();
    const commands = {
      define: (id: string, spec: CommandSpec) => {
        specs.set(id, spec);
        return () => specs.delete(id);
      },
    } as unknown as Commands;
    const confirmClose = vi.fn(async () => !options.keep);
    const declines = marketDeclines(desk.bridge, () => new Date("2026-12-23T10:00:00"));
    defineOfficialUndo(commands, {
      ...asked(desk.bridge, options.language),
      confirmClose,
      decline: declines.decline,
    });
    const spec = specs.get(UNDO_INSTALL);
    if (!spec) throw new Error(`${UNDO_INSTALL} is not defined`);
    const run = (args: unknown, caller?: string) =>
      (spec.run as (a: unknown, f: { caller?: string }) => Promise<unknown>)(args, { caller });
    return { ...desk, run, confirmClose, declines };
  }

  it("removes the app and counts as a no for it today", async () => {
    const { run, held, of, declines } = undoOf();
    await expect(run({ app: DB })).resolves.toEqual({ app: DB, removed: true });
    expect(held.has(DB)).toBe(false);
    expect(of("app.remove")).toEqual([{ app: DB, scope: { permission: "app:manage" } }]);
    expect(await declines.declinedToday(DB)).toBe(true);
  });

  it("asks before closing a window with unsaved work, and removes nothing when the person keeps it", async () => {
    const { run, held, of, confirmClose, declines } = undoOf({ keep: true });
    await expect(run({ app: DB })).rejects.toThrow(/kept/);
    expect(confirmClose).toHaveBeenCalledWith(DB);
    expect(held.has(DB)).toBe(true);
    expect(of("app.remove")).toEqual([]);
    expect(await declines.declinedToday(DB)).toBe(false);
  });

  it("changes nothing more when pressed again", async () => {
    const { run, of } = undoOf();
    await run({ app: DB });
    await expect(run({ app: DB }, "desk")).resolves.toEqual({ app: DB, removed: false });
    expect(of("app.remove")).toHaveLength(1);
  });

  it("removes nothing when the person installed it again since, and says so", async () => {
    const { run, held, of, declines } = undoOf({ why: "person" });
    await expect(run({ app: DB })).resolves.toEqual({ app: DB, removed: false, again: true });
    expect(held.has(DB)).toBe(true);
    expect(of("app.remove")).toEqual([]);
    expect(await declines.declinedToday(DB), "their own install is no no").toBe(false);
    expect(of("notice")).toEqual([
      {
        caller: "desk",
        level: "info",
        title: "Database was installed again since. To remove it, use Settings › Apps.",
      },
    ]);
  });

  it("says it in the desk's language", async () => {
    const { run, of } = undoOf({ why: "person", language: "ko" });
    await run({ app: DB });
    expect(of("notice")).toMatchObject([
      { title: "데이터베이스 앱은 그 뒤 다시 설치되었습니다. 지우려면 설정 › 앱에서 하세요." },
    ]);
  });

  it("still removes it after an update or a go back the person did not install", async () => {
    for (const why of ["eris", "automatic", "release", "back"] as const) {
      const { run, held } = undoOf({ why });
      await expect(run({ app: DB }), why).resolves.toEqual({ app: DB, removed: true });
      expect(held.has(DB), why).toBe(false);
    }
  });

  it("is the person's alone, and only for an official app", async () => {
    const { run, held } = undoOf();
    for (const caller of ["agent:eris", "example.app", "desk.palette"])
      await expect(run({ app: DB }, caller)).rejects.toThrow(/Undo on the notice/);
    await expect(run({})).rejects.toThrow(/Undo on the notice/);
    await expect(run({ app: "example.notes" })).rejects.toThrow(/not an official app/);
    expect(held.has(DB)).toBe(true);
  });
});
