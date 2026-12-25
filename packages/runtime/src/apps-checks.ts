/**
 * What a page reports about itself after it loaded (#1937): the check every page Eris makes runs
 * first (`eris-make/check-page.ts`) posts `{ type: "desk:check", problems, blank }` to the desk, as
 * the app SDK posts `desk:ready`. The app host takes it from a frame it holds, under the frame's
 * app, and hands it to every listener (Eris's app tools). The report is the page's own words, so
 * only its known shape is kept, capped as the page caps it.
 */

/** One thing that went wrong in a page. */
export interface PageProblem {
  /** An uncaught error, an unhandled rejection, or what the security policy refused. */
  kind: "error" | "rejection" | "refused";
  message: string;
  /** The file and line, when the page knew them. */
  where?: string;
}

/** A page's report: what went wrong, and whether it shows nothing. */
export interface PageCheck {
  problems: PageProblem[];
  blank: boolean;
}

export type CheckListener = (app: string, check: PageCheck) => void;

const KINDS = new Set(["error", "rejection", "refused"]);
const MOST = 10;
const LONGEST = 300;

function problemOf(value: unknown): PageProblem | undefined {
  const { kind, message, where } = (value ?? {}) as Record<string, unknown>;
  if (typeof kind !== "string" || !KINDS.has(kind)) return undefined;
  if (typeof message !== "string" || !message) return undefined;
  const problem: PageProblem = {
    kind: kind as PageProblem["kind"],
    message: message.slice(0, LONGEST),
  };
  if (typeof where === "string" && where) problem.where = where.slice(0, LONGEST);
  return problem;
}

/** `message` as a page's report, or undefined when it is not one. */
export function pageCheckOf(message: unknown): PageCheck | undefined {
  const { type, problems, blank } = (message ?? {}) as Record<string, unknown>;
  if (type !== "desk:check" || !Array.isArray(problems) || typeof blank !== "boolean")
    return undefined;
  const kept = problems.flatMap((value) => problemOf(value) ?? []).slice(0, MOST);
  return { problems: kept, blank };
}

/** The listeners to pages' reports. */
export class PageChecks {
  readonly #listeners = new Set<CheckListener>();

  /** Hear every report; returns a function that stops. */
  listen(listener: CheckListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** True when `message`, from a page of `app`, was a report, which every listener heard. */
  message(app: string, message: unknown): boolean {
    if ((message as { type?: unknown } | null)?.type !== "desk:check") return false;
    const check = pageCheckOf(message);
    if (check) for (const listener of [...this.#listeners]) listener(app, check);
    return true;
  }
}
