/**
 * What the person promised in a call, done while the call goes on (ADR 0951). Each promise begins
 * the moment it is heard: a quote opens as a sheet beside the call and fills in, a document in
 * Notes, a meeting as a new event with its invitation. Each is one of Eris's tasks, so her light
 * runs to its window and the window's edge glows while she writes in it. The rows under the
 * subtitles say how each goes. Nothing leaves this computer from here: `sending.ts` asks first.
 */
import type { BridgeClient, Language, MessageParams, PersonRef } from "@endue-ai/bridge";
import type { BrainStep } from "../bridge/types";
import type { IslandWork } from "../eris/island-work";
import { type TaskHandle, trackOn } from "../eris/tasks";
import type { Reads } from "../feed/reads";
import type { Answer, AskRequest } from "../propose/asker";
import type { ShellCtx } from "../shell/context";
import type { CallPromise, PromiseContext } from "../subtitles/promises";
import type { SessionPromises } from "../subtitles/session";
import { NAMES } from "../subtitles/translate";
import type { Rect } from "../wm/types";
import { type PromisedCopy, promisedText } from "./copy";
import { DRAFT_TOOL, type Draft, draftOf, draftPrompt } from "./draft";
import { type DraftFiles, draftFiles } from "./files";
import { type Invite, icsOf, USUAL_MINUTES, whenText } from "./invite";
import { goesTo, type Meeting, meetingNow, nameOf, onlyOther } from "./people";
import { type Beside, besideCall, type Size } from "./place";
import { relatedTo, wordsFor } from "./related";
import { blankSheet, fillSheet, SHEETS } from "./sheet";

const NOTES = "endue.notes";
const CALENDAR = "endue.calendar";
const SHEET_SIZE: Size = { w: 560, h: 300 };
const NOTE_SIZE: Size = { w: 480, h: 420 };
const EVENT_SIZE: Size = { w: 460, h: 460 };
/** Rows under the subtitles, the newest promises. */
const ROWS = 4;

/** One promise and what was made of it. */
export interface Prepared {
  n: number;
  promise: CallPromise;
  /** `todo`: nothing to make, so it is asked about with the call's to-dos. */
  state: "working" | "ready" | "failed" | "todo";
  to: readonly PersonRef[];
  draft?: Draft;
  invite?: Invite;
  /** The file that goes with the mail. */
  path?: string;
  /** Where it shows, and whether the desk opened that window for it. */
  shown?: Beside;
}

type Ctx = Pick<ShellCtx, "store" | "runtime" | "ticker" | "wall" | "reduced">;

export interface PreparingDeps {
  ctx: Ctx;
  core: Pick<BridgeClient, "call">;
  reads: Pick<Reads, "allowed" | "query">;
  ask(request: AskRequest): Promise<Answer>;
  /** The language the others speak. */
  theirs(): Language;
  /** The person's own name. */
  from?: string;
  /** The call's lines so far, the person's own marked. */
  lines(): readonly string[];
  /** Where the call's window lies over the desk, if it does. */
  call(): Rect | undefined;
}

