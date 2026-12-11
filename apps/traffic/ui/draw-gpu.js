// The globe with WebGPU: one pipeline of coloured triangles, the frame's vertices written to one buffer
// and drawn with one call. No engine.
import { STRIDE } from "./mesh.js";

const SHADER = `
struct Out { @builtin(position) position: vec4f, @location(0) colour: vec4f };
@vertex fn vertex(@location(0) at: vec2f, @location(1) colour: vec4f) -> Out {
  return Out(vec4f(at, 0.0, 1.0), colour);
}
@fragment fn fragment(seen: Out) -> @location(0) vec4f {
  return vec4f(seen.colour.rgb * seen.colour.a, seen.colour.a);
}`;

/** The buffer usages, as numbers where the page has no WebGPU globals. */
const VERTEX = /** @type {any} */ (globalThis).GPUBufferUsage?.VERTEX ?? 0x20;
const COPY_DST = /** @type {any} */ (globalThis).GPUBufferUsage?.COPY_DST ?? 0x8;

/**
 * A WebGPU drawing on a canvas, or undefined when the adapter or the canvas says no.
 * @param {HTMLCanvasElement} canvas @param {any} gpu `navigator.gpu`
 * @param {(canvas: HTMLCanvasElement, kind: string) => any} contextOf
 */
export async function gpuDrawing(canvas, gpu, contextOf) {
  const adapter = await gpu.requestAdapter();
  if (!adapter) return undefined;
  const device = await adapter.requestDevice();
  const target = contextOf(canvas, "webgpu");
  if (!device || !target) return undefined;
  const format = gpu.getPreferredCanvasFormat();
  target.configure({ device, format, alphaMode: "premultiplied" });
  const module = device.createShaderModule({ code: SHADER });
  const blend = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: {
      ...{ module, entryPoint: "vertex" },
      buffers: [
        {
          arrayStride: STRIDE * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x2" },
            { shaderLocation: 1, offset: 8, format: "float32x4" },
          ],
        },
      ],
    },
    fragment: {
      module,
      entryPoint: "fragment",
      targets: [{ format, blend: { color: blend, alpha: blend } }],
    },
    primitive: { topology: "triangle-list" },
  });
  /** @type {any} */
  let buffer;
  let capacity = 0;
  return {
    mode: /** @type {const} */ ("webgpu"),
    /** @param {{ data: Float32Array, vertices: number }} mesh */
    draw({ data, vertices }) {
      if (data.byteLength > capacity) {
        buffer?.destroy();
        capacity = Math.max(data.byteLength, capacity * 2, 1 << 16);
        buffer = device.createBuffer({ size: capacity, usage: VERTEX | COPY_DST });
      }
      if (vertices > 0) device.queue.writeBuffer(buffer, 0, data);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: target.getCurrentTexture().createView(),
            ...{ clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: "clear", storeOp: "store" },
          },
        ],
      });
      pass.setPipeline(pipeline);
      if (vertices > 0) {
        pass.setVertexBuffer(0, buffer);
        pass.draw(vertices);
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
  };
}
