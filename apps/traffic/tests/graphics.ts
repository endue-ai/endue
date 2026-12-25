// Recording stand-ins for what the window draws with: a WebGPU device, a WebGL2 context and a 2D
// context. Each writes down the calls made of it; nothing is drawn. And a computer with many
// destinations, some of them moving bytes.
import { HEAD, macos, PROC, TCP } from "./fixtures";
import { type Computer, computer } from "./harness";

export type Mode = "webgpu" | "webgl2" | "flat" | "none";

/** An object every method of which writes its name down, and whose properties can be set. */
function recording(calls: string[], answers: Record<string, unknown> = {}) {
  const set: Record<string, unknown> = {};
  return new Proxy(set, {
    get(_, key) {
      // Not a promise, though awaited.
      if (typeof key !== "string" || key === "then") return undefined;
      if (key in set) return set[key];
      if (key in answers) return answers[key];
      // A constant of WebGL's: a number.
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key.length;
      return (...args: unknown[]) => {
        calls.push(key);
        return key.startsWith("create") ? { made: key, args } : undefined;
      };
    },
    set(_, key, value) {
      set[String(key)] = value;
      return true;
    },
  });
}

/** What each way of drawing was asked to do. */
export type Drawn = { gpu: string[]; gl: string[]; flat: string[]; text: string[] };

/** The capabilities a window is created with, forcing one way of drawing. */
export function graphicsFor(mode: Mode) {
  const drawn: Drawn = { gpu: [], gl: [], flat: [], text: [] };
  const pass = recording(drawn.gpu);
  const device = recording(drawn.gpu, {
    queue: recording(drawn.gpu),
    createCommandEncoder: () => {
      drawn.gpu.push("createCommandEncoder");
      return { beginRenderPass: () => pass, finish: () => ({}) };
    },
    createBuffer: () => {
      drawn.gpu.push("createBuffer");
      return { destroy() {} };
    },
  });
  const gpu =
    mode === "webgpu"
      ? {
          requestAdapter: async () => ({ requestDevice: async () => device }),
          getPreferredCanvasFormat: () => "bgra8unorm",
        }
      : undefined;
  const target = recording(drawn.gpu, {
    getCurrentTexture: () => ({ createView: () => ({}) }),
  });
  const gl = recording(drawn.gl, {
    getProgramParameter: () => true,
    drawingBufferWidth: 640,
    drawingBufferHeight: 480,
  });
  /** The first 2D context asked for is the map's, when it is drawn flat; the rest write text. */
  let flatGiven = false;
  const graphics = {
    gpu,
    context(_canvas: HTMLCanvasElement, kind: string) {
      if (kind === "webgpu") return mode === "webgpu" ? target : null;
      if (kind === "webgl2") return mode === "webgl2" ? gl : null;
      if (kind !== "2d" || mode === "none") return null;
      if (mode === "flat" && !flatGiven && _canvas.classList.contains("globe-canvas")) {
        flatGiven = true;
        return recording(drawn.flat);
      }
      return recording(drawn.text);
    },
  };
  return { graphics, drawn };
}

/** The draw calls a way of drawing made. */
export const drawCalls = (drawn: Drawn) => ({
  webgpu: drawn.gpu.filter((call) => call === "draw").length,
  webgl2: drawn.gl.filter((call) => call === "drawArrays").length,
});

/**
 * A Mac with `count` destinations, each a connection of node's to an address of its own; the first
 * `moving` of them moved bytes since `round` - 1.
 */
export function manyOn(count: number, moving: number, round: number): Computer {
  const lines = [HEAD, `09:00:00.000100,node.602,,,0,0,${PROC}`];
  for (let at = 0; at < count; at++) {
    const bytes = 1_000 + (at < moving ? round * 50_000 : 0);
    const port = 20_000 + at;
    // Inside the test database's 2001:db8::/48, so each has a place.
    const remote = `2001:db8:0:${(at + 2).toString(16)}::1.443`;
    lines.push(
      `09:00:00.1${String(at).padStart(5, "0")},tcp6 2001:db8:0:1::20.${port}<->${remote},en0,Established,${bytes},${bytes},${TCP}`,
    );
  }
  return computer(macos, { connections: `${lines.join("\n")}\n` });
}
