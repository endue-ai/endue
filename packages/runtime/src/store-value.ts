/**
 * What the core's store takes of one value (`store.set`, `MAX_VALUE_BYTES` in desk-core): 64 KiB as
 * JSON. A larger one is refused whole, and what was saved before stays.
 */
export const VALUE_MOST = 64 * 1024;

const encoder = new TextEncoder();
/** How long `value` is as JSON, in bytes, as the core measures it. */
export const sizeOf = (value: unknown): number =>
  encoder.encode(JSON.stringify(value) ?? "").length;
