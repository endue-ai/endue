/**
 * The "⋯" panel of an endue AI agent's composer (ADR 0730), as endue.ai's: the model, where the
 * agent works (Computer or Chrome) and on which device, what to make, and when it asks. A choice
 * applies at once; the approval mode is the conversation's, changed on endue AI as it is chosen.
 * On the desk's kit: kit selects, the chosen row on the hover surface, a floating panel.
 */
import type { StudioApprovalLevel, StudioDevice, StudioEnvironment } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { text } from "../parts";
import {
  type Conditions,
  devicesFor,
  FORMATS,
  formatKey,
  LEVELS,
  levelHintKey,
  levelKey,
  plainConditions,
  shortModel,
} from "./conditions";
import type { ThreadControl } from "./controller";
import "./conditions.css";

export interface ConditionsPort {
  get(): Conditions;
  /** The agent's models, its default first, and the default. */
  models(): { models: string[]; default?: string };
  /** The agent's devices, as Studio reads them. */
  devices(): StudioDevice[];
  set(next: Conditions): void;
  /** Change the approval level: the conversation's at once, or the new chat's. */
  level(level: StudioApprovalLevel): void;
  /** Why the last change of the level failed, if it did. */
  failure(): string;
}

/** The port of an agent window's thread: its conditions, and the devices Studio read of `agentId`. */
export function threadConditionsPort(
  ctx: ShellCtx,
  agentId: string,
  control: () => ThreadControl | undefined,
  redraw: () => void,
): ConditionsPort {
  return {
    get: () => control()?.conditions.get() ?? plainConditions(),
    models: () => control()?.conditions.models() ?? { models: [] },
    devices: () => {
      const read = ctx.store.get().endue.facets[agentId];
      return read?.state === "ready" ? read.value.devices : [];
    },
    set: (next) => {
      control()?.conditions.set(next);
      redraw();
    },
    level: (level) => {
      void control()?.conditions.level(level).then(redraw);
      redraw();
    },
    failure: () => control()?.conditions.failure() ?? "",
  };
}

function row(label: string, id: string, ...control: Child[]): HTMLElement {
  return h(
    "div",
    { class: "cond-row" },
    h("label", { class: "cond-label", for: id }, label),
    h("div", { class: "cond-control" }, control),
  );
}

function select(
  id: string,
  options: { value: string; label: string }[],
  value: string,
  onPick: (value: string) => void,
): HTMLSelectElement {
  const el = h(
    "select",
    {
      class: "input cond-select",
      id,
      "data-key": id,
      onChange: (e: Event) => onPick((e.target as HTMLSelectElement).value),
    },
    options.map((o) => h("option", { value: o.value }, o.label)),
  ) as HTMLSelectElement;
  el.value = value;
  return el;
}

/** The panel's rows, drawn again whenever a choice changes. */
export function conditionsRows(ctx: ShellCtx, port: ConditionsPort): Child[] {
  const c = port.get();
  const { models, default: fallback } = port.models();
  const chosenModel = c.model && models.includes(c.model) ? c.model : (fallback ?? models[0]);
  const rows: Child[] = [];
  if (models.length)
    rows.push(
      row(
        text(ctx, "condModel"),
        "cond-model",
        select(
          "cond-model",
          models.map((m) => ({
            value: m,
            label:
              m === fallback
                ? text(ctx, "condModelDefault", { model: shortModel(m) })
                : shortModel(m),
          })),
          chosenModel ?? "",
          (model) => port.set({ ...c, model: model === fallback ? undefined : model }),
        ),
      ),
    );
  const environments: StudioEnvironment[] = ["workspace", "chrome"];
  rows.push(
    h(
      "div",
      { class: "cond-row" },
      h("span", { class: "cond-label" }, text(ctx, "condEnvironment")),
      h(
        "div",
        { class: "cond-control cond-choices", role: "group" },
        environments.map((env) =>
          h(
            "button",
            {
              class: "menu-item cond-choice",
              type: "button",
              "data-key": `cond-env-${env}`,
              "data-environment": env,
              "aria-pressed": c.environment === env ? "true" : "false",
              onClick: () => port.set({ ...c, environment: env, deviceId: undefined }),
            },
            text(ctx, env === "chrome" ? "condChrome" : "condWorkspace"),
          ),
        ),
      ),
    ),
  );
  const devices = devicesFor(port.devices(), c.environment);
  if (devices.length)
    rows.push(
      row(
        text(ctx, "condDevice"),
        "cond-device",
        select(
          "cond-device",
          [
            { value: "", label: text(ctx, "condDeviceAuto") },
            ...devices.map((d) => ({ value: d.id, label: d.name || d.id })),
          ],
          c.deviceId ?? "",
          (id) => port.set({ ...c, deviceId: id || undefined }),
        ),
      ),
    );
  rows.push(
    row(
      text(ctx, "condFormat"),
      "cond-format",
      select(
        "cond-format",
        [
          { value: "", label: text(ctx, "condFormatAuto") },
          ...FORMATS.map((f) => ({ value: f, label: text(ctx, formatKey(f)) })),
        ],
        c.format ?? "",
        (f) => port.set({ ...c, format: (f || undefined) as Conditions["format"] }),
      ),
    ),
  );
  const failure = port.failure();
  rows.push(
    h(
      "div",
      { class: "cond-row is-stacked" },
      h("span", { class: "cond-label" }, text(ctx, "condApproval")),
      h(
        "div",
        { class: "cond-levels", role: "radiogroup", "aria-label": text(ctx, "condApproval") },
        LEVELS.map((level) =>
          h(
            "button",
            {
              class: "menu-item cond-level",
              type: "button",
              role: "radio",
              "data-key": `cond-level-${level}`,
              "data-level": level,
              "aria-checked": c.approval === level ? "true" : "false",
              onClick: () => port.level(level),
            },
            h("span", { class: "cond-level-name" }, text(ctx, levelKey(level))),
            h("span", { class: "cond-level-hint" }, text(ctx, levelHintKey(level))),
          ),
        ),
      ),
      h("p", { class: "cond-note" }, text(ctx, "condScopeNote")),
      failure
        ? h(
            "p",
            { class: "cond-failed", role: "alert" },
            text(ctx, "condApprovalFailed", { message: failure }),
          )
        : null,
    ),
  );
  return rows;
}
