// A model's process ends when it is ejected, however far its load came, and leaves nothing behind.
import "./english";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngine, type Saved } from "../ui/engine.js";
import { createSockets } from "../ui/net.js";
import { createProcs } from "../ui/proc.js";
import { pathOf, putFile, QWEN } from "./model-files.js";
import { type EngineOptions, type NodeBridge, nodeBridge } from "./node-bridge.js";

const bridges: NodeBridge[] = [];
afterEach(() => {
  for (const bridge of bridges.splice(0)) bridge.close();
});

function page(llama: EngineOptions = {}, bridge?: NodeBridge) {
  const on = bridge ?? nodeBridge({ remap: new Map(), llama });
  if (!bridge) {
    bridges.push(on);
    putFile(on.root, QWEN);
  }
  let saved: Saved[] = [];
  const engine = createEngine({
    procs: createProcs(on),
    sockets: createSockets(on, { askForRemote: false }),
    program: () => "llama-server",
    endMs: 60,
    onChange: (list) => {
      saved = structuredClone(list.map(({ own: _own, ...rest }) => rest));
    },
  });
  const file = { path: `~/${pathOf(QWEN)}`, alias: "qwen", config: { ctx: 4096 } };
  return { engine, bridge: on, file, saved: () => saved };
}

describe("an engine's end", () => {
  it("a server that does not end when asked is killed", async () => {
    const { engine, bridge, file } = page({ deaf: true });
    const { id } = await engine.load(file);
    expect(bridge.running()).toEqual(["llama-server"]);
    await engine.eject(id);
    expect(bridge.running()).toEqual([]);
    expect(engine.list()).toEqual([]);
    const signals = bridge.calls
      .filter((c) => c.method === "proc.kill")
      .map((c) => c.params.signal);
    expect(signals).toEqual(["term", "kill"]);
  });

  it("a server ejected while it starts ends as soon as it has started", async () => {
    let open = () => {};
    const gate = new Promise<void>((done) => {
      open = done;
    });
    const { engine, bridge, file } = page({ gate });
    const loading = engine.load(file).catch((error: Error) => error.message);
    await vi.waitFor(() => expect(engine.list()).toHaveLength(1));
    const ejected = engine.eject(engine.list()[0]?.id ?? "");
    open();
    await ejected;
    expect(await loading).toBe("The model was ejected before it was ready.");
    expect(bridge.calls.filter((c) => c.method === "proc.spawn")).toHaveLength(1);
    expect(bridge.running()).toEqual([]);
    expect(engine.list()).toEqual([]);
  });

  it("a load given up rejects once its server is gone", async () => {
    const { engine, bridge, file } = page({ loadMs: 60_000 });
    const give = new AbortController();
    const loading = engine.load({ ...file, signal: give.signal });
    const rejected = expect(loading).rejects.toThrow();
    await vi.waitFor(() => expect(bridge.running()).toHaveLength(1));
    give.abort();
    await rejected;
    expect(bridge.running()).toEqual([]);
    expect(engine.list()).toEqual([]);
    await expect(engine.load({ ...file, signal: give.signal })).rejects.toThrow();
    expect(bridge.calls.filter((c) => c.method === "proc.spawn")).toHaveLength(1);
  });

  it("the next page ends what the one before was measuring, and keeps what it had loaded", async () => {
    const first = page();
    await first.engine.load({ ...first.file, measuring: true });
    await first.engine.load(first.file);
    const { bridge } = first;
    expect(bridge.running()).toHaveLength(2);

    const next = page({}, bridge);
    await next.engine.adopt(first.saved());
    await vi.waitFor(() => expect(bridge.running()).toHaveLength(1));
    expect(next.engine.list()).toMatchObject([{ state: "ready", port: 39282 }]);
    expect(next.engine.list()[0]?.measuring).toBeUndefined();
  });
});
