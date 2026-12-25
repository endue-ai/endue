/**
 * Whether a page Eris made works (#1937). Her tools listen for the report of the app they saved
 * (`check-page.ts` sends it, the app host hands it on) and, once its window opened, wait at most
 * `CHECK_MS` for it. A report with problems comes with the tries she has left to fix them: `FIXES`
 * of them, after which she is told to stop and tell the person plainly. A clean report, or
 * `FIX_WINDOW_MS` with no report of problems, starts the count again. Nothing is refused: the
 * person may ask for another change. Only her `local.` apps are checked.
 */
import type { PageCheck, PageProblem } from "../apps-checks";
import type { RuntimeApps } from "../runtime-api";
import { EDIT, READ } from "./specs";

/** How long her tools wait for a page's report once its window opened. */
export const CHECK_MS = 5000;
/** How many times she fixes what a page reported before she tells the person. */
export const FIXES = 2;
/** After this long with no report of problems, the count starts again. */
export const FIX_WINDOW_MS = 10 * 60_000;

/** What her tool's result says of the page. */
export type Check =
  | { checked: true; ok: true }
  | {
      checked: true;
      ok: false;
      problems: PageProblem[];
      blank: boolean;
      triesLeft: number;
      next: string;
    }
  | { checked: false; why: string };

/** What she does next about a page with problems. */
function nextStep(id: string, check: PageCheck, triesLeft: number): string {
  const blank = check.blank ? "The page shows nothing. " : "";
  if (triesLeft === 0)
    return `${blank}Stop changing ${id}: tell the person plainly, in their language, what does not work yet and that you could not fix it.`;
  const tries = `${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left`;
  return `${blank}Fix what the page reported with ${EDIT}: read it with ${READ} first, then change the version you read. ${tries}.`;
}

/** Waiting for the pages of her apps, and the fixes each has had. */
export function pageChecks(
  apps: Pick<RuntimeApps, "onCheck"> | undefined,
  now: () => number,
  ms = CHECK_MS,
) {
  const fixes = new Map<string, { count: number; at: number }>();

  const verdict = (id: string, check: PageCheck): Check => {
    if (check.problems.length === 0 && !check.blank) {
      fixes.delete(id);
      return { checked: true, ok: true };
    }
    const at = now();
    const last = fixes.get(id);
    const count = last && at - last.at <= FIX_WINDOW_MS ? last.count + 1 : 1;
    fixes.set(id, { count, at });
    const triesLeft = Math.max(0, FIXES + 1 - count);
    const { problems, blank } = check;
    return {
      checked: true,
      ok: false,
      problems,
      blank,
      triesLeft,
      next: nextStep(id, check, triesLeft),
    };
  };

  /**
   * Listen for the next report of `id`'s page, from now: call it once its new files are saved,
   * before its window opens. Give the answer whether the window opened; it says what the page
   * reported, or why it was not checked.
   */
  const expect = (id: string): ((opened: boolean) => Promise<Check>) => {
    const listen = apps?.onCheck;
    if (!id.startsWith("local.") || !listen) {
      const why = "this desk does not check pages here";
      return () => Promise.resolve({ checked: false, why });
    }
    let heard: PageCheck | undefined;
    let arrived: ((check: PageCheck) => void) | undefined;
    const stop = listen((app, check) => {
      if (app !== id) return;
      heard = check;
      arrived?.(check);
    });
    return async (opened) => {
      if (!opened) {
        stop();
        return { checked: false, why: "its window did not open, so its page was not checked" };
      }
      const check =
        heard ??
        (await new Promise<PageCheck | undefined>((resolve) => {
          const timer = setTimeout(() => resolve(undefined), ms);
          arrived = (check) => {
            clearTimeout(timer);
            resolve(check);
          };
        }));
      stop();
      if (!check) {
        const why =
          "the page did not report in time (one made before pages were checked does not), so it was not checked";
        return { checked: false, why };
      }
      return verdict(id, check);
    };
  };

  return { expect };
}
