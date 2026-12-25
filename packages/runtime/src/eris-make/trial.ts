/**
 * The trial of an app's page before it is installed (ADR 0958). The desk opens the page through
 * app.trial where the person never sees it and where it reaches nothing (the shell's own off-screen
 * browser, under the app frames' CSP, with no bridge). A small script at the top of the page plays
 * the desk (`trialScript`): it answers the SDK's start with the app's id, the person's language and
 * theme, keeps an empty store in memory, refuses every permission, as a person may, and refuses
 * every other call. The page's check (`check-page.ts`) reports `TRIAL_SETTLE_MS` after load, time
 * for a page that adds its handlers once its storage is read; the script then reads the commands
 * the page answers (`desk.on`, `page.ts`) and logs the report on one console line for the shell.
 * The trial refuses a page that shows nothing at all, one with an error or rejection that went
 * uncaught or something its security policy refused, one that did not load or report in time, and
 * one that does not answer a command its manifest declares by then. The picture is the page at
 * the size the app declares, in the person's theme, and it is what the Install notice shows. Export
 * and submit run the same trial (`tryPage`). A quality check, not a safety boundary: the page
 * writes its own report, and what keeps the person safe is that it reaches nothing.
 */
import type { AppManifest, AppSaveFile, AppTrialResult, BridgeClient } from "@endue-ai/bridge";
import { type PageCheck, type PageProblem, pageCheckOf } from "../apps-checks";
import type { ThemeState } from "../theme";
import { CHECK_SCRIPT, checkScript } from "./check-page";

/** How long after `load` the trial's check reports. */
export const TRIAL_SETTLE_MS = 2500;
/** What the report line starts with, as the shell reads it (`page_trial.rs`). */
export const REPORT_MARK = "desk.trial ";
/** The longest the shell waits, as the agent hears it. */
const WAIT_SECONDS = 10;
const MANAGE = { permission: "app:manage" } as const;
/** The spec's least and greatest page size. */
const WIDTH = { least: 160, most: 2000 };
const HEIGHT = { least: 120, most: 2000 };
/** A page's size when its manifest declares none. */
const USUAL = { width: 480, height: 560 };

/** The theme as an app frame gets it (`desk:theme`). */
export type FrameTheme = Pick<
  ThemeState,
  "scheme" | "contrast" | "reducedMotion" | "variables" | "fonts"
>;

/** Whom the trial page plays the desk for: the app, the person's language and their theme. */
export interface TrialSetup {
  app: string;
  language: string;
  theme?: FrameTheme;
}

/** The parts of the theme state a frame gets. */
export function frameTheme(state: ThemeState | undefined): FrameTheme | undefined {
  if (!state) return undefined;
  const { scheme, contrast, reducedMotion, variables, fonts } = state;
  return { scheme, contrast, reducedMotion, variables, fonts };
}

/** `value` as JSON inside a script: no `</script>` ends it early. */
const inScript = (value: unknown) => JSON.stringify(value ?? null).replaceAll("<", "\\u003c");

/** The script that plays the desk for the page, before any of the page's own. */
export function trialScript(setup: TrialSetup): string {
  return `<script>
(() => {
  const log = console.log.bind(console);
  const app = ${inScript(setup.app)};
  const language = ${inScript(setup.language)};
  const theme = ${inScript(setup.theme)};
  const asks = new Set(["desk:hello", "desk:calls", "desk:check"]);
  const store = new Map();
  const post = (message) => postMessage(message, "*");
  const answer = (call) => {
    const params = (call && call.params) || {};
    if (call.method === "store.get") return { ok: true, result: { value: store.get(String(params.key)) } };
    if (call.method === "store.set") {
      store.set(String(params.key), params.value);
      return { ok: true, result: {} };
    }
    if (call.method === "perm.request") return { ok: true, result: { granted: false } };
    return { ok: false, error: { code: "permission_denied", message: "The desk refused " + String(call.method) + " while it tried the page." } };
  };
  let reported = false;
  addEventListener("message", (event) => {
    const data = event.data;
    if (event.source !== window || !data || !asks.has(data.type)) return;
    if (data.type === "desk:hello") {
      post({ type: "desk:init", appId: app, state: null, language });
      post({ type: "desk:language", language });
      if (theme) post({ type: "desk:theme", theme });
    } else if (data.type === "desk:calls") {
      const calls = Array.isArray(data.calls) ? data.calls : [];
      post({ type: "desk:results", results: calls.map((call) => ({ id: call.id, response: { id: call.id, ...answer(call) } })) });
    } else if (data.trial === true && !reported) {
      reported = true;
      const desk = window.desk;
      const answers = desk && typeof desk.answers === "function" ? desk.answers() : null;
      log(${inScript(REPORT_MARK)} + JSON.stringify({ problems: data.problems, blank: data.blank, answers }));
    }
  });
})();
</script>`;
}

/**
 * The page as the trial opens it: the desk's own check out (it would report too soon), and at the
 * top of its head the charset, the script that plays the desk and the trial's check.
 */
export function trialPage(html: string, setup: TrialSetup): string {
  const lines = `<meta charset="utf-8" />\n${trialScript(setup)}\n${checkScript(TRIAL_SETTLE_MS, true)}\n`;
  const page = html.split(CHECK_SCRIPT).join("");
  const head = /<head\b[^>]*>/i.exec(page);
  if (head) {
    const at = head.index + head[0].length;
    return `${page.slice(0, at)}\n${lines}${page.slice(at)}`;
  }
  const open = /<html\b[^>]*>/i.exec(page);
  if (open) {
    const at = open.index + open[0].length;
    return `${page.slice(0, at)}\n<head>\n${lines}</head>${page.slice(at)}`;
  }
  return `${lines}${page}`;
}

