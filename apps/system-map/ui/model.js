// A message reference remains distinct from a device name, even if the name matches a catalog key.
export const msg = (message, params) => (params ? { message, params } : { message });
export const idFor = (...parts) => JSON.stringify(parts);

/**
 * @typedef {string | {message: string, params?: Record<string, unknown>}} Label
 * @typedef {{id: string, label: Label, fields: Record<string, unknown>, children: MapNode[]}} MapNode
 */
/** @param {string} id @param {Label} label @param {Record<string, unknown>} fields @param {MapNode[]} children @returns {MapNode} */
export function node(id, label, fields = {}, children = []) {
  return { id, label, fields, children };
}

export function group(id, children, fields = {}) {
  const status = children.length ? {} : { status: msg("status.empty") };
  return node(id, msg(`group.${id}`), { ...status, ...fields }, children);
}

export function source(id, text, parse) {
  try {
    if (typeof text !== "string") throw Error();
    return group(id, parse(text));
  } catch {
    return group(id, [], { status: msg("status.unavailable") });
  }
}

export function profile(text, type) {
  const records = JSON.parse(text)[type];
  if (!Array.isArray(records)) throw Error();
  return records;
}

/** One name, or the first with how many more there are. */
export function several(labels) {
  if (labels.length < 2) return labels[0];
  return msg("map.several", { name: labels[0], count: labels.length - 1 });
}
