/**
 * The buffer list (like Emacs's buffers): what is open, apart from where it shows. Every app
 * surface on the grid is a buffer; an app may open more (a file each, say) and shows them in its
 * own surface. The list keeps the order buffers were used in, most recent first.
 */

export interface Buffer {
  id: string;
  name: string;
  /** The app that shows it. */
  app: string;
  /**
   * The app's window that shows it, when that is not its first (ADR 0212): `<app>@<n>`.
   * Absent: the app's first window, whose key is the app id.
   */
  instance?: string;
  /** The file it holds, as a bridge path, when it holds one. */
  path?: string;
  /** Changed since it was opened or saved. */
  modified: boolean;
  /**
   * What works in it, by name, where its change is work under way with nothing to save: the
   * program a terminal's session runs, as its app told it (desk.buffers.update). Absent: unnamed.
   */
  work?: string;
  /** The app's own surface rather than a buffer the app opened. */
  surface: boolean;
}

/** The app whose buffers are sessions: one that is `modified` runs a program, and saves nothing. */
const TERMINAL = "endue.terminal";

/**
 * Whether a buffer is a program that runs: a terminal's session with work under way. There is
 * nothing in it to save, so what is asked of it, and done with it, is not what a file's is.
 */
export function runsProgram(buffer: Pick<Buffer, "app" | "surface" | "modified">): boolean {
  return programOf(buffer) && buffer.modified;
}

/** Whether a buffer is one that runs programs, running now or not. */
export function programOf(buffer: Pick<Buffer, "app" | "surface">): boolean {
  return buffer.app === TERMINAL && !buffer.surface;
}

/** The key of the window that shows a buffer: its instance, or its app's first window. */
export function windowOf(buffer: Pick<Buffer, "app" | "instance">): string {
  return buffer.instance ?? buffer.app;
}

/** What changes of a buffer; a `work` of no name takes the name away. */
export type BufferPatch = Partial<Pick<Buffer, "name" | "modified" | "path" | "work">>;

/** Why buffers go without a buffer close: their window closes, or the desk quits. */
export type Leaving = "close" | "quit";

/** What a guard is told: the buffers about to go, why, and how to say it is asking the person. */
export interface Going {
  buffers: Buffer[];
  leaving: Leaving;
  /** The guard is about to ask the person (the shell then waits for the answer, however long). */
  asking(): void;
  /**
   * The person already said what becomes of the programs that run in them: they end. Only what
   * could be saved is still asked about.
   */
  programs?: "end";
}

/** Whether buffers may go (Emacs's kill-buffer-query-functions): false keeps them, and their window. */
export type Guard = (going: Going) => Promise<boolean>;

export class Buffers {
  readonly #byId = new Map<string, Buffer>();
  /** Ids, most recently used first. */
  #recent: string[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #guards = new Set<Guard>();

  add(buffer: Buffer): Buffer {
    this.#byId.set(buffer.id, { ...buffer });
    this.#recent = [...this.#recent.filter((id) => id !== buffer.id), buffer.id];
    this.#emit();
    return buffer;
  }

  update(id: string, patch: BufferPatch): Buffer | undefined {
    const buffer = this.#byId.get(id);
    if (!buffer) return undefined;
    const next = { ...buffer, ...patch };
    // A name is kept only while there is work to name.
    if (!next.work || !next.modified) delete next.work;
    this.#byId.set(id, next);
    this.#emit();
    return next;
  }

  remove(id: string): Buffer | undefined {
    const buffer = this.#byId.get(id);
    if (!buffer) return undefined;
    this.#byId.delete(id);
    this.#recent = this.#recent.filter((other) => other !== id);
    this.#emit();
    return buffer;
  }

  /** Mark a buffer as the one in use now. */
  touch(id: string): void {
    if (!this.#byId.has(id) || this.#recent[0] === id) return;
    this.#recent = [id, ...this.#recent.filter((other) => other !== id)];
    this.#emit();
  }

  get(id: string): Buffer | undefined {
    const buffer = this.#byId.get(id);
    return buffer ? { ...buffer } : undefined;
  }

  /** Most recently used first. */
  list(): Buffer[] {
    return this.#recent.flatMap((id) => {
      const buffer = this.get(id);
      return buffer ? [buffer] : [];
    });
  }

  /** The buffer in use now: the most recently used. */
  current(): Buffer | undefined {
    const id = this.#recent[0];
    return id === undefined ? undefined : this.get(id);
  }

  byPath(path: string): Buffer | undefined {
    return this.list().find((buffer) => buffer.path === path);
  }

  /** An app's buffers, in every window of it, most recently used first. */
  ofApp(app: string): Buffer[] {
    return this.list().filter((buffer) => buffer.app === app);
  }

  /** The buffers one window of an app shows (by its key: the app id for its first). */
  ofWindow(key: string): Buffer[] {
    return this.list().filter((buffer) => windowOf(buffer) === key);
  }

  /**
   * The buffer `step` places from `from` in a stable order (by app, then name), wrapping around,
   * for next and previous. Undefined when there are none.
   */
  step(from: string | undefined, step: number): Buffer | undefined {
    const order = [...this.#byId.values()].sort(
      (a, b) =>
        a.app.localeCompare(b.app) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
    if (order.length === 0) return undefined;
    const at = order.findIndex((buffer) => buffer.id === from);
    const index = at === -1 ? (step > 0 ? 0 : order.length - 1) : at + step;
    return order[((index % order.length) + order.length) % order.length];
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Ask `guard` before buffers go with their window or the desk (desk.buffers asks the person). */
  guard(guard: Guard): () => void {
    this.#guards.add(guard);
    return () => this.#guards.delete(guard);
  }

  /**
   * Whether buffers may go: the buffers of `apps` (their windows' keys) as the window showing
   * them closes, or every buffer as the desk quits. Each guard is asked in turn, and the first that
   * says no keeps them.
   */
  async mayGo(
    leaving: Leaving,
    options: { apps?: readonly string[]; asking?: () => void; programs?: "end" } = {},
  ): Promise<boolean> {
    const { apps, asking = () => {}, programs } = options;
    const buffers = this.list().filter((b) => apps === undefined || apps.includes(windowOf(b)));
    if (buffers.length === 0) return true;
    for (const guard of [...this.#guards]) {
      if (!(await guard({ buffers, leaving, asking, ...(programs ? { programs } : {}) })))
        return false;
    }
    return true;
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** The last part of a bridge path: `~/notes/a.md` → `a.md`. */
export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || trimmed;
}
