// `desk.apps.submit` (ADR 0967): the person's submission of an app made on the desk tries and packs
// it as the export does, from one reading, and asks the core to send that bundle: the digest tried
// and the sha256 looked at go with it. While something looks private nothing is sent without
// `yes`; the market is the one named or else the setting's; an agent or an app cannot run it.
import type {
  AppExportResult,
  AppSourceResult,
  AppSubmitResult,
  AppTrialResult,
} from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { CommandSpec } from "../commands";
import { appOf, readMake } from "./model";
import { marketOf, mountAppSubmit, SUBMIT_APP, submitApp } from "./submit";

const DIGEST = "d".repeat(64);
const SHA = "a".repeat(64);
const MARKET = "http://127.0.0.1:8790/";

function source(): AppSourceResult {
  const made = readMake({ name: "Todo", html: "<ul></ul>", js: "desk.on('add', () => 1);" });
  const { manifest, files } = appOf(made, "local.todo", "en", {
    width: 480,
    height: 560,
    icon: "tasks",
  });
  return { app: "local.todo", version: "0.1.0", manifest, files, versions: [], digest: DIGEST };
}

const passed = (): AppTrialResult => ({
  app: "local.todo",
  report: { problems: [], blank: false, answers: [] },
  image: "iVBORw0KGgo=",
  width: 480,
  height: 560,
});

const exported = (looks: AppExportResult["private"] = []): AppExportResult => ({
  id: "acme.todo",
  bundle: '{"format":"desk-app/1"}',
  sha256: SHA,
  size: 23,
  files: 2,
  private: looks,
});

const SUBMITTED: AppSubmitResult = {
  id: "acme.todo",
  sha256: SHA,
  size: 23,
  posted: `${MARKET}submissions`,
  state: "listed",
  version: "0.1.0",
};

const MAIL = { file: "ui/app.js", line: 1, kind: "mail" as const, text: "ana@example.org" };

/** A core whose app.export finds `looks`, and that keeps every call. */
function core(looks: AppExportResult["private"] = [], trial = passed) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    call: async (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      if (method === "app.source") return source();
      if (method === "app.trial") return trial();
      if (method === "app.export") return exported(looks);
      if (method === "app.submit") return SUBMITTED;
      throw new Error(`unexpected ${method}`);
    },
  } as never as { calls: Array<[string, Record<string, unknown>]>; call: never };
}

const deps = (c: ReturnType<typeof core>) => ({ core: c, lang: () => "en" as const });
const methods = (c: ReturnType<typeof core>) => c.calls.map(([method]) => method);

describe("submitting an app made on the desk", () => {
  it("sends the bundle looked at, with the digest tried, to the market", async () => {
    const c = core();
    const sent = await submitApp(deps(c), "local.todo", "acme.todo", MARKET, false);
    expect(methods(c)).toEqual(["app.source", "app.trial", "app.export", "app.submit"]);
    expect(c.calls[3]?.[1]).toEqual({
      app: "local.todo",
      id: "acme.todo",
      tried: DIGEST,
      sha256: SHA,
      market: MARKET,
      scope: { permission: "app:manage" },
    });
    expect(sent).toEqual({ sent: true, ...SUBMITTED });
  });

  it("sends nothing while something looks private, until the person says yes", async () => {
    const c = core([MAIL]);
    const held = await submitApp(deps(c), "local.todo", "acme.todo", MARKET, false);
    expect(held).toEqual({ sent: false, id: "acme.todo", sha256: SHA, private: [MAIL] });
    expect(methods(c)).not.toContain("app.submit");
    const again = core([MAIL]);
    const sent = await submitApp(deps(again), "local.todo", "acme.todo", MARKET, true);
    expect(sent).toMatchObject({ sent: true, state: "listed" });
    expect(again.calls.at(-1)?.[1]).toMatchObject({ sha256: SHA, tried: DIGEST });
  });

  it("sends nothing when the trial refuses the page", async () => {
    const c = core([], () => ({ ...passed(), report: { problems: [], blank: true } }));
    await expect(submitApp(deps(c), "local.todo", "acme.todo", MARKET, true)).rejects.toThrow(
      /did not pass the trial/,
    );
    expect(methods(c)).not.toContain("app.export");
    expect(methods(c)).not.toContain("app.submit");
  });

  it("reads the setting's market only when it holds words", () => {
    expect(marketOf(` ${MARKET} `)).toBe(MARKET);
    for (const value of ["", "   ", undefined, null, 8790, [MARKET]])
      expect(marketOf(value)).toBeUndefined();
  });
});

describe("the command", () => {
  function mounted(setting?: string, looks: AppExportResult["private"] = []) {
    const c = core(looks);
    const specs = new Map<string, CommandSpec>();
    const define = (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => {};
    };
    mountAppSubmit({ define }, { ...deps(c), market: () => setting });
    const spec = specs.get(SUBMIT_APP);
    if (!spec) throw new Error("not defined");
    return { c, spec };
  }

  it("sends to the market named, or else the setting's, for the person's callers", async () => {
    const { c, spec } = mounted("http://127.0.0.1:9000/");
    for (const caller of [undefined, "desk", "desk.palette", "palette", "cli"]) {
      const answer = await spec.run(
        { app: "local.todo", id: "acme.todo", market: MARKET },
        { caller },
      );
      expect(answer).toEqual({ sent: true, ...SUBMITTED });
    }
    expect(c.calls.at(-1)?.[1]).toMatchObject({ market: MARKET });
    await spec.run({ app: "local.todo", id: "acme.todo" }, {});
    expect(c.calls.at(-1)?.[1]).toMatchObject({ market: "http://127.0.0.1:9000/" });
    expect(typeof spec.title === "function" ? spec.title() : spec.title).toBe(
      "Submit an app to a market",
    );
  });

  it("holds what looks private for the caller unless yes is given", async () => {
    const { c, spec } = mounted(undefined, [MAIL]);
    const held = await spec.run(
      { app: "local.todo", id: "acme.todo", market: MARKET },
      { caller: "cli" },
    );
    expect(held).toMatchObject({ sent: false, private: [MAIL] });
    const sent = await spec.run(
      { app: "local.todo", id: "acme.todo", market: MARKET, yes: true },
      {},
    );
    expect(sent).toMatchObject({ sent: true });
    expect(methods(c).filter((m) => m === "app.submit")).toHaveLength(1);
  });

  it("is not an agent's or an app's to run, and names what it needs", async () => {
    const { c, spec } = mounted();
    const run = (args: unknown, caller?: string) =>
      Promise.resolve().then(() => spec.run(args, caller === undefined ? {} : { caller }));
    for (const caller of ["agent:eris", "local.todo", "example.notes"]) {
      await expect(
        run({ app: "local.todo", id: "acme.todo", market: MARKET }, caller),
      ).rejects.toThrow(/the person's/);
    }
    await expect(run({})).rejects.toThrow(/endue app submit <app> <id>/);
    await expect(run({ app: "local.todo", id: "acme.todo", market: 8790 })).rejects.toThrow(
      /endue app submit/,
    );
    await expect(run({ app: "local.todo", id: "acme.todo" })).rejects.toThrow(/desk.market.submit/);
    expect(c.calls).toEqual([]);
    expect(spec.agent).toBeUndefined();
  });
});
