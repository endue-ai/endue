/**
 * Several windows of one app (ADR 0212). A file opener whose first surface says `instances:
 * "per-file"` opens a window of its own for each file: each window is an instance of the app,
 * and its key is what the runtime keys the window's frame, surface, buffers and sleep by, and what
 * the window manager and the compositor seat it by. The first window's key is the app id itself,
 * so an app with one window is keyed as it always was; the n-th is `<app id>@<n>`, whose page
 * loads on a host of its own, `<surface>--<n>.<app label>`, and calls as the app: grants,
 * commands and settings stay per app. An app id never holds an `@`.
 */
import type { AppManifest } from "@endue-ai/bridge";

const MARK = "@";
/** A window's key after the first: an app id (as the manifest has it), `@`, its number. */
const KEY = /^([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+)@([1-9][0-9]*)$/;
/** How many command runs each remember the window that started them. */
const RUNS_KEPT = 64;

/** The key of an app's `n`-th window: the app id for its first. */
export function instanceKey(app: string, n: number): string {
  return n <= 1 ? app : `${app}${MARK}${n}`;
}

/** The app a window's key belongs to; an app id (or any other surface's id) is its own. */
export function appOf(key: string): string {
  return KEY.exec(key)?.[1] ?? key;
}

/** Which window of its app a key names: 1 for the app id. */
export function instanceNumber(key: string): number {
  return Math.max(1, Number(KEY.exec(key)?.[2] ?? 1));
}

/** The surface label an app's `n`-th window loads on: `main`, then `main--2` (its host's first label). */
export function instanceSurface(surface: string, n: number): string {
  return n <= 1 ? surface : `${surface}--${n}`;
}

/** Whether an app's first surface opens a window of its own for each file. */
export function perFile(manifest: AppManifest | undefined): boolean {
  return manifest?.surfaces?.[0]?.instances === "per-file";
}

/**
 * The windows each mounted app has open, by key, in the order they opened. A window opened
 * after the first takes the next number its app has not used this session, so no host is used
 * twice: a host's page is the window's own. Which window of an app is in use is the one that last
 * had the focus or called the desk.
 */
export class AppInstances {
  readonly #open = new Set<string>();
  readonly #used = new Map<string, number>();
  readonly #recent = new Map<string, string>();
  /** Command runs (cmd.invoke) by invocation id: the window whose run it is hears its answer. */
  readonly #runs = new Map<string, string>();

  add(key: string): void {
    this.#open.add(key);
    const app = appOf(key);
    this.#used.set(app, Math.max(this.#used.get(app) ?? 1, instanceNumber(key)));
  }

  delete(key: string): boolean {
    if (this.#recent.get(appOf(key)) === key) this.#recent.delete(appOf(key));
    return this.#open.delete(key);
  }

  has(key: string): boolean {
    return this.#open.has(key);
  }

  keys(): string[] {
    return [...this.#open];
  }

  /** An app's open windows, the first it opened first. */
  of(app: string): string[] {
    return this.keys().filter((key) => appOf(key) === app);
  }

  /**
   * The key an app's next window takes: its first window's when that is closed, else a new one;
   * none that is `taken`.
   */
  mint(app: string, taken: (key: string) => boolean = () => false): string {
    if (!this.#open.has(app) && !taken(app)) return app;
    let n = (this.#used.get(app) ?? 1) + 1;
    while (taken(instanceKey(app, n))) n++;
    return instanceKey(app, n);
  }

  /** Window `key` had the focus or called the desk: it is its app's window in use. */
  touch(key: string): void {
    if (this.#open.has(key)) this.#recent.set(appOf(key), key);
  }

  /** An app's window in use: the one touched last, else the last it opened. */
  inUse(app: string): string | undefined {
    const recent = this.#recent.get(app);
    return recent !== undefined && this.#open.has(recent) ? recent : this.of(app).at(-1);
  }

  /** `key` is an open window, or an app's window in use; undefined when it has none. */
  resolve(key: string): string | undefined {
    return this.#open.has(key) ? key : this.inUse(key);
  }

  /** Window `key` started the command run `invocationId`: its answer goes there. */
  ran(invocationId: string, key: string): void {
    this.#runs.set(invocationId, key);
    const oldest = this.#runs.keys().next().value;
    if (this.#runs.size > RUNS_KEPT && oldest !== undefined) this.#runs.delete(oldest);
  }

  /** The window whose run `invocationId` is, once its answer comes; else the app's in use. */
  answered(invocationId: string, app: string): string | undefined {
    const key = this.#runs.get(invocationId);
    this.#runs.delete(invocationId);
    return key !== undefined && this.#open.has(key) ? key : this.inUse(app);
  }
}
