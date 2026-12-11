// Templates in a view's args (ADR 0087): an action's, a facet's (ADR 0544), filled from an entry.

const PLACEHOLDER = /\{\{|\}\}|\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
const ALONE = /^\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}$/;

export function at(scope: Record<string, unknown>, path: string): unknown {
  let value: unknown = scope;
  for (const part of path.split(".")) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

/**
 * An action's args with every string a template over `scope` (the entry, plus `move` or `send`):
 * `{path}` is the value there, `{{` and `}}` are braces, and a string that is one placeholder keeps
 * the value's type.
 */
export function fillArgs(value: unknown, scope: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    const alone = ALONE.exec(value);
    if (alone) return at(scope, alone[1] ?? "") ?? "";
    return value.replace(PLACEHOLDER, (match, path: string | undefined) => {
      if (!path) return match === "{{" ? "{" : "}";
      const found = at(scope, path);
      return found === undefined || found === null
        ? ""
        : typeof found === "object"
          ? JSON.stringify(found)
          : String(found);
    });
  }
  if (Array.isArray(value)) return value.map((each) => fillArgs(each, scope));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillArgs(v, scope)]));
  return value;
}
