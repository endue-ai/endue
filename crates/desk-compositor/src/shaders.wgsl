// desk-compositor: a vertex stage for shapes and surfaces and one for glyphs; a fragment stage for
// shapes (rectangles and shadows), two for textured surfaces (filtered, and texel for texel), one
// for what is blurred behind a rectangle and one for glyphs. Output is premultiplied alpha.

struct Item {
  mvp: mat4x4f,
  clip_from_local: mat4x4f,
  geometry: vec4f,
  shape: vec4f,
  clip: vec4f,
  fill: vec4f,
  stroke: vec4f,
  uv: vec4f,
  // radius, stroke width, opacity, shadow sigma (a surface: how grey it is drawn)
  params: vec4f,
  mode: vec4u,
};

const MODE_SHAPE: u32 = 0u;
const MODE_SHADOW: u32 = 1u;

@group(0) @binding(0) var<uniform> item: Item;
@group(1) @binding(0) var surface_texture: texture_2d<f32>;
@group(1) @binding(1) var surface_sampler: sampler;

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) clip_space: vec2f,
};

@vertex fn vs_item(@builtin(vertex_index) i: u32) -> Varyings {
  var corners = array<vec2f, 6>(
    vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0),
    vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let local = mix(item.geometry.xy, item.geometry.zw, corners[i]);
  var out: Varyings;
  out.position = item.mvp * vec4f(local, 0.0, 1.0);
  out.local = local;
  out.clip_space = (item.clip_from_local * vec4f(local, 0.0, 1.0)).xy;
  return out;
}

// Signed distance from p to the rounded box (negative inside); `square` names the corners left
// square, bit 0 the top left, then clockwise.
fn rounded_box(p: vec2f, shape: vec4f, radius: f32, square: u32) -> f32 {
  let center = (shape.xy + shape.zw) * 0.5;
  let half = max((shape.zw - shape.xy) * 0.5, vec2f(0.0));
  let right = p.x > center.x;
  let corner = select(select(1u, 2u, right), select(8u, 4u, right), p.y > center.y);
  let r = select(min(radius, min(half.x, half.y)), 0.0, (square & corner) != 0u);
  let q = abs(p - center) - half + vec2f(r);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// One screen pixel measured in the units of `v`.
fn pixel_size(v: vec2f) -> f32 {
  return max(length(vec2f(length(dpdx(v)), length(dpdy(v)))) * 0.70710678, 1e-5);
}

// Coverage of the clip rectangle, antialiased.
fn clip_coverage(p: vec2f, px: f32) -> f32 {
  let outside = max(item.clip.xy - p, p - item.clip.zw);
  return clamp(0.5 - max(outside.x, outside.y) / px, 0.0, 1.0);
}

// Abramowitz and Stegun 7.1.27, enough for a shadow's edge.
fn erf(x: f32) -> f32 {
  let a = abs(x);
  let t = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
  let t2 = t * t;
  return sign(x) * (1.0 - 1.0 / (t2 * t2));
}

fn premultiply(c: vec4f) -> vec4f {
  return vec4f(c.rgb * c.a, c.a);
}

// How far `p` is along the gradient of the box `shape`, 0 to 1. `mode.zw` is how far a unit to the
// right and one down go: 0 and 0 for one colour.
fn along_gradient(p: vec2f, shape: vec4f) -> f32 {
  let center = (shape.xy + shape.zw) * 0.5;
  return clamp(dot(p - center, bitcast<vec2f>(item.mode.zw)) + 0.5, 0.0, 1.0);
}

// How much of a pixel `d` from its rectangle's edge is stroke rather than fill.
fn stroke_coverage(d: f32, px: f32) -> f32 {
  let width = item.params.y;
  return select(0.0, clamp(0.5 + (d + width) / px, 0.0, 1.0), width > 0.0);
}

// How much of a shadow is left at `p` once its rectangle is cut out of it (ADR 0427): none inside.
// The rectangle is drawn over the pixels at its edge too, and takes away as much as it covers them
// by its alpha, so there is more of the shadow there.
fn outside_rectangle(p: vec2f, px: f32) -> f32 {
  let d = rounded_box(p, item.uv, item.stroke.x, item.mode.y);
  let coverage = clamp(0.5 - d / px, 0.0, 1.0);
  let fill = mix(item.stroke.y, item.stroke.z, along_gradient(p, item.uv));
  let alpha = mix(fill, item.stroke.w, stroke_coverage(d, px));
  return (1.0 - coverage) / max(1.0 - coverage * alpha, 1e-5);
}

@fragment fn fs_shape(v: Varyings) -> @location(0) vec4f {
  let px = pixel_size(v.local);
  let clip = clip_coverage(v.clip_space, pixel_size(v.clip_space));
  let opacity = item.params.z * clip;
  let d = rounded_box(v.local, item.shape, item.params.x, item.mode.y);
  if (item.mode.x == MODE_SHADOW) {
    let sigma = item.params.w;
    var alpha = clamp(0.5 - d / px, 0.0, 1.0);
    if (sigma > 0.0) {
      alpha = 0.5 - 0.5 * erf(d / (sigma * 1.41421356));
    }
    return premultiply(item.fill) * alpha * outside_rectangle(v.local, px) * opacity;
  }
  let coverage = clamp(0.5 - d / px, 0.0, 1.0);
  // The same colour twice gives that colour, to the bit.
  let first = premultiply(item.fill);
  let fill = first + (premultiply(item.uv) - first) * along_gradient(v.local, item.shape);
  return mix(fill, premultiply(item.stroke), stroke_coverage(d, px)) * coverage * opacity;
}

// Glyphs: instanced quads in the text node's units, sampled from the atlas's mask page (coverage,
// tinted by the instance's colour) or its colour page (emoji, straight alpha). The item's `shape`
// is the text box; nothing is drawn outside it.
@group(1) @binding(0) var glyph_masks: texture_2d<f32>;
@group(1) @binding(1) var glyph_colours: texture_2d<f32>;
@group(1) @binding(2) var glyph_sampler: sampler;

struct GlyphIn {
  @location(0) rect: vec4f,
  @location(1) uv: vec4f,
  @location(2) colour: vec4f,
  @location(3) kind: vec4u,
};

struct GlyphVaryings {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) clip_space: vec2f,
  @location(2) uv: vec2f,
  @location(3) colour: vec4f,
  @location(4) @interpolate(flat) kind: u32,
};

