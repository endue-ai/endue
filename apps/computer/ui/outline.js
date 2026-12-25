// What a tool tells an agent of an interface: each element as one compact record, with its number on
// the picture, its reference, its role and name, its state and its place on the picture (ADR 0898).
// What a field holds is never told, only how much of it there is (ADR 0896).

/** The longest text of an element an agent reads. */
const TEXT = 120;

const cut = (/** @type {string} */ text) =>
  text.length > TEXT ? `${text.slice(0, TEXT - 1)}…` : text;

const says = (/** @type {unknown} */ text) =>
  typeof text === "string" && text.trim() ? text : undefined;

/** What an element is called: its title, its description or what its empty field says; never its value. */
export const nameOf = (/** @type {any} */ element) =>
  says(element?.title) ?? says(element?.description) ?? says(element?.placeholder);

/** What an element goes by: its name, else what a person reads on it, else its tooltip. */
export const labelOf = (/** @type {any} */ e) => {
  const label = nameOf(e) ?? (e.field ? undefined : says(e.value)) ?? says(e.help);
  return label && cut(label);
};

/** What an element is in now: on or off, chosen, open, and for a field how much is in it. */
export function stateOf(/** @type {any} */ e, /** @type {string | undefined} */ label) {
  const value = says(e.value);
  const written = typeof e.value === "string" ? [...e.value].length : 0;
  return {
    ...(e.checked ? { checked: e.checked } : {}),
    ...(e.selected ? { selected: true } : {}),
    ...(e.expanded === undefined ? {} : { expanded: e.expanded }),
    // A field's text is the person's: how long it is tells whether something is in it.
    ...(e.field ? (written ? { filled: written } : { empty: true }) : {}),
    // A slider's number, a menu's choice. A checkbox's 1 is told as checked.
    ...(!e.field && !e.checked && value && cut(value) !== label ? { value: cut(value) } : {}),
    ...(says(e.placeholder) && cut(e.placeholder) !== label ? { hint: cut(e.placeholder) } : {}),
    ...(e.enabled ? {} : { disabled: true }),
    ...(e.focused ? { focused: true } : {}),
  };
}

/**
 * Elements as an agent reads them.
 * @param {any[]} elements
 * @param {number} pid
 * @param {(frame: any) => { x: number, y: number } | undefined} place where a frame is on the picture
 * @param {Map<string, number>} [numbers] the number each has on the picture, by its path
 */
export function outline(elements, pid, place, numbers) {
  return elements.map((e) => {
    const label = labelOf(e);
    const [n, at] = [numbers?.get(e.path.join("/")), place(e.frame)];
    return {
      ...(n ? { n } : {}),
      element: { pid, path: e.path, role: e.role },
      ...(label ? { label } : {}),
      ...stateOf(e, label),
      ...(at ? { at } : {}),
      ...(e.actions?.length ? { actions: e.actions } : {}),
      ...(e.childCount ? { children: e.childCount } : {}),
    };
  });
}

/**
 * An element reference an agent handed back, as computer.ax.perform takes it.
 * @param {unknown} raw
 * @returns {{ pid: number, path: number[], role?: string }}
 */
export function refOf(raw) {
  const ref = /** @type {Record<string, unknown>} */ (raw && typeof raw === "object" ? raw : {});
  const pid = Number(ref.pid);
  const path = Array.isArray(ref.path) ? ref.path.map(Number) : null;
  if (!Number.isInteger(pid) || !path || path.some((i) => !Number.isInteger(i) || i < 0)) {
    throw new Error("element is { pid, path, role } as look or find gave it.");
  }
  return { pid, path, ...(typeof ref.role === "string" ? { role: ref.role } : {}) };
}
