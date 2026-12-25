/**
 * Names on the desk's edges for a new desk's first week (ADR 0817). The edges' buttons are icons a
 * tooltip names; for the first seven days a word stands under each one too, the agent's or the
 * space's name, Search, All apps, Arrange, so a person learns them by sight; then the icons stand
 * alone, and the tooltips still name them. The desk's store keeps when the week began
 * (`edge-names`). `desk.shell.names` says `week` (the default), `always` or `off`. The shell's
 * root says whether they show (`data-names`); each bar puts a word after its button
 * (`withName`) that only then shows (`names.css`). Settings › Appearance › Desk edges writes it.
 */
import type { BridgeClient, SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import type { ShellCtx } from "./context";
import { type Child, h } from "./dom";

export const NAMES = "desk.shell.names";
/** Where the desk's store keeps when the week began. */
export const NAMES_KEY = "edge-names";
/** How long the names show on a new desk. */
export const NAME_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** For the first week, always, or never. */
export type Names = "week" | "always" | "off";
export const NAME_CHOICES: readonly Names[] = ["week", "always", "off"];

export const NAME_SETTINGS: Record<string, SettingContribution> = {
  [NAMES]: {
    kind: "string",
    choices: [...NAME_CHOICES],
    default: "week",
    description:
      "Words under the buttons on the desk's edges (ADR 0817): `week` for the first seven days of a desk, then the icons alone; `always`; `off`. The tooltips name every button either way.",
  },
};

/** How the names show; for the first week, with no settings at all. */
export function namesOf(settings: Pick<Settings, "get"> | undefined): Names {
  const value = settings?.get<unknown>(NAMES);
  return NAME_CHOICES.find((n) => n === value) ?? "week";
}

/** Whether the names show at `now`, for a week that began at `since` (none yet: not yet). */
export function namesShown(names: Names, since: number | undefined, now: number): boolean {
  if (names !== "week") return names === "always";
  return since !== undefined && now >= since && now - since < NAME_DAYS * DAY_MS;
}

/** When the week began, as the store kept it; undefined when it holds none. */
export function sinceOf(value: unknown): number | undefined {
  const since = (value as { since?: unknown } | null | undefined)?.since;
  return typeof since === "number" && Number.isFinite(since) ? since : undefined;
}

/** A bar's button with its word after it, which shows only while the names do. */
export function withName(button: HTMLElement, word: string | undefined): Child {
  if (!word) return button;
  return [button, h("span", { class: "bar-name", "aria-hidden": "true" }, word)];
}

/**
 * Say on the shell's root whether the names show, and follow the setting, the week and its end;
 * without the desk's store (`core`) the week never begins. Returns its end.
 */
export function mountNames(
  root: HTMLElement,
  ctx: ShellCtx,
  core: Pick<BridgeClient, "call"> | undefined,
): () => void {
  const settings = ctx.runtime.settings;
  let since: number | undefined;
  let gone = false;
  let cancel: (() => void) | undefined;
  const mark = () => {
    cancel?.();
    cancel = undefined;
    const now = ctx.wall();
    const names = namesOf(settings);
    const shown = namesShown(names, since, now);
    root.dataset.names = shown ? "on" : "off";
    // Shown for the week: off again when it ends.
    if (shown && names === "week" && since !== undefined)
      cancel = ctx.ticker.after(since + NAME_DAYS * DAY_MS - now, mark);
  };
  mark();
  if (core) {
    void (ctx.started ?? Promise.resolve())
      .then(() => core.call("store.get", { key: NAMES_KEY }))
      .then(
        (stored) => (stored as { value?: unknown } | undefined)?.value,
        () => undefined,
      )
      .then((value) => {
        if (gone) return;
        since = sinceOf(value);
        if (since === undefined) {
          since = ctx.wall();
          void core.call("store.set", { key: NAMES_KEY, value: { since } }).catch(() => {});
        }
        mark();
      });
  }
  const off = settings?.onChange?.((keys) => keys.includes(NAMES) && mark()) ?? (() => {});
  return () => {
    gone = true;
    cancel?.();
    off();
    delete root.dataset.names;
  };
}
