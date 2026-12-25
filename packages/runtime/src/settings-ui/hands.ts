/**
 * Settings › Hand gestures (ADR 0510): the switch, the hand followed first, the sensitivity, and
 * one row per gesture whose menu picks what it does: a hand action (the pointer, waking or putting
 * gesture control to sleep) or any desk command. A changed row has its own Reset; every row the
 * person changed is kept in desk.hands.bindings, so the defaults can change under the rest.
 */
import type { Commands } from "../commands";
import {
  DEFAULT_BINDINGS,
  fits,
  HAND_ACTIONS,
  HANDS_BINDINGS,
  HANDS_ENABLED,
  HANDS_HAND,
  HANDS_SENSITIVITY,
  isHandBinding,
  rebind,
  resolveBindings,
} from "../hands/bindings";
import { actionText, gestureText, type HandsCopy, handsText } from "../hands/copy";
import { GESTURES, type Gesture } from "../hands/types";
import type { Settings } from "../settings";
import { h, render } from "../shell/dom";
import type { SettingsLanguage } from "./copy";

export interface HandsSettingsOptions {
  settings: Settings;
  commands: Pick<Commands, "list">;
  language: SettingsLanguage;
}

/** One entry of a gesture's menu. */
export interface HandChoice {
  action: string;
  args?: unknown;
  label: string;
}

/** The sensitivities offered, by name. */
export const SENSITIVITIES = { low: 0.7, normal: 1, high: 1.4 } as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What `gesture` may do: nothing, the hand actions that fit it, the defaults' fills, then commands. */
export function choicesFor(
  gesture: Gesture,
  commands: Pick<Commands, "list">,
  language: SettingsLanguage,
): HandChoice[] {
  const t = (key: HandsCopy) => handsText(language, key);
  const hand = HAND_ACTIONS.filter((action) => fits(gesture, action)).map((action) => ({
    action,
    label: actionText(language, action) ?? action,
  }));
  const fills: HandChoice[] = [
    { action: "desk.windows.fill", args: { fill: "left" }, label: t("fillLeft") },
    { action: "desk.windows.fill", args: { fill: "right" }, label: t("fillRight") },
    { action: "desk.windows.fill", args: { fill: "full" }, label: t("fillFull") },
  ];
  const listed = commands
    .list()
    .filter((c) => !c.id.startsWith("pointer.") && !c.id.startsWith("hands."))
    .map((c) => ({ action: c.id, label: c.title || c.id }))
    .sort((a, b) => a.label.localeCompare(b.label, language));
  return [{ action: "", label: t("none") }, ...hand, ...fills, ...listed];
}

export function mountHandsSettings(options: HandsSettingsOptions): {
  el: HTMLElement;
  dispose(): void;
} {
  const { settings, commands, language } = options;
  const t = (key: HandsCopy) => handsText(language, key);
  const el = h("div", { class: "settings-panel-body settings-hands" });
  const personal = () => settings.get<unknown>(HANDS_BINDINGS, []);
  const row = (title: string, hint: string | undefined, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row" },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, title),
        hint ? h("p", {}, hint) : null,
      ),
      control,
    );
  const select = (label: string, key: string, value: string, items: [string, string][]) => {
    const node = h(
      "select",
      { class: "input desk-select", "aria-label": label, "data-key": key },
      items.map(([v, text]) => h("option", { value: v }, text)),
    );
    node.value = value;
    return node;
  };

  const general = () => {
    const enabled = settings.get<boolean>(HANDS_ENABLED, false) === true;
    // A checkbox, as the declared settings draw a switch (desk-check).
    const toggle = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": t("enabled"),
      "data-key": "hands-enabled",
      onChange: () => settings.set(HANDS_ENABLED, toggle.checked),
    });
    toggle.checked = enabled;
    const hand = select(t("hand"), "hands-hand", settings.get<string>(HANDS_HAND, "right"), [
      ["right", t("right")],
      ["left", t("left")],
    ]);
    hand.addEventListener("change", () => settings.set(HANDS_HAND, hand.value));
    const now = settings.get<number>(HANDS_SENSITIVITY, 1);
    const named = Object.entries(SENSITIVITIES).find(([, v]) => v === now)?.[0] ?? "normal";
    const sensitivity = select(t("sensitivity"), "hands-sensitivity", named, [
      ["low", t("low")],
      ["normal", t("normal")],
      ["high", t("high")],
    ]);
    sensitivity.addEventListener("change", () =>
      settings.set(
        HANDS_SENSITIVITY,
        SENSITIVITIES[sensitivity.value as keyof typeof SENSITIVITIES],
      ),
    );
    return h(
      "section",
      { class: "settings-group" },
      h("h3", {}, t("title")),
      h(
        "div",
        { class: "settings-group-rows" },
        row(t("enabled"), t("enabledHint"), toggle),
        row(t("hand"), t("handHint"), hand),
        row(t("sensitivity"), t("sensitivityHint"), sensitivity),
      ),
    );
  };

  const gestureRow = (gesture: Gesture, bound: ReturnType<typeof resolveBindings>) => {
    const choices = choicesFor(gesture, commands, language);
    const current = bound.get(gesture);
    let index = choices.findIndex(
      (c) => c.action === (current?.action ?? "") && same(c.args, current?.args),
    );
    if (index < 0 && current) {
      // A command no list offers (an app's that is off now, or args of the person's own).
      choices.push({ ...current, label: current.action });
      index = choices.length - 1;
    }
    const menu = h(
      "select",
      {
        class: "input desk-select",
        "aria-label": gestureText(language, gesture),
        "data-key": `hands-${gesture}`,
      },
      choices.map((c, i) => h("option", { value: String(i) }, c.label)),
    );
    menu.value = String(Math.max(0, index));
    menu.addEventListener("change", () => {
      const choice = choices[Number(menu.value)];
      if (choice)
        settings.set(HANDS_BINDINGS, rebind(personal(), gesture, choice.action, choice.args));
    });
    const changed = (Array.isArray(personal()) ? (personal() as unknown[]) : []).some(
      (b) => isHandBinding(b) && b.gesture === gesture,
    );
    const reset = h(
      "button",
      {
        type: "button",
        class: "btn btn-xs btn-outline",
        hidden: !changed,
        "data-key": `hands-reset-${gesture}`,
        onClick: () => {
          const fallback = DEFAULT_BINDINGS.find((b) => b.gesture === gesture);
          settings.set(
            HANDS_BINDINGS,
            rebind(personal(), gesture, fallback?.action ?? "", fallback?.args),
          );
        },
      },
      t("reset"),
    );
    return row(gestureText(language, gesture), undefined, h("div", {}, menu, reset));
  };

  const gestures = () => {
    const bound = resolveBindings(personal());
    return h(
      "section",
      { class: "settings-group" },
      h("h3", {}, t("gestures")),
      h("p", { class: "settings-footnote" }, t("gesturesHint")),
      h(
        "div",
        { class: "settings-group-rows" },
        GESTURES.map((gesture) => gestureRow(gesture, bound)),
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-key": "hands-reset-all",
          onClick: () => settings.set(HANDS_BINDINGS, []),
        },
        t("resetAll"),
      ),
    );
  };

  const draw = () => render(el, () => [general(), gestures()]);
  draw();
  const keys = [HANDS_ENABLED, HANDS_HAND, HANDS_SENSITIVITY, HANDS_BINDINGS];
  const off = settings.onChange((changed) => {
    if (changed.some((key) => keys.includes(key))) draw();
  });
  return { el, dispose: off };
}
