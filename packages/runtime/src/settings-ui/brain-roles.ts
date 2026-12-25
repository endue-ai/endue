/**
 * Settings › Brain, Roles (ADR 0712): Talk and Work as menus of Eris's brains and the person's
 * connections, the order a turn goes when a brain cannot answer (the person's brains first, then
 * the desk's own, always there and never removed), "Only on this computer", and quick decisions
 * asked of endue AI while another brain answers (ADR 0805), which "Only on this computer" turns
 * off. A connection off this computer chosen for a role first says what goes there; only "Use it"
 * sets it.
 */
import type { BrainConnectionInfo } from "@endue-ai/bridge";
import { h } from "../shell/dom";

/** Eris's own brains a role can name, in the order the desk tries them (FALLBACK_ORDER). */
export const OWN = ["endue", "codex", "claude", "local"] as const;
/** What the desk tries after the person's order, always (the core's FALLBACK_ORDER). */
export const ALWAYS = OWN;

export type Role = "talk" | "work";

/** The roles as the core's settings hold them now. */
export interface Roles {
  talk: string;
  work: string;
  fallback: string[];
  localOnly: boolean;
  /** `brain.endue-decisions`: endue AI's decision model is asked while another brain answers. */
  endueDecisions: boolean;
}

/** A role waiting for the person to say yes to a connection off this computer. */
export interface Asking {
  role: Role;
  value: string;
  name: string;
}

export interface RolesView {
  roles: Roles;
  connections: BrainConnectionInfo[];
  asking: Asking | null;
  tr: (key: string, vars?: Record<string, string>) => string;
  /** What `value` (a brain or `connection:<id>`) is called. */
  label: (value: string) => string;
  choose(role: Role, value: string): void;
  confirm(yes: boolean): void;
  fallback(next: string[]): void;
  localOnly(on: boolean): void;
  endueDecisions(on: boolean): void;
}

/** Whether `value` names a connection on this computer, or a brain of the desk's on it. */
export function here(value: string, connections: BrainConnectionInfo[]): boolean {
  if (!value.startsWith("connection:")) return value === "local";
  const id = value.slice("connection:".length);
  return connections.find((c) => c.id === id)?.onThisComputer === true;
}

/** Every brain a role can name: the desk's own, then each connection. */
function choices(view: RolesView): string[] {
  const all = [...OWN, ...view.connections.map((c) => `connection:${c.id}`)];
  return view.roles.localOnly ? all.filter((v) => here(v, view.connections)) : all;
}

function menu(view: RolesView, role: Role, current: string): HTMLSelectElement {
  const options = choices(view).map((value) =>
    h("option", { value, selected: value === current }, view.label(value)),
  );
  const first =
    role === "work"
      ? h("option", { value: "", selected: current === "" }, view.tr("workNone"))
      : null;
  const select = h(
    "select",
    {
      class: "input desk-select brain-role",
      "data-brain-role": role,
      "aria-label": view.tr(role),
      onChange: (event: Event) => view.choose(role, (event.target as HTMLSelectElement).value),
    },
    first,
    options,
  ) as HTMLSelectElement;
  return select;
}

function row(label: string, hint: string, control: Node | Node[]) {
  return h(
    "div",
    { class: "settings-row" },
    h("div", { class: "settings-row-label" }, h("span", {}, label), h("p", {}, hint)),
    h("div", { class: "connection-actions" }, control),
  );
}

function asking(view: RolesView): HTMLElement | null {
  const ask = view.asking;
  if (!ask) return null;
  return h(
    "div",
    { class: "brain-asking", role: "alert", "data-brain-asking": ask.role },
    h("p", {}, view.tr("offComputer", { name: ask.name })),
    h(
      "div",
      { class: "connection-actions" },
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-primary", onClick: () => view.confirm(true) },
        view.tr("useIt", { name: ask.name }),
      ),
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-outline", onClick: () => view.confirm(false) },
        view.tr("cancel"),
      ),
    ),
  );
}

function fallbackRow(view: RolesView): HTMLElement {
  const listed = view.roles.fallback;
  // Each of the person's brains, pressed to take it out of the order.
  const chips = listed.map((value) =>
    h(
      "button",
      {
        type: "button",
        class: "desk-chip",
        "data-brain-fallback": value,
        "aria-label": view.tr("fallbackRemove", { brain: view.label(value) }),
        onClick: () => view.fallback(listed.filter((v) => v !== value)),
      },
      `${view.label(value)} ×`,
    ),
  );
  const addable = choices(view).filter((v) => !listed.includes(v));
  const add = h(
    "select",
    {
      class: "input desk-select",
      "data-brain-fallback-add": "",
      "aria-label": view.tr("fallbackAdd"),
      onChange: (event: Event) => {
        const value = (event.target as HTMLSelectElement).value;
        if (value) view.fallback([...listed, value]);
      },
    },
    h("option", { value: "", selected: true }, view.tr("fallbackAdd")),
    addable.map((value) => h("option", { value }, view.label(value))),
  );
  const always = (view.roles.localOnly ? ["local"] : [...ALWAYS])
    .filter((v) => !listed.includes(v))
    .map(view.label)
    .join(", ");
  return h(
    "div",
    { class: "settings-row brain-fallback" },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, view.tr("fallback")),
      h("p", { "data-brain-always": "" }, view.tr("fallbackHint", { always })),
    ),
    h("div", { class: "connection-actions" }, chips, add),
  );
}

/** The Roles group. */
export function rolesGroup(view: RolesView): HTMLElement {
  const only = h("input", {
    class: "desk-check",
    type: "checkbox",
    role: "switch",
    checked: view.roles.localOnly,
    "data-brain-local-only": "",
    "aria-label": view.tr("localOnly"),
    onChange: (event: Event) => view.localOnly((event.target as HTMLInputElement).checked),
  });
  // Under Only on this computer nothing is asked of endue AI: shown off, and held.
  const quick = h("input", {
    class: "desk-check",
    type: "checkbox",
    role: "switch",
    checked: view.roles.endueDecisions && !view.roles.localOnly,
    disabled: view.roles.localOnly,
    "data-brain-endue-decisions": "",
    "aria-label": view.tr("endueDecisions"),
    onChange: (event: Event) => view.endueDecisions((event.target as HTMLInputElement).checked),
  });
  return h(
    "section",
    { class: "settings-group brain-roles", "data-brain-roles": "" },
    h("h2", {}, view.tr("roles")),
    h(
      "div",
      { class: "settings-group-rows" },
      row(view.tr("talk"), view.tr("talkHint"), menu(view, "talk", view.roles.talk || "endue")),
      row(view.tr("work"), view.tr("workHint"), menu(view, "work", view.roles.work)),
      asking(view),
      fallbackRow(view),
      row(view.tr("localOnly"), view.tr("localOnlyHint"), only),
      row(view.tr("endueDecisions"), view.tr("endueDecisionsHint"), quick),
    ),
  );
}
