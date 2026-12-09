// @vitest-environment jsdom
// The two commands: measurements reads what was kept, and measure runs only with the person's yes.
import "./english";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wireCommands } from "../ui/commands.js";
import { manifest } from "./live-harness.js";
import { GB, type Measuring, mountMeasure, QWEN } from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  document.body.replaceChildren();
  await mounted?.close();
  mounted = undefined;
});

const OTHER = { name: "Other 4B", size: 2.6 * GB };

function commands(mount: Measuring) {
  const handlers = new Map<string, (args?: unknown) => Promise<unknown>>();
  const on = (id: string, run: (args?: unknown) => Promise<unknown>) => handlers.set(id, run);
  wireCommands({ commands: { on } }, mount.app as never);
  return (name: string, args?: unknown) => {
    const run = handlers.get(`endue.local-models.${name}`);
    if (!run) throw new Error(`no command ${name}`);
    return run(args);
  };
}

describe("the commands", () => {
  it("measurements only reads, and measure is held for the person", async () => {
    const declared = (name: string) =>
      manifest().contributes.commands.find(
        ({ id }: { id: string }) => id === `endue.local-models.${name}`,
      );
    expect(declared("measurements")).toMatchObject({ agent: true, readOnly: true });
    expect(declared("measurements").irreversible).toBeUndefined();
    expect(declared("measure")).toMatchObject({ agent: true, irreversible: true });
    expect(declared("measure").readOnly).toBeUndefined();
    expect(declared("measure").args.required).toEqual(["model"]);
    expect(declared("measurements").args.required).toBeUndefined();

    const show = vi.fn();
    mounted = await mountMeasure({ files: [QWEN, OTHER], show });
    const { app, bridge, kept } = mounted;
    const run = commands(mounted);
    const libraryKey = `org/repo/${mounted.file().file}`;
    expect(await run("measurements")).toMatchObject({ measurements: [] });

    // With nothing to ask, the core's yes is enough: the record is the answer.
    const record = await run("measure", { model: libraryKey });
    expect(record).toMatchObject({ outcome: "done", prompts: [{ id: "short" }, { id: "long" }] });
    expect(Object.values(kept())[0].records).toEqual([record]);
    await run("measure", { model: OTHER.name });

    const before = bridge.calls.length;
    const all = (await run("measurements")) as { measurements: Record<string, unknown>[] };
    expect(all.measurements).toHaveLength(2);
    const one = (await run("measurements", { model: libraryKey })) as typeof all;
    expect(one.measurements).toEqual([
      expect.objectContaining({ name: QWEN.name, record, settings: expect.any(Object) }),
    ]);
    const asked = bridge.calls.slice(before).map(({ method }) => method);
    expect(asked.filter((method) => /^(proc|net)\./.test(method))).toEqual([]);

    // With a reason to ask, nothing starts before the dialog is answered.
    bridge.machine.outputs["/usr/bin/pmset -g batt"] = "Now drawing from 'Battery Power'\n";
    const engines = mounted.spawns("llama-server").length;
    const held = run("measure", { model: libraryKey });
    const refused = expect(held).rejects.toThrow(/not measured/i);
    await vi.waitFor(() => expect(document.querySelector("[role='dialog']")).not.toBeNull());
    expect(show).toHaveBeenCalled();
    await new Promise((done) => setTimeout(done, 100));
    expect(mounted.spawns("llama-server")).toHaveLength(engines);

    // A second call while the first waits is refused, and opens no second dialog.
    await expect(run("measure", { model: OTHER.name })).rejects.toThrow(/Qwen3 4B/);
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);

    const cancel = [...document.querySelectorAll("[role='dialog'] button")].find(
      (b) => b.textContent?.trim() === "Cancel",
    );
    (cancel as HTMLButtonElement).click();
    await refused;
    expect(mounted.spawns("llama-server")).toHaveLength(engines);
    expect(app.S.get().measuring).toBeNull();
    await expect(run("measure", { model: "nothing" })).rejects.toThrow(/nothing/);
  }, 20_000);
});
