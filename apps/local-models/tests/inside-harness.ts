// What Inside's tests share: the three committed model files, recording stand-ins for a WebGPU
// device and a WebGL2 context that count draw calls, the capabilities that force each drawing mode,
// frames that run only when the test runs them, and the window's app with a library file or the
// made-up servers.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { INSIDE_FIXTURES } from "../dev/inside-models.mjs";
import type { Caps } from "../ui/inside/stage.js";
import { type Mounted, mountLive } from "./live-harness.js";

export const FILES = ["small", "blocks-96", "mixed"] as const;
export type FileName = (typeof FILES)[number];

/** A committed model file's bytes. */
export const bytesOf = (name: FileName) => readFileSync(join(INSIDE_FIXTURES, `${name}.gguf`));

/** Reads of a file's bytes, each recorded as the range it asked for. */
export function reader(bytes: Uint8Array) {
  const reads: [number, number][] = [];
  return {
    reads,
    readAt: async (offset: number, length: number) => {
      reads.push([offset, length]);
      return new Uint8Array(bytes.subarray(offset, offset + length));
    },
  };
}

/** A WebGPU device that does nothing and records each draw: its vertices and instances. */
export function recordingGpu() {
  const draws: { vertices: number; instances: number }[] = [];
  let submits = 0;
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    setVertexBuffer() {},
    draw(vertices: number, instances: number) {
      draws.push({ vertices, instances });
    },
    end() {},
  };
  const made = () => ({ destroy() {}, createView: () => ({}) });
  const device = {
    lost: new Promise(() => {}),
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipeline: () => ({}),
    createBindGroup: () => ({}),
    createBuffer: made,
    createTexture: made,
    createCommandEncoder: () => ({ beginRenderPass: () => pass, finish: () => ({}) }),
    queue: {
      writeBuffer() {},
      submit() {
        submits += 1;
      },
    },
    destroy() {},
  };
  return {
    gpu: {
      requestAdapter: async () => ({ requestDevice: async () => device }),
      getPreferredCanvasFormat: () => "bgra8unorm",
    },
    context: { configure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) },
    draws,
    frames: () => submits,
  };
}

/** A WebGL2 context that does nothing and records every call; constants read as their names. */
export function recordingGl() {
  const calls: { name: string; args: unknown[] }[] = [];
  const gl = new Proxy(
    {},
    {
      get: (_, name) =>
        typeof name === "string" && /^[A-Z0-9_]+$/.test(name)
          ? name
          : (...args: unknown[]) => {
              calls.push({ name: String(name), args });
              return String(name).startsWith("get") ? true : {};
            },
    },
  );
  return {
    gl,
    calls,
    draws: () => calls.filter((c) => c.name === "drawArraysInstanced"),
    frames: () => calls.filter((c) => c.name === "clear").length,
  };
}

const grey = () => [0.5, 0.5, 0.5] as [number, number, number];

/** The capabilities that force a mode, with the stand-in that records it. */
export function capsFor(mode: "gpu" | "gl" | "flat") {
  const gpu = recordingGpu();
  const gl = recordingGl();
  const caps: Caps =
    mode === "gpu"
      ? {
          gpu: gpu.gpu,
          context: (_, kind) => (kind === "webgpu" ? gpu.context : null),
          colors: grey,
        }
      : mode === "gl"
        ? { context: (_, kind) => (kind === "webgl2" ? gl.gl : null), colors: grey }
        : { context: () => null };
  return { caps, gpu, gl };
}

/** Frames asked for and not drawn yet; `run` draws them, `drain` until none is asked. */
export function frameQueue() {
  let queue: (() => void)[] = [];
  let asked = 0;
  return {
    frame: (fn: () => void) => {
      asked += 1;
      queue.push(fn);
    },
    get asked() {
      return asked;
    },
    get waiting() {
      return queue.length;
    },
    run() {
      const now = queue;
      queue = [];
      for (const fn of now) fn();
      return now.length;
    },
  };
}

/** Where a committed file lies in the made-up home's library. */
export const libraryPath = (name: FileName) =>
  `.endue/local-models/models/test/inside/${name}.gguf`;

/** The window's app with the committed files in its library, and the made-up servers asked for. */
export async function mountWith(
  files: FileName[],
  options: Parameters<typeof mountLive>[0] = {},
): Promise<Mounted> {
  const mounted = await mountLive({
    servers: [],
    ...options,
    files: (home) => {
      for (const name of files) {
        const to = join(home, libraryPath(name));
        mkdirSync(join(to, ".."), { recursive: true });
        copyFileSync(join(INSIDE_FIXTURES, `${name}.gguf`), to);
      }
      options.files?.(home);
    },
  });
  await until(() => mounted.app.S.get().local.length >= files.length);
  return mounted;
}

/** Wait for a condition, a tick at a time. */
export async function until(ok: () => boolean, tries = 400) {
  for (let i = 0; i < tries && !ok(); i++) await new Promise((done) => setTimeout(done, 5));
  if (!ok()) throw new Error("waited too long");
}
