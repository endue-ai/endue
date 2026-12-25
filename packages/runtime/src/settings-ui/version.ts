/**
 * Settings › General's "Version and updates": the running build (its version and commit) and what
 * its updater is doing, on which channel and when it last looked (ADR 0054, ADR 0291). It follows
 * `update.changed` while it is shown. A build that does not update itself (a local package, a
 * development build) has no `update.status`: it still says its version, read with the core's
 * `desk.about.read`, and that it does not update. A host that knows neither shows nothing.
 */
import { BridgeCallError, type BridgeClient, type UpdateStatus } from "@endue-ai/bridge";
import { showError } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h } from "../shell/dom";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
type Copy = KeyOf<Id, "version">;
const say = (language: SettingsLanguage, key: Copy, values?: Record<string, string>) =>
  text(language, `version.${key}`, values);

const ABOUT = "desk.about.read";
/** The workspace's version, which a build outside a release reports (`release.rs`). */
const DEVELOPMENT = "0.0.0";
/** A commit's digits as people read them. */
const SHORT = 7;

const STATE: Record<UpdateStatus["state"], Copy> = {
  idle: "idle",
  checking: "checking",
  "up-to-date": "upToDate",
  available: "available",
  downloading: "downloading",
  staged: "staged",
  applying: "applying",
  failed: "failed",
};
const CHANNEL: Record<UpdateStatus["channel"], Copy> = {
  stable: "stable",
  beta: "beta",
  canary: "canary",
};

/** What the group draws. `updates` is the updater's status, or false for a build without one. */
export interface Running {
  version: string;
  commit?: string;
  updates?: UpdateStatus | false;
}

export interface VersionSection {
  el: HTMLElement;
  /** The first answer, drawn. */
  ready: Promise<void>;
  dispose(): void;
}

export interface VersionDeps {
  bridge: Pick<BridgeClient, "call" | "onEvent">;
  commands: { run(id: string): Promise<unknown> };
  language: SettingsLanguage;
}

const words = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** The version and commit in `desk.about.read`'s answer, if it has them. */
function aboutBuild(answer: unknown): Running | undefined {
  const app = (answer as { app?: { version?: unknown; commit?: unknown } } | undefined)?.app;
  const version = words(app?.version);
  const commit = words(app?.commit);
  return version ? { version, ...(commit ? { commit } : {}) } : undefined;
}

/** The running build, from its updater or, for a build without one, from the core. */
export async function readRunning(deps: VersionDeps): Promise<Running | undefined> {
  try {
    const scope = { permission: "update:manage" as const };
    const status = await deps.bridge.call("update.status", { scope });
    return { ...status.current, updates: status };
  } catch (error) {
    const build = aboutBuild(await deps.commands.run(ABOUT).catch(() => undefined));
    const none = error instanceof BridgeCallError && error.code === "unsupported";
    return build && (none ? { ...build, updates: false } : build);
  }
}

/** Whether `version` is a development build's, which names no release. */
export const isDevelopment = (version: string): boolean => version === DEVELOPMENT;

/** "Version 0.8.1", or that this is a development build. */
export const versionLine = ({ version }: Running, language: SettingsLanguage): string =>
  isDevelopment(version) ? say(language, "development") : say(language, "number", { version });

/** What the updater is doing, on which channel and when it last looked; empty when unknown. */
export function updatesLine(updates: Running["updates"], language: SettingsLanguage): string {
  if (updates === undefined) return "";
  if (updates === false) return say(language, "none");
  const { state, channel, checkedAt, release, received = 0, total } = updates;
  const percent = total ? Math.min(100, Math.floor((received * 100) / total)) : 0;
  const doing = say(language, STATE[state], {
    version: release?.version ?? "",
    percent: String(percent),
  });
  const line = [doing, say(language, CHANNEL[channel])];
  const when = checkedWhen(checkedAt, language);
  if (when) line.push(say(language, "checked", { when }));
  return line.join(" · ");
}

/**
 * When the updater last read its channel (`checkedAt`, RFC 3339), written in `language`; nothing
 * for a missing or unreadable time. Settings › General and About endue both write it this way.
 */
export function checkedWhen(
  checkedAt: string | undefined,
  language: string,
  zone: { timeZone?: string } = {},
): string | undefined {
  const checked = new Date(checkedAt || Number.NaN);
  if (Number.isNaN(checked.getTime())) return undefined;
  const style = { dateStyle: "medium", timeStyle: "short", ...zone } as const;
  return new Intl.DateTimeFormat(language, style).format(checked);
}

export function mountVersion(deps: VersionDeps): VersionSection {
  const { bridge, language } = deps;
  const number = h("span", { "data-version": "" });
  const updates = h("p", { "data-version-updates": "" });
  const commit = h("code", { "data-version-commit": "" });
  const trouble = h("div", { hidden: true });
  const el = h(
    "section",
    { class: "settings-group settings-version", hidden: true },
    h("h3", {}, say(language, "group")),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row" },
        h("div", { class: "settings-row-label" }, number, updates, commit),
        trouble,
      ),
    ),
  );
  let gone = false;
  /** The updater spoke while the first answer was on its way: that answer is the older one. */
  let heard = false;
  const draw = (running: Running) => {
    number.textContent = versionLine(running, language);
    updates.textContent = updatesLine(running.updates, language);
    updates.hidden = updates.textContent === "";
    const status = running.updates || undefined;
    // Why the last one failed, once the core said: its own words are behind Details.
    const reason = status?.state === "failed" ? status.reason : undefined;
    showError(
      trouble,
      reason ? { title: say(language, "stays"), error: reason, look: "compact" } : null,
    );
    const short = running.commit?.slice(0, SHORT);
    commit.textContent = short ? say(language, "commit", { commit: short }) : "";
    commit.title = running.commit ?? "";
    commit.hidden = !short;
    el.hidden = false;
  };
  const off = bridge.onEvent((event) => {
    if (event.event !== "update.changed") return;
    heard = true;
    draw({ ...event.data.current, updates: event.data });
  });
  const ready = readRunning(deps).then((running) => {
    if (running && !gone && !heard) draw(running);
  });
  return {
    el,
    ready,
    dispose() {
      gone = true;
      off();
    },
  };
}