/** The person's clock as a promise's time is written: "2026-12-29T10:00". */
export function clockText(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

export class Preparing implements SessionPromises {
  readonly items: Prepared[] = [];
  readonly files: DraftFiles;
  readonly #deps: PreparingDeps;
  readonly #meeting: Promise<Meeting | undefined>;
  readonly #open: ReturnType<typeof besideCall>;
  readonly #listeners = new Set<() => void>();
  readonly #jobs = new Set<Promise<void>>();
  /** Sheets shows one file at a time: a second sheet opens once the first is full. */
  #sheets: Promise<void> = Promise.resolve();
  #other: string | undefined;

  constructor(deps: PreparingDeps) {
    this.#deps = deps;
    const now = deps.ctx.wall();
    this.files = draftFiles(deps.core, new Date(now));
    this.#meeting = meetingNow(deps.reads, now).catch(() => undefined);
    this.#open = besideCall(deps.ctx, () => deps.call());
    void this.#meeting.then((meeting) => {
      this.#other = onlyOther(meeting);
      if (this.#other) this.#told();
    });
  }

  /** The one other person of the call, once the calendar said who it is. */
  other(): string | undefined {
    return this.#other;
  }

  meeting(): Promise<Meeting | undefined> {
    return this.#meeting;
  }

  context(): PromiseContext {
    const now = this.#deps.ctx.wall();
    const day = new Intl.DateTimeFormat("en", { weekday: "long" }).format(now);
    return {
      now: `${clockText(now)} (${day})`,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      noted: this.items.map((item) => item.promise),
    };
  }

  heard(promise: CallPromise): void {
    const kind = promise.kind;
    const item: Prepared = {
      n: this.items.length + 1,
      promise,
      state: kind === "task" ? "todo" : "working",
      to: [],
    };
    this.items.push(item);
    this.#told();
    if (item.state === "todo") return;
    const job = this.#prepare(item).then(
      () => this.#turn(item, "ready"),
      () => this.#turn(item, "failed"),
    );
    this.#jobs.add(job);
    void job.finally(() => this.#jobs.delete(job));
  }

  rows(): IslandWork[] {
    return this.items.slice(-ROWS).map((item) => ({
      who: this.#t("row", { n: item.n }),
      what: this.what(item),
      now: this.#now(item),
    }));
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Resolves once nothing is being prepared. */
  async settled(): Promise<void> {
    while (this.#jobs.size > 0) await Promise.all(this.#jobs);
  }

  /** A promise in a few words: "40석 견적서 · 오늘까지", "12월 29일 (화) 오전 10시 회의". */
  what({ promise }: Prepared): string {
    const { what, by, start } = promise;
    if (start) return this.#t("meeting", { when: whenText(this.#lang(), Date.parse(start)) });
    return by ? this.#t("due", { what, by }) : what;
  }

  #now(item: Prepared): string {
    const meeting = item.promise.kind === "meeting";
    if (item.state === "todo") return this.#t("todo");
    if (item.state === "failed") return this.#t("failed");
    if (item.state === "working") return this.#t(meeting ? "inviting" : "drafting");
    if (item.to.length === 0) return this.#t("noAddress");
    const missing = item.draft?.missing ?? [];
    if (missing.length) return this.#t("blanks", { things: missing.join(", ") });
    return this.#t(meeting ? "invited" : "drafted");
  }

  async #prepare(item: Prepared): Promise<void> {
    const { ctx } = this.#deps;
    const task = trackOn(ctx, this.what(item), true);
    try {
      const { kind } = item.promise;
      if (kind === "sheet") await this.#sheet(item, task);
      else if (kind === "document") await this.#document(item, task);
      else if (kind === "meeting") await this.#event(item, task);
      else item.draft = await this.#draft(item, []);
      task.end({ text: this.#t(kind === "meeting" ? "invited" : "drafted") });
    } catch (e) {
      task.end({ text: this.#t("failed"), reason: "failed" });
      throw e;
    }
  }

  /** The brain's draft; a file goes on being shown meanwhile. */
  async #draft(item: Prepared, columns: readonly string[]): Promise<Draft> {
    const { ctx, core, ask, lines, theirs, from } = this.#deps;
    const { promise } = item;
    const { commands } = ctx.runtime;
    const meeting = await this.#meeting;
    item.to = await goesTo(commands, meeting, promise.to);
    const queries = wordsFor(promise, item.to, meeting?.title);
    const related = await relatedTo({ core, commands }, queries);
    const context = {
      ...(from ? { from } : {}),
      to: item.to.map(nameOf),
      ...(meeting ? { meeting: meeting.title } : {}),
      lines: lines(),
      related,
      lang: NAMES[this.#lang()],
      theirs: NAMES[theirs()],
      columns,
      today: this.context().now,
    };
    const { value } = await ask({
      prompt: (budget) => draftPrompt(promise, context, budget),
      tool: DRAFT_TOOL,
    });
    const draft = draftOf(value, promise.kind);
    if (!draft) throw new Error("no draft");
    return draft;
  }

  async #sheet(item: Prepared, task: TaskHandle): Promise<void> {
    const { ctx } = this.#deps;
    const { commands } = ctx.runtime;
    const columns = this.#t("columns").split("|");
    const path = this.files.pathOf(item.promise.what, "csv");
    const drafting = this.#draft(item, columns);
    drafting.catch(() => {});
    const before = this.#sheets;
    let full: () => void = () => {};
    this.#sheets = new Promise((resolve) => {
      full = resolve;
    });
    try {
      await before;
      await this.files.write(path, blankSheet(columns));
      item.shown = await this.#show(task, item.n, SHEETS, SHEET_SIZE, () =>
        commands.run("desk.files.open", { path, app: SHEETS }),
      );
      await this.#at(task, item.n, "endue.sheets.edit", SHEETS, async () => {
        const draft = await drafting;
        const wait = (ms: number) =>
          new Promise<void>((resolve) => void ctx.ticker.after(ms, resolve));
        const still = () => ctx.reduced();
        await fillSheet({ commands, files: this.files, wait, still }, path, columns, draft);
        item.draft = draft;
        item.path = path;
      });
    } finally {
      full();
    }
  }

  async #document(item: Prepared, task: TaskHandle): Promise<void> {
    const { commands } = this.#deps.ctx.runtime;
    const path = this.files.pathOf(item.promise.what, "md");
    const drafting = this.#draft(item, []);
    drafting.catch(() => {});
    await this.files.write(path, `# ${item.promise.what}\n`);
    item.shown = await this.#show(task, item.n, NOTES, NOTE_SIZE, () =>
      commands.run("desk.files.open", { path, app: NOTES }),
    );
    await this.#at(task, item.n, "endue.notes.edit", NOTES, async () => {
      const draft = await drafting;
      const text = /^#\s/u.test(draft.text) ? draft.text : `# ${draft.title}\n\n${draft.text}`;
      await this.files.write(path, `${text}\n`);
      await Promise.resolve(commands.run("desk.files.revert", { buffer: `file:${path}` })).catch(
        () => {},
      );
      item.draft = draft;
      item.path = path;
    });
  }

  async #event(item: Prepared, task: TaskHandle): Promise<void> {
    const { ctx } = this.#deps;
    const { commands } = ctx.runtime;
    const { what, start = "", minutes, place, to } = item.promise;
    const at = Date.parse(start);
    const invite: Omit<Invite, "to"> = {
      uid: `${crypto.randomUUID()}@endue`,
      title: what,
      start: at,
      end: at + (minutes ?? USUAL_MINUTES) * 60_000,
      ...(place ? { place } : {}),
    };
    const addressed = this.#meeting.then((meeting) => goesTo(commands, meeting, to));
    item.shown = await this.#show(task, item.n, CALENDAR, EVENT_SIZE, () =>
      commands.run("desk.apps.open", { app: CALENDAR }),
    );
    await this.#at(task, item.n, "endue.calendar.new", CALENDAR, async () => {
      item.to = await addressed;
      const names = item.to.map(nameOf).join(", ");
      // In a window the person had open their own calendar stays; only its day comes into view.
      const run = item.shown?.fresh
        ? commands.run("endue.calendar.new", {
            fields: {
              title: what,
              start,
              end: clockText(invite.end),
              ...(place ? { location: place } : {}),
              ...(names ? { description: this.#t("with", { names }) } : {}),
            },
          })
        : commands.run("endue.calendar.show", { date: start.slice(0, 10), view: "day" });
      // The invitation is a file of its own: a calendar that did not open costs only the look.
      await Promise.resolve(run).catch(() => {});
      const path = this.files.pathOf(what, "ics");
      item.invite = { ...invite, to: item.to };
      await this.files.write(path, icsOf(item.invite, ctx.wall()));
      item.path = path;
    });
  }

  /** Open `app`'s window for `task`, beside the call; her thread grows to it as it opens. */
  #show(task: TaskHandle, n: number, app: string, size: Size, open: () => Promise<unknown>) {
    const shown = () => this.#open(app, size, open).catch((): Beside => ({ fresh: false }));
    return this.#at(task, n, `${app}.open`, app, shown);
  }

  /** `run` as one of `task`'s calls in `app`: the window glows until it ended. */
  async #at<T>(
    task: TaskHandle,
    n: number,
    command: string,
    app: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const call = { callId: `promised-${n}-${command}`, command, provider: app };
    const step = (more: Pick<BrainStep, "kind"> & Partial<BrainStep>) =>
      task.step({ ...call, title: this.#t("drafting"), ...more });
    step({ kind: "tool" });
    try {
      const answer = await run();
      step({ kind: "tool-result", ok: true });
      return answer;
    } catch (e) {
      step({ kind: "tool-result", ok: false });
      throw e;
    }
  }

  #turn(item: Prepared, state: Prepared["state"]): void {
    item.state = state;
    this.#told();
  }

  #told(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  #lang(): Language {
    return this.#deps.ctx.store.get().lang;
  }

  #t(key: PromisedCopy, params?: MessageParams): string {
    return promisedText(this.#lang(), key, params);
  }
}
