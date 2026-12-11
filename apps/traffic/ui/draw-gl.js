// The globe with WebGL2: the same coloured triangles as WebGPU's, one buffer, one draw call a frame.
import { STRIDE } from "./mesh.js";

const VERTEX = `#version 300 es
in vec2 at;
in vec4 colour;
out vec4 tint;
void main() {
  tint = colour;
  gl_Position = vec4(at, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 tint;
out vec4 shade;
void main() {
  shade = vec4(tint.rgb * tint.a, tint.a);
}`;

/** A WebGL2 drawing on a context, or undefined when its shaders do not build. @param {any} gl */
export function glDrawing(gl) {
  const shader = (/** @type {number} */ kind, /** @type {string} */ source) => {
    const made = gl.createShader(kind);
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.bindAttribLocation(program, 0, "at");
  gl.bindAttribLocation(program, 1, "colour");
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) === false) return undefined;
  const buffer = gl.createBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE * 4, 8);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return {
    mode: /** @type {const} */ ("webgl2"),
    /** @param {{ data: Float32Array, vertices: number }} mesh */
    draw({ data, vertices }) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (vertices === 0) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, vertices);
    },
  };
}
