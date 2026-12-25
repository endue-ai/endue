// A run that something gets in the way of: each ends with no server left, nothing kept that was not
// measured, and a sentence that says what happened.
import "./english";
import { mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../ui/measure/record.schema.json";
import {
  FOLDER,
  GB,
  type Measuring,
  mountMeasure,
  pathOf,
  QWEN,
  sysctl,
} from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const OTHER = { name: "Other 4B", size: 2.6 * GB };

/** A run that has reached its nth request, which waits for `go`. */
async function upTo(n: number, options: Parameters<typeof mountMeasure>[0] = {}) {
  let reached = false;
  let go = () => {};
  const gate = new Promise<void>((done) => {
    go = done;
  });
  mounted = await mountMeasure({
    ...options,
    llama: {
      ...(options.llama || {}),
      async onChat(at) {
        if (at !== n) return;
        reached = true;
        await gate;
      },
    },
  });
  const { measure } = mounted;
  const running = measure.run(mounted.file());
  // Its end is looked at later.
  running.catch(() => {});
  await vi.waitFor(() => expect(reached).toBe(true), { timeout: 8000 });
  return { ...mounted, running, go };
}

/** Nothing is left of a run but what was kept before it. */
async function nothingLeft(mount: Measuring, kept = {}) {
  expect(mount.engines()).toBe(0);
  await vi.waitFor(() => expect(mount.bridge.running()).toEqual([]));
  expect(mount.app.S.get().engines).toEqual([]);
  expect(mount.app.S.get().measuring).toBeNull();
  expect(mount.kept()).toEqual(kept);
}

/** Kill the one model's server, as another program or the OS would. */
async function kill({ app, bridge }: Pick<Measuring, "app" | "bridge">) {
  const [engine] = app.S.get().engines;
  const scope = { permission: "proc:spawn", commands: ["llama-server"] };
  await bridge.call("proc.kill", { procId: engine?.procId, signal: "kill", scope });
}

describe("a run that something gets in the way of", () => {
  it("an engine that is not installed says how to install it", async () => {
    mounted = await mountMeasure({ llama: false });
    const { app, measure } = mounted;
    await expect(measure.run(mounted.file())).rejects.toThrow(/llama-server is not installed/);
    await nothingLeft(mounted);
    // To a person, beside the file.
    await measure.begin(mounted.file(), mounted.config());
    expect(app.S.get().measureError).toEqual({
      path: mounted.file().path,
      error: expect.objectContaining({
        message: expect.stringMatching(/was not measured. llama-server is not installed/),
      }),
    });
  });

  it("an engine that dies while it loads keeps nothing", async () => {
    mounted = await mountMeasure({ llama: { loadMs: 60_000 } });
    const running = mounted.measure.run(mounted.file());
    const failed = expect(running).rejects.toThrow(/llama-server ended/);
    await vi.waitFor(() => expect(mounted?.engines()).toBe(1));
    await vi.waitFor(() => expect(mounted?.app.S.get().engines[0]?.procId).toBeTruthy());
    await kill(mounted);
    await failed;
    await nothingLeft(mounted);
  });

  it("an engine that dies while it answers keeps nothing", async () => {
    const mount = await upTo(1);
    const failed = expect(mount.running).rejects.toThrow(/engine stopped/i);
    await kill(mount);
    await failed;
    await nothingLeft(mount);
  });

  it("a model that is ejected meanwhile keeps nothing, and says so", async () => {
    const mount = await upTo(2);
    const failed = expect(mount.running).rejects.toThrow(/ejected while it was measured/);
    const [engine] = mount.app.S.get().engines;
    await mount.app.local.eject(engine?.id ?? "");
    await failed;
    await nothingLeft(mount);
  });

  it("a file that changes or goes meanwhile keeps nothing", async () => {
    const changes = [
      (path: string) => utimesSync(path, new Date(), new Date(Date.now() + 60_000)),
      (path: string) => renameSync(path, `${path}.away`),
    ];
    for (const change of changes) {
      const mount = await upTo(5);
      const failed = expect(mount.running).rejects.toThrow(/changed while it was measured/);
      change(join(mount.bridge.root, pathOf(QWEN)));
      mount.go();
      await failed;
      await nothingLeft(mount);
      await mount.close();
    }
  }, 20_000);

  it("a file that is gone before the run starts no engine", async () => {
    mounted = await mountMeasure();
    const file = mounted.file();
    rmSync(join(mounted.bridge.root, pathOf(QWEN)));
    await expect(mounted.measure.run(file, mounted.config())).rejects.toThrow(/not there any more/);
    expect(mounted.spawns("llama-server")).toEqual([]);
    await nothingLeft(mounted);
  });

  it("memory that is short before the run starts no engine", async () => {
    mounted = await mountMeasure({ outputs: { "/usr/sbin/sysctl": sysctl(4) } });
    await expect(mounted.measure.run(mounted.file())).rejects.toThrow(/nothing was loaded/);
    expect(mounted.spawns("llama-server")).toEqual([]);
    await nothingLeft(mounted);
  });

  it("only one run at a time, and the file it measures is nobody else's", async () => {
    const mount = await upTo(0, { files: [QWEN, OTHER] });
    const { app, measure } = mount;
    for (const name of [QWEN.name, OTHER.name])
      await expect(measure.run(mount.file(name))).rejects.toThrow(/Qwen3 4B is being measured/);
    expect(await app.local.load(mount.file())).toBeUndefined();
    expect(mount.spawns("llama-server")).toHaveLength(1);
    expect(app.S.get().models).toEqual([]);
    mount.go();
    expect((await mount.running)?.record.outcome).toBe("done");
    expect(mount.engines()).toBe(0);
  });

  it("two presses at once start one run", async () => {
    mounted = await mountMeasure();
    const { measure } = mounted;
    const [one, two] = await Promise.allSettled([
      measure.run(mounted.file()),
      measure.run(mounted.file()),
    ]);
    expect([one.status, two.status]).toEqual(["fulfilled", "rejected"]);
    expect(mounted.spawns("llama-server")).toHaveLength(1);
    expect(Object.values(mounted.kept())[0].records).toHaveLength(1);
  });

  it("a model that is loaded is ejected first, and measured cold", async () => {
    mounted = await mountMeasure();
    await mounted.app.local.load(mounted.file());
    expect(mounted.engines()).toBe(1);
    await mounted.run();
    expect(mounted.spawns("llama-server")).toHaveLength(2);
    expect(mounted.engines()).toBe(0);
  });

  it("a page that closes ends its run", async () => {
    const mount = await upTo(3);
    await mount.close();
    expect(await mount.running).toBeUndefined();
    await nothingLeft(mount);
  });
});

describe("records that cannot be read", () => {
  it("are left as they are, and the next run's go beside them", async () => {
    const spoils: [string, (text: string) => string][] = [
      ["cut", (text) => text.slice(0, text.length >> 1)],
      ["another version's", (text) => text.replace('"version": 1', '"version": 2')],
      ["edited by hand", (text) => text.replace(/"estimateBytes": \d+/, '"estimateBytes": "x"')],
      ["empty", () => ""],
      ["no object", () => "[null]"],
    ];
    for (const [how, spoil] of spoils) {
      mounted = await mountMeasure();
      const { app, bridge, measure } = mounted;
      await mounted.run();
      const [name = ""] = Object.keys(mounted.kept());
      const path = join(bridge.root, FOLDER, name);
      const spoilt = spoil(readFileSync(path, "utf8"));
      writeFileSync(path, spoilt);

      await measure.refresh();
      expect(app.S.get().measurements, how).toEqual([]);
      expect(measure.verdict(mounted.file()).kind, how).toBe("estimated");

      const record = await mounted.run();
      await mounted.run();
      expect(readFileSync(path, "utf8"), how).toBe(spoilt);
      const beside = JSON.parse(readFileSync(path.replace(".json", "-2.json"), "utf8"));
      expect(beside.records, how).toHaveLength(2);
      expect(beside.records[0], how).toEqual(record);
      expect(measure.verdict(mounted.file()).kind, how).toBe("measured");
      await mounted.close();
    }
  }, 30_000);

  it("a folder among the records is no record", async () => {
    mounted = await mountMeasure();
    mkdirSync(join(mounted.bridge.root, FOLDER, "notes.json"), { recursive: true });
    await mounted.measure.refresh();
    expect(mounted.app.S.get().measurements).toEqual([]);
  });
});

describe("what this computer does not say", () => {
  const validate = new Ajv2020({ strict: true, validateFormats: false }).compile(schema);
  const unread = {
    memory: { peakBytes: null, lowestFreeBytes: null, pressure: null },
    conditions: { power: null, thermalBefore: null, thermalAfter: null },
  };

  it("is null in the record, never a guess", async () => {
    mounted = await mountMeasure({
      outputs: {
        "/usr/sbin/sysctl": null,
        "/bin/ps": null,
        "/usr/bin/pmset -g batt": "Something else\n",
        "/usr/bin/pmset -g therm": null,
        "sysctl -n kern.osproductversion": null,
      },
    });
    const { measure } = mounted;
    const result = await measure.run(mounted.file());
    expect(result?.text).toBe("Measured: 44.6 tokens/s, memory not read");
    expect(result?.record).toMatchObject({
      ...unread,
      outcome: "done",
      conditions: { ...unread.conditions, os: null },
    });
    const [kept] = Object.values(mounted.kept());
    expect(validate(kept), JSON.stringify(validate.errors)).toBe(true);
    // The estimate's fit stays, and nothing is corrected by it.
    const { fit } = mounted.app.local.fitFor(mounted.file(), mounted.config());
    expect(measure.verdict(mounted.file())).toMatchObject({ kind: "measured", fit, error: null });
    expect(measure.correction().count).toBe(0);
  });

  it("the programs are asked for by a press alone, and once", async () => {
    mounted = await mountMeasure({ asks: true });
    const { bridge, measure } = mounted;
    const asked = () => bridge.calls.filter(({ method }) => method === "perm.request").length;
    expect((await mounted.run()).memory).toEqual(unread.memory);
    expect(asked()).toBe(0);

    await measure.begin(mounted.file(), mounted.config());
    expect(asked()).toBe(1);
    const [kept] = Object.values(mounted.kept());
    expect(kept.records).toHaveLength(2);
    expect(kept.records[1].memory.peakBytes).toBeGreaterThan(0);
    expect(kept.records[1].conditions.power).toBe("ac");
  });
});
