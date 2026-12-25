/**
 * The check every page Eris makes runs first (#1937): a classic script at the top of the page's
 * head, so it hears what goes wrong in everything after it. It keeps uncaught errors, unhandled
 * rejections and what the app scheme's security policy refused, and once, `SETTLE_MS` after the
 * page loaded (time for module scripts and a first `desk.load` to draw), tells its parent whether
 * the page shows anything: `{ type: "desk:check", problems, blank }`. The parent is the desk, as
 * for the app SDK's `desk:ready` (the shell's shim makes it so for a surface), so the check needs
 * no permission. What goes wrong later is the app's own business, as with ADR 0061's start watch.
 * The trial of a page before it is installed (`trial.ts`) runs it later and marks its report as the
 * trial's. Pure.
 */

/** How long after `load` the page reports. */
export const SETTLE_MS = 1000;
/** The most problems one report holds. */
export const PROBLEMS_MOST = 10;
/** The longest a problem's words are. */
export const PROBLEM_LONGEST = 300;

/**
 * What counts as drawn: media, a form control, an element with a role or a custom element (the
 * kit's); a body with none of these and no text is blank.
 */
const DRAWN = "img,svg,canvas,video,audio,picture,input,button,select,textarea,iframe,[role]";

/** The script, reporting `settle` ms after the page loaded; `trial` marks the report the trial's. */
export function checkScript(settle = SETTLE_MS, trial = false): string {
  return `<script>
(() => {
  const problems = [];
  const cut = (text) => String(text).slice(0, ${PROBLEM_LONGEST});
  const add = (problem) => { if (problems.length < ${PROBLEMS_MOST}) problems.push(problem); };
  addEventListener("error", (event) => {
    const words = event.message || (event.error && event.error.message);
    if (!words) return;
    const file = String(event.filename || "").split(/[?#]/)[0].split("/").pop();
    add({ kind: "error", message: cut(words), ...(file ? { where: cut(file + ":" + event.lineno) } : {}) });
  });
  addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    add({ kind: "rejection", message: cut(reason && reason.message ? reason.message : reason) });
  });
  addEventListener("securitypolicyviolation", (event) => {
    const what = event.blockedURI || "inline code";
    add({ kind: "refused", message: cut(what + " (" + (event.effectiveDirective || event.violatedDirective) + ")") });
  });
  const blank = () => {
    const body = document.body;
    if (!body) return true;
    if (body.querySelector(${JSON.stringify(DRAWN)})) return false;
    if ([...body.querySelectorAll("*")].some((element) => element.localName.includes("-"))) return false;
    const words = body.cloneNode(true);
    for (const skipped of words.querySelectorAll("script,style,template,noscript")) skipped.remove();
    return !words.textContent.trim();
  };
  addEventListener("load", () => setTimeout(() => {
    parent.postMessage({ type: "desk:check", problems, blank: blank()${trial ? ", trial: true" : ""} }, "*");
  }, ${settle}));
})();
</script>`;
}

/** The script every page gets. */
export const CHECK_SCRIPT = checkScript();
