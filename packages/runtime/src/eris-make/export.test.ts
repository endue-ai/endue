// `desk.apps.export` (ADR 0961): the person's export of an app made on the desk tries the page of
// the app's current files with their digest, then asks the core for the bundle with that digest; a
// refused trial or a desk that cannot open the page exports nothing and says why; an agent or an
// app cannot run it; and the answer is the core's, with the trial's picture for the person to see.
import type { AppExportResult, AppSourceResult, AppTrialResult } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { CommandSpec } from "../commands";
import { EXPORT_APP, exportApp, mountAppExport } from "./export";
import { appOf, readMake } from "./model";

const DIGEST = "d".repeat(64);
const PNG = "iVBORw0KGgo=";

function source(): AppSourceResult {
  const made = readMake({
    name: "Todo",
    html: "<ul id=tasks></ul>",
    js: "desk.on('add-task', () => 1);",
    commands: [{ name: "add-task", title: "Add a task" }],
  });
  const { manifest, files } = appOf(made, "local.todo", "en", {
    width: 480,
    height: 560,
    icon: "tasks",
  });
  return { app: "local.todo", version: "0.1.0", manifest, files, versions: [], digest: DIGEST };
}

const passed = (): AppTrialResult => ({
  app: "local.todo",
  report: { problems: [], blank: false, answers: ["local.todo.add-task"] },
  image: PNG,
  width: 480,
  height: 560,
  picture: "/data/builds/.pictures/local.todo.png",
});

const EXPORTED: AppExportResult = {
  id: "acme.todo",
  bundle: '{"format":"desk-app/1"}',
  sha256: "a".repeat(64),
  size: 23,
  files: 2,
  private: [{ file: "ui/app.js", line: 1, kind: "mail", text: "ana@example.org" }],
  picture: "/data/builds/.pictures/local.todo.png",
};

/** A core whose app.trial answers `trial`, and that keeps every call. */
function core(trial: () => Promise<AppTrialResult>) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    call: async (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      if (method === "app.source") return source();
      if (method === "app.trial") return trial();
      if (method === "app.export") return EXPORTED;
      throw new Error(`unexpected ${method}`);
    },
  } as never as { calls: Array<[string, Record<string, unknown>]>; call: never };
}

const deps = (c: ReturnType<typeof core>) => ({ core: c, lang: () => "en" as const });

describe("exporting an app made on the desk", () => {
  it("tries the page of its current files with their digest, then packs them with that digest", async () => {
    const c = core(async () => passed());
    const exported = await exportApp(deps(c), "local.todo", "acme.todo");
    const methods = c.calls.map(([method]) => method);
    expect(methods).toEqual(["app.source", "app.trial", "app.export"]);
    expect(c.calls[1]?.[1]).toMatchObject({ app: "local.todo", source: DIGEST });
    expect(c.calls[2]?.[1]).toEqual({
      app: "local.todo",
      id: "acme.todo",
      tried: DIGEST,
      scope: { permission: "app:manage" },
    });
    expect(exported).toMatchObject(EXPORTED);
    expect(exported.image).toEqual({
      src: `data:image/png;base64,${PNG}`,
      width: 480,
      height: 560,
    });
  });

  it("packs nothing when the trial refuses the page, and says why", async () => {
    const c = core(async () => ({ ...passed(), report: { problems: [], blank: true } }));
    await expect(exportApp(deps(c), "local.todo", "acme.todo")).rejects.toThrow(
      /did not pass the trial[\s\S]*showed nothing/,
    );
    expect(c.calls.map(([method]) => method)).not.toContain("app.export");
  });

  it("packs nothing on a desk that cannot open the page", async () => {
    const c = core(async () => {
      throw Object.assign(new Error("no shell"), { code: "unsupported" });
    });
    await expect(exportApp(deps(c), "local.todo", "acme.todo")).rejects.toThrow(
      /was not exported[\s\S]*cannot open a page/,
    );
    expect(c.calls.map(([method]) => method)).not.toContain("app.export");
  });
});

describe("the command", () => {
  function mounted() {
    const c = core(async () => passed());
    const specs = new Map<string, CommandSpec>();
    const off = mountAppExport({ define: (id, spec) => (specs.set(id, spec), () => {}) }, deps(c));
    const spec = specs.get(EXPORT_APP);
    if (!spec) throw new Error("not defined");
    return { c, spec, off };
  }

  it("answers the core's bundle without the picture's bytes, for the person's callers", async () => {
    const { spec } = mounted();
    for (const caller of [undefined, "desk", "desk.palette", "palette", "cli"]) {
      const answer = await spec.run({ app: "local.todo", id: "acme.todo" }, { caller });
      expect(answer).toEqual(EXPORTED);
    }
    expect(typeof spec.title === "function" ? spec.title() : spec.title).toBe(
      "Export an app for a market",
    );
  });

  it("is not an agent's or an app's to run, and names what it needs", async () => {
    const { c, spec } = mounted();
    for (const caller of ["agent:eris", "local.todo", "example.notes"]) {
      await expect(
        Promise.resolve().then(() => spec.run({ app: "local.todo", id: "acme.todo" }, { caller })),
      ).rejects.toThrow(/the person's/);
    }
    await expect(Promise.resolve().then(() => spec.run({}, {}))).rejects.toThrow(
      /endue app export <app> <id> <file>/,
    );
    expect(c.calls).toEqual([]);
    expect(spec.agent).toBeUndefined();
  });
});
