// Local models' made-up computer for LK-09's look spec (look-lk09.spec.ts): Ollama with two
// models, one GGUF file, and the programs the app finds, as its live fixtures record them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ggufBytes, modelMeta } from "../../../apps/local-models/dev/gguf-write.mjs";

const repo = join(import.meta.dirname, "../../..");
const live = (name: string) =>
  readFileSync(join(repo, "apps/local-models/tests/fixtures/live", name), "utf8");

/** A made-up computer for Local models: Ollama with two models, one GGUF file, and its programs. */
const ollama = JSON.parse(live("ollama-ps.json")).models;
export const localModels = {
  servers: {
    11434: {
      "/api/version": { version: "0.0.0" },
      "/api/tags": { models: ollama },
      "/api/ps": { models: ollama },
      "/api/show": { capabilities: ["completion"], model_info: {} },
    },
  },
  programs: {
    sysctl: "25769803776\n1\n",
    "/bin/ps": live("ps.txt"),
    "/usr/sbin/lsof": "",
    "/usr/sbin/sysctl": live("sysctl.txt"),
    "/usr/sbin/ioreg": live("ioreg.txt"),
    "/usr/bin/pmset -g batt": live("pmset-batt.txt"),
    "/usr/bin/pmset -g therm": live("pmset-therm.txt"),
  },
  file: "Sample-Coder-7B-Q4_K_M.gguf",
  gguf: ggufBytes(
    modelMeta({
      arch: "sample",
      name: "Sample Coder",
      sizeLabel: "7B",
      fileType: 15,
      ctx: 32768,
      layers: 28,
      embd: 3584,
      heads: 28,
      kvHeads: 4,
      vocab: 50,
    }),
  ).toString("base64"),
};
export const LOCAL = `
  const sockets = new Map();
  let next = 0;
  const respond = (socketId, text) => {
    const { port } = sockets.get(socketId);
    const path = new URL(text.split(" ")[1], "http://server").pathname;
    const found = data.servers[port][path];
    const body = typeof found === "string" ? found : JSON.stringify(found ?? {});
    const head = "HTTP/1.1 " + (found ? "200 OK" : "404 Not Found") +
      "\\r\\ncontent-length: " + new TextEncoder().encode(body).length + "\\r\\n\\r\\n";
    host.emit({ event: "net.data", data: { socketId, data: btoa(head + body) } });
    host.emit({ event: "net.closed", data: { socketId } });
  };
  look = { instance: data.instance, handlers: {
    "net.connect": ({ port }) => {
      if (!data.servers[port]) fail("io_error");
      const socketId = "s" + ++next;
      sockets.set(socketId, { port });
      return { socketId };
    },
    "net.send": ({ socketId, data: sent }) => { queueMicrotask(() => respond(socketId, atob(sent))); return {}; },
    "net.close": () => ({}),
    "net.fetch": () => fail("io_error"),
    "proc.spawn": ({ command, args }) => {
      const procId = "p" + ++next;
      const out = data.programs[[command, ...args].join(" ")] ?? data.programs[command];
      if (out === undefined) fail("not_found");
      queueMicrotask(() => {
        if (out) host.emit({ event: "proc.output", data: { procId, stream: "stdout", encoding: "utf8", data: out } });
        host.emit({ event: "proc.exit", data: { procId, code: out ? 0 : 1 } });
      });
      return { procId, pid: 4242 };
    },
    "proc.kill": () => ({}),
    "fs.list": ({ path }) => path.endsWith("/models")
      ? { entries: [{ name: data.file, kind: "file", size: 4683073536 }] } : fail("not_found"),
    "fs.read": ({ path, offset = 0, length }) => {
      if (path.endsWith("dock.json") && data.instance) return { content: JSON.stringify({ instance: data.instance }) };
      if (!path.endsWith(data.file)) fail("not_found");
      const bytes = atob(data.gguf);
      const end = length === undefined ? bytes.length : offset + length;
      return { content: btoa(bytes.slice(offset, end)), encoding: "base64", size: 4683073536 };
    },
    "fs.write": () => ({}), "store.get": () => ({}), "store.set": () => ({}),
  } };`;
