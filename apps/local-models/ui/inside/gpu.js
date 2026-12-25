// Inside drawn with WebGPU: two pipelines (faces and edges) over one uniform, the cube for every
// vertex and each kind's boxes as instances in a buffer of their own, so a frame is one instanced
// draw a kind whatever the block count. Usage and stage flags are the spec's numbers.
import { CUBE, EDGES, LIGHT, STRIDE } from "./cube.js";
import { FLOATS, KINDS } from "./instances.js";

const USAGE = { COPY_DST: 0x08, VERTEX: 0x20, UNIFORM: 0x40, RENDER_ATTACHMENT: 0x10 };
const STAGE_VERTEX = 1;

const WGSL = `
struct U { matrix: mat4x4<f32> };
@group(0) @binding(0) var<uniform> u: U;
struct In {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) center: vec3<f32>,
  @location(3) size: vec3<f32>,
  @location(4) color: vec4<f32>,
};
struct Out { @builtin(position) position: vec4<f32>, @location(0) color: vec4<f32> };
@vertex fn vs(i: In) -> Out {
  var o: Out;
  o.position = u.matrix * vec4<f32>(i.center + i.pos * i.size, 1.0);
  var lit = 1.0;
  if (dot(i.normal, i.normal) > 0.0) {
    lit = 0.62 + 0.38 * max(dot(i.normal, normalize(vec3<f32>(${LIGHT.join(", ")}))), 0.0);
  }
  o.color = vec4<f32>(i.color.rgb * lit, i.color.a);
  return o;
}
@fragment fn fs(@location(0) color: vec4<f32>) -> @location(0) vec4<f32> {
  return vec4<f32>(color.rgb * color.a, color.a);
}`;

/**
 * @typedef {import("./gl.js").Renderer} Renderer
 * @typedef {import("./instances.js").Kind} Kind
 * @typedef {{ requestAdapter(): Promise<any>, getPreferredCanvasFormat(): string }} Gpu navigator.gpu
 */

/**
 * @param {Gpu} gpu @param {any} context A canvas's "webgpu" context. @param {() => void} [lost]
 * @returns {Promise<Renderer>}
 */
export async function createGpu(gpu, context, lost) {
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error("No WebGPU adapter");
  const device = await adapter.requestDevice();
  void device.lost?.then(() => lost?.());
  const format = gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "premultiplied" });
  // A shader or pipeline WebGPU refuses is an error here, so the page falls back to WebGL2.
  device.pushErrorScope?.("validation");
  const module = device.createShaderModule({ code: WGSL });
  const group = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: STAGE_VERTEX, buffer: { type: "uniform" } }],
  });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [group] });
  const blend = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
  /** @param {"triangle-list" | "line-list"} topology */
  const pipeline = (topology) =>
    device.createRenderPipeline({
      layout,
      vertex: {
        module,
        entryPoint: "vs",
        buffers: [
          {
            arrayStride: STRIDE * 4,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x3" },
            ],
          },
          {
            arrayStride: FLOATS * 4,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 2, offset: 0, format: "float32x3" },
              { shaderLocation: 3, offset: 12, format: "float32x3" },
              { shaderLocation: 4, offset: 24, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: "fs",
        targets: [{ format, blend: { color: blend, alpha: blend } }],
      },
      primitive:
        topology === "triangle-list"
          ? { topology, cullMode: "back", frontFace: "ccw" }
          : { topology },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });
  const faces = pipeline("triangle-list");
  const lines = pipeline("line-list");
  const refused = await device.popErrorScope?.();
  if (refused) {
    device.destroy();
    throw new Error(refused.message);
  }
  /** @param {Float32Array} data @param {number} usage */
  const buffer = (data, usage) => {
    const b = device.createBuffer({
      size: Math.max(16, data.byteLength),
      usage: usage | USAGE.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, data);
    return b;
  };
  const cube = buffer(CUBE, USAGE.VERTEX);
  const edges = buffer(EDGES, USAGE.VERTEX);
  const uniform = buffer(new Float32Array(16), USAGE.UNIFORM);
  const bind = device.createBindGroup({
    layout: group,
    entries: [{ binding: 0, resource: { buffer: uniform } }],
  });
  /** @type {Map<Kind, { buffer: any, size: number, sent?: Float32Array }>} */
  const kinds = new Map();
  /** @type {any} */
  let depth;
  let size = [1, 1];

  return {
    draw(instances, matrix) {
      depth ??= device.createTexture({
        size,
        format: "depth24plus",
        usage: USAGE.RENDER_ATTACHMENT,
      });
      device.queue.writeBuffer(uniform, 0, matrix);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: "clear",
            storeOp: "store",
          },
        ],
        depthStencilAttachment: {
          view: depth.createView(),
          depthClearValue: 1,
          depthLoadOp: "clear",
          depthStoreOp: "store",
        },
      });
      let calls = 0;
      for (const kind of KINDS) {
        const data = instances[kind];
        if (!data?.length) continue;
        const count = data.length / FLOATS;
        if (!count) continue;
        let entry = kinds.get(kind);
        if (!entry || entry.size < data.byteLength) {
          entry?.buffer.destroy?.();
          entry = {
            buffer: buffer(data, USAGE.VERTEX),
            size: Math.max(16, data.byteLength),
            sent: data,
          };
          kinds.set(kind, entry);
        } else if (entry.sent !== data) {
          device.queue.writeBuffer(entry.buffer, 0, data);
          entry.sent = data;
        }
        const edge = kind === "outline";
        pass.setPipeline(edge ? lines : faces);
        pass.setBindGroup(0, bind);
        pass.setVertexBuffer(0, edge ? edges : cube);
        pass.setVertexBuffer(1, entry.buffer);
        pass.draw(edge ? 24 : 36, count);
        calls += 1;
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
      return calls;
    },
    resize(width, height) {
      size = [Math.max(1, width), Math.max(1, height)];
      depth?.destroy?.();
      depth = undefined;
    },
    close() {
      for (const { buffer: b } of kinds.values()) b.destroy?.();
      depth?.destroy?.();
      device.destroy?.();
    },
  };
}
