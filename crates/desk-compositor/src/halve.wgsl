// A texture drawn into one of half its size (ADR 0424): each texel the average of four. Past the
// larger one's last texel the sampler repeats that texel.

@group(0) @binding(0) var larger: texture_2d<f32>;
@group(0) @binding(1) var larger_sampler: sampler;

@vertex fn vs_whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

@fragment fn fs_halve(@builtin(position) at: vec4f) -> @location(0) vec4f {
  // Where the four meet.
  let uv = (floor(at.xy) * 2.0 + 1.0) / vec2f(textureDimensions(larger));
  return textureSampleLevel(larger, larger_sampler, uv, 0.0);
}
