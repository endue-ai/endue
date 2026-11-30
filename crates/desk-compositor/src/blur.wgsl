// A pass of a blur (ADR 0426): each texel read where `from` says, and along `along` at each side of
// it by the taps' weights. Without taps it is a texture drawn larger or smaller.

struct Pass {
  // Where the first texel is in what is read, and how many of its texels one is.
  first: vec4f,
  inside: vec4f,
  // The way, how many taps, and the weight in the middle.
  along: vec4f,
  // Each how far from the middle, and its weight.
  taps: array<vec4f, 12>,
  rest: vec4f,
};

@group(0) @binding(0) var<uniform> pass_: Pass;
@group(1) @binding(0) var drawn: texture_2d<f32>;
@group(1) @binding(1) var drawn_sampler: sampler;

@vertex fn vs_whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

// What is at `at`, in texels, or nearest to it where it may be read.
fn nearest(at: vec2f) -> vec4f {
  let there = clamp(at, pass_.inside.xy, pass_.inside.zw);
  return textureSampleLevel(drawn, drawn_sampler, there / vec2f(textureDimensions(drawn)), 0.0);
}

@fragment fn fs_blur(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let at = pass_.first.xy + position.xy * pass_.first.z;
  var colour = nearest(at) * pass_.along.w;
  for (var i = 0u; i < u32(pass_.along.z); i++) {
    let tap = pass_.taps[i];
    let by = pass_.along.xy * tap.x;
    colour += (nearest(at - by) + nearest(at + by)) * tap.y;
  }
  return colour;
}
