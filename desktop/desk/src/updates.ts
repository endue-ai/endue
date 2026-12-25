/**
 * The desk's own updates on the shell (ADR 0054). The core's update.* (the runtime holds
 * update:manage) drives one row in the rail's attention list: the download's progress, then "Desk
 * 0.2.0 is ready" with Restart to update. The person hears once per staged version, across
 * restarts. The commands desk.update.check, .download, .apply and .notes reach the same calls; an
 * apply asked by anyone but the person (an app, an agent) waits for the person to say yes. A
 * build that does not update itself shows nothing and registers nothing. All of it is in the desk's
 * language, not the OS's: the row and the commands' names follow a change of it (ADR 0250).
 */
import {
  type BridgeClient,
  type BridgeEvent,
  type Language,
  messageText,
  type UpdateStatus,
} from "@endue-ai/bridge";
import { checkedWhen } from "@endue-ai/runtime";
import * as catalogs from "./catalogs";
import type { LanguageSource } from "./palette-language";

/** The attention row's id. */
export const ROW = "desk.update";
/** Where the last announced version is kept. */
export const NOTIFIED = "desk.update.notified";

const SCOPE = { scope: { permission: "update:manage" } } as const;

export type Lang = Language;

export interface UpdateRow {
  id: string;
  text: string;
  action?: { label: string; command: string };
}

/** Who runs a command: another caller by id, or the person when absent. */
interface From {
  caller?: string;
}

export interface UpdatesHost {
  core: Pick<BridgeClient, "call" | "onEvent">;
  ready: Promise<void>;
  /** The desk's language, and each change of it. */
  language: LanguageSource;
  /** Put this module's row in the rail's attention list, or take it out. */
  show(row: UpdateRow | null): void;
  commands: {
    define(
      id: string,
      spec: {
        title: () => string;
        keywords: string[];
        owner: string;
        run(args: unknown, from: From): unknown;
      },
    ): () => void;
    has(id: string): boolean;
    run(id: string, args?: unknown): Promise<unknown>;
  };
  notify(input: {
    caller: string;
    title: string;
    body?: string;
    level?: "info" | "warning";
    actions?: Array<{ label: string; command: string; args?: unknown }>;
  }): void;
  /** The version last announced, kept across restarts. */
  memory: { get(): string | null; set(version: string): void };
}

/** The words of updates, from the app's catalogs (messages/, ADR 0250), English for a missing one. */
const PREFIX = "desk.updates.";
type UpdateWord = keyof typeof catalogs.en extends infer K
  ? K extends `desk.updates.${infer W}`
    ? W
    : never
  : never;
function wordsOf(lang: Lang): Record<UpdateWord, string> {
  const keys = Object.keys(catalogs.en).filter((id) => id.startsWith(PREFIX));
  return Object.fromEntries(
    keys.map((id) => [id.slice(PREFIX.length), messageText(catalogs, lang, id)]),
  ) as Record<UpdateWord, string>;
}
const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/gu, (_, key: string) => String(values[key] ?? ""));

/** The attention row for a status, or none. */
export function rowFor(status: UpdateStatus, lang: Lang): UpdateRow | null {
  const copy = wordsOf(lang);
  const v = status.release?.version;
  if (!v) return null;
  const apply = { command: "desk.update.apply" };
  switch (status.state) {
    case "downloading": {
      const p = status.total ? Math.floor(((status.received ?? 0) * 100) / status.total) : 0;
      return { id: ROW, text: fill(copy.downloading, { v, p }) };
    }
    case "available":
      return {
        id: ROW,
        text: fill(copy.available, { v }),
        action: { label: copy.download, command: "desk.update.download" },
      };
    case "applying":
      return { id: ROW, text: fill(copy.applying, { v }) };
    case "failed":
      return status.staged
        ? {
            id: ROW,
            text: fill(copy.failed, { v, r: status.reason ?? "" }),
            action: { label: copy.retry, ...apply },
          }
        : null;
    default:
      return status.staged
        ? { id: ROW, text: fill(copy.ready, { v }), action: { label: copy.restart, ...apply } }
        : null;
  }
}

/**
 * What About endue says of the updater. "Up to date." only after a check that worked; a failed
 * check says it could not check, and when it last could (#2033).
 */
function updaterText(status: UpdateStatus, lang: Lang): string {
  const copy = wordsOf(lang);
  const v = status.release?.version;
  if (status.state === "applying" && v) return fill(copy.applying, { v });
  if (status.staged && v) return fill(copy.stagedAbout, { v });
  const when = checkedWhen(status.checkedAt, lang);
  const last = when ? ` ${fill(copy.lastChecked, { when })}` : "";
  const failed = `${copy.couldNotCheck}${last}`;
  // A state that names a build and gives none tells nothing more than a failed check.
  const build = (word: string) => (v ? fill(word, { v }) : failed);
  switch (status.state) {
    case "up-to-date":
      return copy.upToDate;
    case "idle":
      return copy.notChecked;
    case "checking":
      return `${copy.checkingAbout}${last}`;
    case "available":
      return build(copy.availableAbout);
    case "downloading":
      return build(copy.downloadingAbout);
    case "applying":
      return build(copy.applying);
    case "failed":
      return v ? fill(copy.refusedAbout, { v }) : failed;
    default:
      return failed;
  }
}

