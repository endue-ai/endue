// The records: what is written under ~/.endue/local-models/measurements/, and which one a file shows.
import "./english";
import {
  closeSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  statSync,
  truncateSync,
  utimesSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { afterEach, describe, expect, it } from "vitest";
import schema from "../ui/measure/record.schema.json";
import { GB, type Measuring, mountMeasure, pathOf, QWEN, sysctl } from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const validate = new Ajv2020({ strict: true, allErrors: true, validateFormats: false }).compile(
  schema,
);
type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;

/** Where a word of the header's metadata lies in the file. */
function offsetOf(path: string, word: string) {
  const fd = openSync(path, "r");
  const bytes = Buffer.alloc(4096);
  readSync(fd, bytes, 0, bytes.length, 0);
  closeSync(fd);
  return bytes.indexOf(word);
}

/** Every copy of `value` with one field of it, however deep, taken out. */
function* without(value: unknown): Generator<unknown> {
  if (!isObject(value)) return;
  for (const [key, inner] of Object.entries(value)) {
    if (!Array.isArray(value)) {
      const { [key]: _gone, ...rest } = value;
      yield rest;
    }
    for (const less of without(inner))
      yield Array.isArray(value)
        ? value.map((item, i) => (String(i) === key ? less : item))
        : { ...value, [key]: less };
  }
}

describe("the records", () => {
  it("every record follows the committed schema", async () => {
    let critical = false;
    mounted = await mountMeasure({
      llama: {
        onChat() {
          if (critical) bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(4);
        },
      },
    });
    const { bridge, kept } = mounted;
    await mounted.run(mounted.config({ ctx: 4096 }));
    critical = true;
    await mounted.run(mounted.config({ ctx: 8192 }));

    const files = Object.entries(kept());
    expect(files.map(([name]) => name)).toEqual([
      expect.stringMatching(/^[0-9a-f]{16}-[0-9a-f]{8}\.json$/),
      expect.stringMatching(/^[0-9a-f]{16}-[0-9a-f]{8}\.json$/),
    ]);
    const outcomes = files.map(([, file]) => file.records[0].outcome);
    expect(outcomes.sort()).toEqual(["done", "stopped"]);
    for (const [name, file] of files) {
      expect(validate(file), `${name}: ${JSON.stringify(validate.errors)}`).toBe(true);
      const lacking = [...without(file)];
      expect(lacking.length).toBeGreaterThan(25);
      for (const less of lacking) expect(validate(less), JSON.stringify(less)).toBe(false);
    }
    // Nothing says where the file lies.
    expect(JSON.stringify(files)).not.toMatch(/\.endue|models\//);
  });

  it("a record is found again after the file is moved, and not after the file changes", async () => {
    mounted = await mountMeasure();
    const { app, bridge, measure } = mounted;
    const scan = async () => {
      await app.local.scan();
      await measure.ready();
      return measure.verdict(app.S.get().local[0] as never).kind;
    };
    await mounted.run();
    expect(await scan()).toBe("measured");

    const path = join(bridge.root, ".endue/local-models/models/elsewhere/else/Other-name.gguf");
    mkdirSync(dirname(path), { recursive: true });
    renameSync(join(bridge.root, pathOf(QWEN)), path);
    expect(await scan()).toBe("measured");
    expect(app.S.get().local[0]?.file).toBe("Other-name.gguf");

    // One byte of the header, with the size and the time the file had.
    const { atime, mtime } = statSync(path);
    const license = offsetOf(path, "apache-2.0");
    expect(license).toBeGreaterThan(0);
    const put = (byte: string) => {
      const fd = openSync(path, "r+");
      writeSync(fd, byte, license);
      closeSync(fd);
      utimesSync(path, atime, mtime);
    };
    put("A");
    expect(await scan()).toBe("estimated");
    put("a");
    expect(await scan()).toBe("measured");

    truncateSync(path, 2.4 * GB);
    utimesSync(path, atime, mtime);
    expect(await scan()).toBe("estimated");
  });

  it("several records are kept and the newest for the same settings is shown", async () => {
    const speed = [10, 20, 30, 40];
    let run = 0;
    mounted = await mountMeasure({
      llama: { speeds: () => ({ prompt: 100, generation: speed[run] ?? 0 }) },
    });
    const { app, kept, measure } = mounted;
    const file = mounted.file();
    const [small, large] = [mounted.config({ ctx: 4096 }), mounted.config({ ctx: 8192 })];
    for (const config of [small, small, large, small]) {
      await mounted.run(config);
      run += 1;
    }
    const files = Object.values(kept());
    expect(files.map((f) => f.records.length).sort()).toEqual([1, 3]);
    const shown = (config: typeof small) => {
      const verdict = measure.verdict(
        app.S.get().local.find((m: { path: string }) => m.path === file.path) as never,
        config,
      );
      return verdict.record?.prompts[0]?.generationPerSecond;
    };
    expect(shown(small)).toBe(40);
    expect(shown(large)).toBe(30);
    // Reaching it from the network is no other setting; another thread count is.
    expect(shown({ ...small, lan: true })).toBe(40);
    expect(shown({ ...small, threads: 3 })).toBeUndefined();
  });
});
