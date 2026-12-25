// Inside drawn with WebGL2: one vertex array per kind, the cube (or its edges) for every vertex and
// the kind's boxes as instances, so a frame is one drawArraysInstanced a kind whatever the block
// count. A kind's instances are sent again only when its list changed.
import { CUBE, EDGES, LIGHT, STRIDE } from "./cube.js";
import { FLOATS, KINDS } from "./instances.js";

const VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 iCenter;
layout(location = 3) in vec3 iSize;
layout(location = 4) in vec4 iColor;
uniform mat4 uMatrix;
out vec4 vColor;
void main() {
  gl_Position = uMatrix * vec4(iCenter + aPos * iSize, 1.0);
  float lit = dot(aNormal, aNormal) > 0.0
    ? 0.62 + 0.38 * max(dot(aNormal, normalize(vec3(${LIGHT.join(", ")}))), 0.0)
    : 1.0;
  vColor = vec4(iColor.rgb * lit, iColor.a);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor.rgb * vColor.a, vColor.a); }`;

/**
 * @typedef {import("./instances.js").Kind} Kind
 * @typedef {{ draw(instances: Partial<Record<Kind, Float32Array>>, matrix: Float32Array): number,
 *   resize(width: number, height: number): void, close(): void }} Renderer
 *   `draw` answers how many draw calls the frame made.
 */

/** @param {WebGL2RenderingContext} gl @param {number} type @param {string} source */
function shader(gl, type, source) {
  const s = gl.createShader(type);
  if (!s) throw new Error("WebGL2 gave no shader");
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(s) ?? "A shader did not compile");
  return s;
}

/**
 * @param {WebGL2RenderingContext} gl @returns {Renderer}
 */
export function createGl(gl) {
  const program = gl.createProgram();
  if (!program) throw new Error("WebGL2 gave no program");
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "The program did not link");
  const uMatrix = gl.getUniformLocation(program, "uMatrix");
  /** @param {Float32Array} data */
  const shape = (data) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  };
  const cube = shape(CUBE);
  const edges = shape(EDGES);
  /** @type {Map<Kind, { vao: WebGLVertexArrayObject | null, buffer: WebGLBuffer | null, sent?: Float32Array }>} */
  const kinds = new Map();
  for (const kind of KINDS) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, kind === "outline" ? edges : cube);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE * 4, 12);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [loc, size, offset] of [
      [2, 3, 0],
      [3, 3, 12],
      [4, 4, 24],
    ]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(loc, 1);
    }
    kinds.set(kind, { vao, buffer });
  }
  gl.bindVertexArray(null);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    draw(instances, matrix) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniformMatrix4fv(uMatrix, false, matrix);
      let calls = 0;
      for (const kind of KINDS) {
        const data = instances[kind];
        if (!data?.length) continue;
        const count = data.length / FLOATS;
        const entry = kinds.get(kind);
        if (!count || !entry) continue;
        gl.bindVertexArray(entry.vao);
        if (entry.sent !== data) {
          gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
          entry.sent = data;
        }
        const lines = kind === "outline";
        gl.drawArraysInstanced(lines ? gl.LINES : gl.TRIANGLES, 0, lines ? 24 : 36, count);
        calls += 1;
      }
      gl.bindVertexArray(null);
      return calls;
    },
    resize(width, height) {
      gl.viewport(0, 0, width, height);
    },
    close() {
      for (const { vao, buffer } of kinds.values()) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
      }
      gl.deleteBuffer(cube);
      gl.deleteBuffer(edges);
      gl.deleteProgram(program);
    },
  };
}