/** How a trial went. */
export interface Tried {
  /** The page was opened: false where the desk cannot open one (the web desk), `why` says. */
  opened: boolean;
  /** Nothing to refuse it for. */
  ok: boolean;
  /** Why it is refused, for the agent that wrote it: the last says how the trial opens pages. */
  reasons: string[];
  why?: string;
  /** What its page reported, and the commands it answered (null: a page without `desk.on`). */
  check?: PageCheck;
  answers?: string[] | null;
  /** The page's first screen as a `data:` URL, its size, and where the desk keeps it. */
  picture?: { src: string; width: number; height: number; path?: string };
}

/** How the trial opens pages, the last reason of a refused one. */
export const TRIAL_NOTE = `The desk opens the page before the person installs it: with an empty store, every permission refused as a person may refuse it, and no network. A page must handle a refusal on purpose (say on the page what the person can do), not by swallowing every error.`;

const BLANK =
  "The page showed nothing when the desk opened it: no text, no control and nothing drawn.";

/** A problem the page reported, as one sentence for the agent. */
export function problemWords(problem: PageProblem): string {
  const where = problem.where ? ` (${problem.where})` : "";
  if (problem.kind === "rejection")
    return `A promise was rejected and nothing handled it: ${problem.message}${where}.`;
  if (problem.kind === "refused")
    return `The page's security policy refused ${problem.message}${where}: an app page loads only its own files and the desk's.`;
  return `An error was not caught: ${problem.message}${where}.`;
}

/** The commands `manifest` declares, by their full ids. */
export function declaredCommands(manifest: AppManifest): string[] {
  return (manifest.contributes?.commands ?? []).map((command) => String(command.id));
}

/** Why the trial refuses the page `result` describes, empty when nothing; and what it read. */
export function verdictOf(
  result: AppTrialResult,
  declared: readonly string[],
): { reasons: string[]; check?: PageCheck; answers?: string[] | null } {
  const report = result.report;
  if (!report) {
    const why = result.unloaded
      ? `The page did not load: ${result.unloaded}.`
      : `The page did not finish loading and report within ${WAIT_SECONDS} seconds.`;
    return { reasons: [why] };
  }
  const check = pageCheckOf({ ...report, type: "desk:check" });
  if (!check) return { reasons: ["The page's report could not be read."] };
  const reasons = [...(check.blank ? [BLANK] : []), ...check.problems.map(problemWords)];
  const given = report.answers;
  const answers = Array.isArray(given)
    ? given.filter((id): id is string => typeof id === "string")
    : null;
  if (answers) {
    for (const id of declared.filter((id) => !answers.includes(id)))
      reasons.push(
        `The app declares the command ${id}, but its page did not answer it with desk.on by the end of the trial.`,
      );
  }
  return { reasons, check, answers };
}

const within = (value: number | undefined, fallback: number, range: typeof WIDTH) =>
  Math.min(range.most, Math.max(range.least, Math.round(value ?? fallback)));

/** The page's size the manifest declares: its main surface's window. */
function sizeOf(manifest: AppManifest): { width: number; height: number } {
  const surfaces = manifest.surfaces ?? [];
  const main = surfaces.find((s) => s.id === "main") ?? surfaces[0];
  const size = main?.window?.size;
  return {
    width: within(size?.width, USUAL.width, WIDTH),
    height: within(size?.height, USUAL.height, HEIGHT),
  };
}

/**
 * Try the page of the app `saved` describes: open it as the trial does and say whether it passes,
 * with its picture. Where the desk cannot open a page, or opening it failed, it is not refused:
 * `opened` is false and `why` says so. `digest`: app.source's, when `saved` is a saved app's files,
 * so that the core keeps this trial as theirs for app.export (ADR 0961).
 */
export async function tryPage(
  core: Pick<BridgeClient, "call">,
  saved: { manifest: AppManifest; files: AppSaveFile[]; digest?: string },
  setup: Omit<TrialSetup, "app">,
): Promise<Tried> {
  const { manifest } = saved;
  const entry = manifest.entry ?? "index.html";
  const app = String(manifest.id);
  const files = saved.files.map((file) =>
    file.path === entry ? { ...file, text: trialPage(file.text, { ...setup, app }) } : file,
  );
  let result: AppTrialResult;
  try {
    result = await core.call("app.trial", {
      app,
      files,
      entry,
      ...sizeOf(manifest),
      ...(saved.digest ? { source: saved.digest } : {}),
      scope: MANAGE,
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    const message = error instanceof Error ? error.message : String(error);
    const why =
      code === "unsupported"
        ? "this desk cannot open a page where the person does not see it, so it was checked by its files alone"
        : `its page could not be opened (${message}), so it was checked by its files alone`;
    return { opened: false, ok: true, reasons: [], why };
  }
  const verdict = verdictOf(result, declaredCommands(manifest));
  const ok = verdict.reasons.length === 0;
  return {
    opened: true,
    ok,
    reasons: ok ? [] : [...verdict.reasons, TRIAL_NOTE],
    ...(verdict.check ? { check: verdict.check } : {}),
    ...(verdict.answers !== undefined ? { answers: verdict.answers } : {}),
    ...(result.image
      ? {
          picture: {
            src: `data:image/png;base64,${result.image}`,
            width: result.width,
            height: result.height,
            ...(result.picture ? { path: result.picture } : {}),
          },
        }
      : {}),
  };
}
