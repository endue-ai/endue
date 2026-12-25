/**
 * The kit's error panel, drawn (docs/design/errors.md, `errors.css`): what happened, why, what to do,
 * the button that does it, and behind Details the error's own text with a way to copy it. A page
 * says what happened; why and what to do come from the error's kind unless the page knows better.
 */
import { iconPicture } from "../icon-picture";
import type { IconName } from "../icons";
import { productText } from "../product-name";
import { failureCode, failureText, shareable } from "./kind";
import { ended, failureParts, failureWords, panelWords } from "./words";

type Say = string | Node | null | undefined;

/** What a panel says and does. */
export interface ErrorPanel {
  /** What happened, in the person's words: "The file was not saved". Without it, a general one. */
  title?: string | Node;
  /**
   * The whole failure in one text, for a page that has it so: what happened, then why or what to do.
   * The error's own words in it move to Details.
   */
  text?: string;
  /** The error itself: its kind says why and what to do, its own text goes behind Details. */
  error?: unknown;
  /** Why. With it, or with `fix`, nothing is added from the error's kind. */
  cause?: Say;
  /** What to do, starting with a verb. */
  fix?: Say;
  /** What else to say after that: how far the work went before it failed. */
  also?: Say;
  /** `warning`: it worked in part. `attention`: it goes on once the person acts. */
  tone?: "danger" | "warning" | "attention";
  icon?: IconName;
  /** The buttons that do it, the first one first. */
  actions?: ReadonlyArray<Node | null | undefined | false>;
  /** Adds "Try again", which runs this. */
  retry?: () => void;
  /** More of Details: what a report needs, by name. */
  facts?: ReadonlyArray<readonly [name: string, value: string]>;
  /** The log or the text behind Details, when it is not the error's own. */
  details?: string;
  /** Adds a close button, for a failure that has been read: it runs this. */
  dismiss?: () => void;
  /** One line for a row or a narrow place, or in place of a whole page. */
  look?: "panel" | "compact" | "page";
}

const LOOKS = {
  panel: "desk-error-panel",
  compact: "desk-error-panel is-compact",
  page: "desk-error-page",
} as const;

/** What each host shows, so that drawing the same failure again changes and announces nothing. */
const shown = new WeakMap<HTMLElement, string>();

/** A new panel that says `panel`. */
export function errorPanel(doc: Document, panel: ErrorPanel): HTMLElement {
  const host = doc.createElement("div");
  draw(host, panel);
  return host;
}

/**
 * Shows `panel` in `host`, an element the page has from the start, or hides it when there is none.
 * The same failure again leaves the panel as it is: open Details stay open, and a screen reader is
 * not told twice. Only its buttons are taken anew.
 */
export function showError(host: HTMLElement, panel: ErrorPanel | null | undefined): void {
  host.hidden = !panel;
  if (panel) draw(host, panel);
  else {
    shown.delete(host);
    host.replaceChildren();
  }
}

function draw(host: HTMLElement, panel: ErrorPanel): void {
  const doc = host.ownerDocument;
  const language = languageOf(host, doc);
  const words = panelWords(language);
  const kind = panel.error === undefined ? undefined : failureWords(panel.error, language);
  const raw = failureText(panel.error);
  const parts = panel.text === undefined ? undefined : failureParts(panel.text, raw);
  const look = panel.look ?? "panel";
  // A title over a panel is a line without a full stop; in one line it is the sentence itself.
  const line =
    typeof panel.title === "string" && look !== "compact"
      ? panel.title.trim().replace(/[.。]$/, "")
      : panel.title;
  const stop =
    look === "compact" && parts?.rest === "" ? /[.。]$/.exec(panel.text?.trim() ?? "") : null;
  const title = line ?? (parts && `${parts.title}${stop ?? ""}`) ?? words.failed;
  // A text that is the error's own is a sentence the page made: nothing is added to it.
  const worded = Boolean(parts?.rest) || panel.text?.trim() === raw.trim();
  const own = panel.cause !== undefined || panel.fix !== undefined || worded;
  // The rest of a text is what to do, or why when the page says what to do itself.
  const cause = own ? (panel.cause ?? (panel.fix ? parts?.rest : null)) : kind?.cause;
  const fix = own ? (panel.fix ?? parts?.rest) : kind?.fix;
  const tone = panel.tone ?? (own ? "danger" : (kind?.tone ?? "danger"));
  const icon = panel.icon ?? (own ? "alert" : (kind?.icon ?? "alert"));
  const log = shareable(panel.details ?? raw).trim();
  const code = failureCode(panel.error);
  const buttons = (panel.actions ?? []).filter((action): action is Node => Boolean(action));
  if (panel.retry) buttons.push(button(doc, words.retry, panel.retry));
  let close = panel.dismiss && look !== "page" ? closer(doc, words.dismiss, panel.dismiss) : null;
  if (close && buttons.length > 0 && look === "compact") {
    // In one line with them, so where there is no room they all go under the text together.
    buttons.push(close);
    close = null;
  }

  const same = JSON.stringify([
    language,
    look,
    tone,
    icon,
    ...[title, cause, fix, panel.also].map(textOf),
    code,
    log,
    panel.facts,
    buttons.length > 0,
    Boolean(panel.dismiss),
  ]);
  if (shown.get(host) === same) {
    // Not under the person's hands: the button they are on stays while its panel says the same.
    const row = host.querySelector(".desk-error-actions");
    if (row && !row.contains(doc.activeElement)) row.replaceChildren(...buttons);
    const last = host.querySelector(".desk-error-close");
    if (last && close && last !== doc.activeElement) last.replaceWith(close);
    return;
  }
  shown.set(host, same);

  for (const name of ["desk-error-panel", "desk-error-page", "is-compact"])
    host.classList.remove(name);
  host.classList.add(...LOOKS[look].split(" "));
  host.setAttribute("role", tone === "danger" ? "alert" : "status");
  if (tone === "danger") host.removeAttribute("data-tone");
  else host.setAttribute("data-tone", tone);

  const mark = iconPicture(icon, look === "compact" ? 16 : 20, doc);
  mark.setAttribute("class", "desk-error-icon");
  const actions = buttons.length > 0 ? doc.createElement("div") : null;
  if (actions) {
    actions.className = "desk-error-actions";
    actions.append(...buttons);
  }
  const said = [textOf(cause), panel.text ?? textOf(title)];
  const details = more(doc, words, { code, log, facts: panel.facts ?? [], said });
  const lines =
    look === "compact"
      ? [sentence(doc, title, [cause, fix, panel.also])]
      : [
          part(doc, look === "page" ? "h2" : "p", "desk-error-title", title),
          part(doc, "p", "desk-error-cause", cause),
          part(doc, "p", "desk-error-fix", fix),
          part(doc, "p", "desk-error-also", panel.also),
        ];
  const all = [mark, ...lines, actions, close, details];
  host.replaceChildren(...all.filter((node) => node !== null));
}

