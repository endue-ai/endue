/**
 * The folder Eris's conversation works in (ADR 0892), as the desk shows it: the core's answer
 * (`work.get`), kept in step with `work.changed` and `work.run`, and what the person does with it:
 * give her a folder, end the work there, stop a program she runs. Only the person gives a folder,
 * here or by answering her question; the core refuses it to everyone else. One per desk, by its
 * store. It draws nothing.
 */
import {
  BridgeCallError,
  type BridgeClient,
  type WorkAccess,
  type WorkFilesEvent,
  type WorkFolder,
  type WorkRun,
  type WorkRunEvent,
} from "@endue-ai/bridge";
import type { Store } from "../shell/state";

const SCOPE = { permission: "brain:converse" } as const;

/** Why the folder the person chose was not taken: `panel.<trouble>` says it. */
export type Trouble = "tooWide" | "missing" | "failed";

export interface WorkNow {
  /** The core has answered: before that nothing is known of any folder. */
  known: boolean;
  folder: WorkFolder | null;
  /** The folders conversations worked in before, newest first. */
  recent: readonly WorkFolder[];
  /** Whether this computer keeps her commands to the folder. */
  confined: boolean;
  /** Every program she runs now, in this conversation or another. */
  runs: readonly WorkRun[];
  /** What the next folder she is given lets her do: the last choice, or the folder's own. */
  access: WorkAccess;
  trouble: Trouble | null;
}

/** What her programs print and what became of files, as it comes (`log.ts`). */
export type WorkNews = WorkRunEvent | WorkFilesEvent;

type Core = Pick<BridgeClient, "call" | "onEvent">;

const troubleOf = (error: unknown): Trouble => {
  const code = error instanceof BridgeCallError ? error.code : undefined;
  if (code === "invalid_value") return "tooWide";
  return code === "not_found" ? "missing" : "failed";
};

export class Work {
  #core: Core | undefined;
  #now: WorkNow = {
    known: false,
    folder: null,
    recent: [],
    confined: false,
    runs: [],
    access: "edit",
    trouble: null,
  };
  #asked = 0;
  readonly #listeners = new Set<() => void>();
  readonly #hearers = new Set<(news: WorkNews) => void>();

  now(): WorkNow {
    return this.#now;
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Hear each piece of news of her programs and of the files she changes. */
  hear(hearer: (news: WorkNews) => void): () => void {
    this.#hearers.add(hearer);
    return () => this.#hearers.delete(hearer);
  }

  /** Follow the core until the answer is called. */
  follow(core: Core): () => void {
    this.#core = core;
    const off = core.onEvent((event) => {
      if (event.event === "work.changed") {
        this.#took(event.data.folder ?? null);
        void this.refresh();
      } else if (event.event === "work.run" || event.event === "work.files") {
        if (event.event === "work.run") this.#ran(event);
        for (const hearer of [...this.#hearers]) hearer(event);
      }
    });
    void this.refresh();
    return () => {
      off();
      this.#core = undefined;
    };
  }

  /** Ask the core again. A core without `work.*` leaves it unknown: there is nothing to show. */
  async refresh(): Promise<void> {
    const mine = ++this.#asked;
    const said = await this.#core?.call("work.get", { scope: SCOPE }).catch(() => undefined);
    if (!said || mine !== this.#asked) return;
    this.#set({
      known: true,
      recent: said.recent,
      confined: said.confined,
      runs: said.runs,
    });
    this.#took(said.folder ?? null);
  }

  /** What she may do in the folder, or in the next one she is given. */
  async allow(access: WorkAccess): Promise<void> {
    const { folder } = this.#now;
    this.#set({ access });
    if (folder && folder.access !== access) await this.give(folder.path, { access });
  }

  /** Give her the folder at `path`; whether she took it. The reason why not is `trouble`. */
  async give(
    path: string,
    { access = this.#now.access, keep }: { access?: WorkAccess; keep?: boolean } = {},
  ): Promise<boolean> {
    const core = this.#core;
    if (!core) return false;
    this.#set({ trouble: null });
    try {
      const asked = { path, access, scope: SCOPE, ...(keep === undefined ? {} : { keep }) };
      this.#took((await core.call("work.set", asked)).folder);
    } catch (error) {
      this.#set({ trouble: troubleOf(error), access: this.#now.folder?.access ?? access });
      return false;
    }
    void this.refresh();
    return true;
  }

  /** The person picks a folder in the system's own window; false when they closed it or it failed. */
  async choose(): Promise<boolean> {
    const picked = await this.#core
      ?.call("dialog.open", { kind: "folders" })
      .catch(() => this.#set({ trouble: "failed" }));
    const path = picked?.cancelled ? undefined : picked?.paths?.[0];
    return path !== undefined && this.give(path);
  }

  /** End the work in the folder; what she still runs there ends with it. */
  async end(): Promise<void> {
    await this.#core?.call("work.clear", { scope: SCOPE }).catch(() => undefined);
    await this.refresh();
  }

  /** Stop the program `runId` with everything it started. */
  async stop(runId: string): Promise<void> {
    await this.#core?.call("work.stop", { runId, scope: SCOPE }).catch(() => undefined);
    await this.refresh();
  }

  #ran({ data: { kind, run, runId } }: WorkRunEvent): void {
    if (kind === "output") return;
    const others = this.#now.runs.filter((one) => one.runId !== runId);
    this.#set({ runs: kind === "started" && run ? [...others, run] : others });
  }

  #took(folder: WorkFolder | null): void {
    this.#set({
      folder,
      ...(folder ? { access: folder.access, trouble: null } : {}),
    });
  }

  #set(patch: Partial<WorkNow>): void {
    this.#now = { ...this.#now, ...patch };
    for (const listener of [...this.#listeners]) listener();
  }
}

const works = new WeakMap<Store, Work>();

/** The desk's work in a folder, by its store. */
export function workFor(store: Store): Work {
  let work = works.get(store);
  if (!work) {
    work = new Work();
    works.set(store, work);
  }
  return work;
}