/** About endue: the running build, the channel it follows and what its updater last found. */
export function aboutText(status: UpdateStatus, lang: Lang): { title: string; body: string } {
  const copy = wordsOf(lang);
  const { version, commit } = status.current;
  const title = fill(copy.about, { v: commit ? `${version} (${commit})` : version });
  return {
    title,
    body: `${fill(copy.channel, { c: status.channel })} ${updaterText(status, lang)}`,
  };
}

export function installUpdates(host: UpdatesHost): () => void {
  const lang = () => host.language.get().lang;
  const offs: Array<() => void> = [];
  let active = true;
  let latest: UpdateStatus | undefined;
  /** The last refusal announced, so one reason is said once. */
  let refused: string | undefined;
  const call = (method: "update.status" | "update.check" | "update.download" | "update.apply") =>
    host.core.call(method, SCOPE);

  const show = (status: UpdateStatus) => {
    latest = status;
    const copy = wordsOf(lang());
    host.show(rowFor(status, lang()));
    const v = status.release?.version;
    if (status.state === "staged" && status.staged && v && host.memory.get() !== v) {
      host.memory.set(v);
      const title = fill(copy.ready, { v });
      // Later closes the notice; the rail keeps its row and the build stays staged.
      const actions = [
        { label: copy.restart, command: "desk.update.apply" },
        { label: copy.onRestart, command: "desk.update.on-restart", args: { version: v } },
        { label: copy.later, command: "desk.update.later" },
      ];
      host.notify({ caller: "desk", title, body: copy.readyBody, level: "info", actions });
    }
    // A build the desk refused (a bad signature or sha256) is said once, with why.
    const why = status.reason;
    if (status.state === "failed" && !status.staged && v && why && refused !== `${v} ${why}`) {
      refused = `${v} ${why}`;
      host.notify({
        caller: "desk",
        title: fill(copy.refused, { v }),
        body: why,
        level: "warning",
      });
    }
  };

  /** The person says yes before another caller restarts the desk. */
  const confirmed = async (from: From, onRestart = false) => {
    if (!from.caller) return true;
    if (!host.commands.has("desk.palette.pick")) return false;
    const copy = wordsOf(lang());
    const v = latest?.release?.version ?? "";
    const choice = await host.commands
      .run("desk.palette.pick", {
        title: fill(onRestart ? copy.confirmOnRestart : copy.confirm, { caller: from.caller, v }),
        items: [
          { id: "restart", label: onRestart ? copy.onRestart : copy.restartNow },
          { id: "later", label: copy.notNow },
        ],
      })
      .catch(() => undefined);
    return choice === "restart";
  };

  const define = (
    id: string,
    title: UpdateWord,
    run: (from: From, args: unknown) => Promise<unknown>,
    options: { irreversible?: boolean } = {},
  ) =>
    offs.push(
      host.commands.define(id, {
        title: () => wordsOf(lang())[title],
        keywords: ["update", "upgrade", "release", "restart"],
        owner: "desk",
        run: (args, from) => run(from, args),
        ...options,
      }),
    );

  const start = async () => {
    await host.ready;
    const status = await call("update.status").catch(() => undefined);
    if (!active || !status) return;
    offs.push(
      host.core.onEvent((event: BridgeEvent) => {
        if (event.event === "update.changed") show(event.data);
      }),
    );
    define("desk.update.check", "checkCommand", () => call("update.check"));
    define("desk.update.download", "downloadCommand", () => call("update.download"));
    define(
      "desk.update.apply",
      "applyCommand",
      async (from) => {
        if (!(await confirmed(from))) throw new Error("The person did not agree to restart endue");
        return call("update.apply");
      },
      { irreversible: true },
    );
    define("desk.update.on-restart", "onRestart", async (from, args) => {
      const copy = wordsOf(lang());
      const version = latest?.release?.version;
      const offered =
        typeof args === "object" && args !== null && "version" in args ? args.version : version;
      if (!latest?.staged || !version || offered !== version) throw new Error(copy.changed);
      if (!(await confirmed(from, true))) throw new Error(copy.declined);
      if (!latest?.staged || latest.release?.version !== version) throw new Error(copy.changed);
      await host.core.call("settings.set", { key: "update.on-restart", value: version });
      host.notify({ caller: "desk", title: fill(copy.scheduled, { v: version }), level: "info" });
    });
    define("desk.update.later", "laterCommand", async () => latest);
    define("desk.update.about", "aboutCommand", async () => {
      const shown = aboutText(latest ?? status, lang());
      host.notify({ caller: "desk", ...shown, level: "info" });
      return latest ?? status;
    });
    define("desk.update.notes", "notesCommand", async () => {
      const target = latest?.release?.notes;
      if (!target) throw new Error("There are no release notes to show");
      return host.core.call("shell.open", {
        target,
        scope: { permission: "shell:open", schemes: ["https"] },
      });
    });
    show(status);
    offs.push(
      host.language.watch(
        (s) => s.lang,
        () => latest && host.show(rowFor(latest, lang())),
      ),
    );
  };
  void start();

  return () => {
    active = false;
    for (const off of offs.splice(0)) off();
    host.show(null);
  };
}