const textOf = (say: Say): string => (typeof say === "string" ? say : (say?.textContent ?? ""));

/** One line of the panel, or nothing when it has nothing to say. */
function part(doc: Document, tag: "h2" | "p", name: string, say: Say): HTMLElement | null {
  if (say === null || say === undefined || say === "") return null;
  const line = doc.createElement(tag);
  line.className = name;
  line.append(typeof say === "string" ? productText(say, doc) : say);
  return line;
}

/** The compact look's one text: what happened, then why and what to do as the sentences after it. */
function sentence(doc: Document, title: Say, rest: Say[]): HTMLElement | null {
  const after = rest.filter((say) => textOf(say) !== "");
  const said = part(doc, "p", "desk-error-title", title);
  if (!said || after.length === 0) return said;
  const text = said.textContent?.trimEnd() ?? "";
  said.append(ended(text).slice(text.length));
  const more = doc.createElement("span");
  more.className = "desk-error-cause";
  for (const say of after) {
    if (more.hasChildNodes()) more.append(" ");
    more.append(typeof say === "string" ? productText(say, doc) : (say as Node));
  }
  said.append(" ", more);
  return said;
}

/** Details: the code and the time, the facts a page adds, the error's own text, and Copy. */
function more(
  doc: Document,
  words: ReturnType<typeof panelWords>,
  it: { code: string; log: string; facts: NonNullable<ErrorPanel["facts"]>; said: string[] },
): HTMLElement | null {
  const log = it.said.includes(it.log) ? "" : it.log;
  if (log === "" && it.code === "" && it.facts.length === 0) return null;
  const time = new Date().toLocaleTimeString(doc.documentElement?.lang || undefined);
  const facts: ErrorPanel["facts"] = [
    ...(it.code === "" ? [] : [[words.code, it.code] as const]),
    [words.time, time],
    ...it.facts,
  ];
  const details = doc.createElement("details");
  details.className = "desk-error-details";
  const summary = doc.createElement("summary");
  summary.append(iconPicture("chevron-right", 12, doc), words.details);
  const list = doc.createElement("dl");
  list.className = "desk-facts";
  for (const [name, value] of facts) {
    const row = doc.createElement("div");
    row.className = "desk-fact";
    const term = doc.createElement("dt");
    term.textContent = name;
    const said = doc.createElement("dd");
    said.textContent = value;
    row.append(term, said);
    list.append(row);
  }
  const body = doc.createElement("div");
  body.className = "desk-error-details-body";
  body.append(list);
  if (log !== "") {
    const pre = doc.createElement("pre");
    pre.textContent = log;
    body.append(pre);
  }
  const foot = doc.createElement("div");
  foot.className = "desk-error-details-foot";
  const report = [...facts.map(([name, value]) => `${name}: ${value}`), log].join("\n").trim();
  const copy = button(doc, words.copy, () => {
    void doc.defaultView?.navigator.clipboard?.writeText(report).then(
      () => (copy.textContent = words.copied),
      () => doc.defaultView?.getSelection()?.selectAllChildren(body),
    );
  });
  copy.classList.add("desk-btn-quiet");
  foot.append(copy);
  body.append(foot);
  details.append(summary, body);
  return details;
}

function button(doc: Document, label: string, run: () => void): HTMLButtonElement {
  const made = doc.createElement("button");
  made.type = "button";
  made.className = "desk-btn";
  made.textContent = label;
  made.addEventListener("click", run);
  return made;
}

/** The button that puts a failure away once it is read. */
function closer(doc: Document, label: string, run: () => void): HTMLButtonElement {
  const made = button(doc, "", run);
  made.className = "desk-icon-btn desk-error-close";
  made.setAttribute("aria-label", label);
  made.append(iconPicture("close", 12, doc));
  return made;
}

/** The language around `host`, or the page's, English when neither says one. */
function languageOf(host: HTMLElement, doc: Document): string {
  // Some hosts (a page's own test DOM) lack closest or a root: English then.
  const near = typeof host.closest === "function" ? host.closest("[lang]") : null;
  return near?.getAttribute("lang") || doc.documentElement?.lang || "en";
}