@vertex fn vs_glyph(@builtin(vertex_index) i: u32, glyph: GlyphIn) -> GlyphVaryings {
  var corners = array<vec2f, 6>(
    vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0),
    vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let t = corners[i];
  let local = mix(glyph.rect.xy, glyph.rect.zw, t);
  var out: GlyphVaryings;
  out.position = item.mvp * vec4f(local, 0.0, 1.0);
  out.local = local;
  out.clip_space = (item.clip_from_local * vec4f(local, 0.0, 1.0)).xy;
  out.uv = mix(glyph.uv.xy, glyph.uv.zw, t);
  out.colour = glyph.colour;
  out.kind = glyph.kind.x;
  return out;
}

// Blended as encoded values, a glyph's soft edge is too thin in light text and too heavy in dark
// text. This curve evens that out (ADR 0428, where its constant is measured).
const TEXT_CURVE: f32 = 0.95;

fn text_coverage(coverage: f32, colour: vec3f) -> f32 {
  let luma = dot(colour, vec3f(0.2126, 0.7152, 0.0722));
  return coverage + TEXT_CURVE * (2.0 * luma - 1.0) * coverage * (1.0 - coverage);
}

@fragment fn fs_glyph(v: GlyphVaryings) -> @location(0) vec4f {
  let clip = clip_coverage(v.clip_space, pixel_size(v.clip_space));
  let inside = all(v.local >= item.shape.xy) && all(v.local <= item.shape.zw);
  let opacity = item.params.z * clip * select(0.0, 1.0, inside);
  let coverage = textureSample(glyph_masks, glyph_sampler, v.uv).r;
  let colour = textureSample(glyph_colours, glyph_sampler, v.uv);
  let mask = premultiply(v.colour) * text_coverage(coverage, v.colour.rgb);
  return select(mask, premultiply(colour), v.kind == 1u) * opacity;
}

// What a surface shows at a fragment, from the one texel read for it: greyed, with its corners, its
// opacity and its clip.
fn surface_colour(v: Varyings, sampled: vec4f) -> vec4f {
  let px = pixel_size(v.local);
  let clip = clip_coverage(v.clip_space, pixel_size(v.clip_space));
  // Greyed towards its luminance (Rec. 709); premultiplied stays premultiplied.
  let luma = dot(sampled.rgb, vec3f(0.2126, 0.7152, 0.0722));
  let texel = vec4f(mix(sampled.rgb, vec3f(luma), item.params.w), sampled.a);
  let d = rounded_box(v.local, item.shape, item.params.x, item.mode.y);
  let coverage = clamp(0.5 - d / px, 0.0, 1.0);
  return texel * coverage * item.params.z * clip;
}

// A surface filtered where it lands, from its texture or a smaller copy (ADR 0424), never reading
// past the part `uv` cuts: `fill` is where it may be read, `stroke.x` the copy's level.
@fragment fn fs_surface(v: Varyings) -> @location(0) vec4f {
  let size = max(item.shape.zw - item.shape.xy, vec2f(1e-5));
  let along = (v.local - item.shape.xy) / size;
  let uv = clamp(mix(item.uv.xy, item.uv.zw, along), item.fill.xy, item.fill.zw);
  return surface_colour(v, textureSampleLevel(surface_texture, surface_sampler, uv, item.stroke.x));
}

// A surface laid one texel to a pixel on whole pixels (ADR 0209): each pixel's texel read as it is,
// `stroke.xy` the pixel the texture's first texel lands on.
@fragment fn fs_surface_exact(v: Varyings) -> @location(0) vec4f {
  let dims = vec2f(textureDimensions(surface_texture));
  let first = vec2i(floor(item.uv.xy * dims + 1e-3));
  let last = clamp(vec2i(ceil(item.uv.zw * dims - 1e-3)) - 1, first, vec2i(dims) - 1);
  let at = clamp(vec2i(floor(v.position.xy - item.stroke.xy)), first, last);
  return surface_colour(v, textureLoad(surface_texture, at, 0));
}

// What is behind a rectangle, blurred (ADR 0426), in its rounded box: `stroke.xy` is the target
// pixel the blur's first texel lands on, and `stroke.z` how many of its texels a pixel is.
@fragment fn fs_backdrop(v: Varyings) -> @location(0) vec4f {
  let at = (v.position.xy - item.stroke.xy) * item.stroke.z;
  let uv = at / vec2f(textureDimensions(surface_texture));
  return surface_colour(v, textureSampleLevel(surface_texture, surface_sampler, uv, 0.0));
}
