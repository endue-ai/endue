// What Eris's island says at rest (`hud.js`): in the strip, what goes on now in a few words; come
// down, a row for each thing that goes on, who does it and what they do now, with how many more
// there are; and whether Listening hears (the runtime's `ear-state.ts`): off, on and hearing, or on
// with no microphone open, which is said as what it is, since she then hears nothing.

/**
 * @typedef {{ who?: string, what: string, now?: string }} Work
 * @typedef {"off" | "hearing" | "deaf"} Ear
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ ring: string, line: string, rest?: boolean, work?: Work[], more?: number, ear?: string }} Rest
 */

const EARS = ["off", "hearing", "deaf"];

/** @param {unknown} value */
const text = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * What goes on now in a few words, for the strip at rest: a question that waits before any work,
 * then what the newest work is at, and whose it is; nothing while she rests.
 * @param {Rest} view
 * @returns {string}
 */
export function nowLine(view) {
  if (view.rest !== true || view.ring === "rest") return "";
  const lead = view.ring === "asking" ? undefined : view.work?.[0];
  if (!lead) return text(view.line);
  return [text(lead.who), text(lead.now) || text(lead.what)].filter(Boolean).join(" · ");
}

/**
 * The rows of what goes on, in `list`, and how many more there are: at rest, and under a call's
 * subtitles what she prepares of the person's promises (ADR 0951).
 * @param {Document} doc
 * @param {HTMLElement} list
 * @param {Rest} view
 * @param {Say} t
 */
export function drawWork(doc, list, view, t) {
  const part = (/** @type {string} */ name, /** @type {string} */ words) => {
    const span = doc.createElement("span");
    span.className = name;
    span.textContent = words;
    return span;
  };
  const rows = Array.isArray(view.work) ? view.work : [];
  const items = rows.map((row) => {
    const item = doc.createElement("li");
    const who = text(row.who);
    const now = text(row.now);
    if (who) item.append(part("who", who));
    item.append(part("what", text(row.what)));
    if (now) item.append(part("now", now));
    return item;
  });
  const more = Number(view.more);
  if (items.length > 0 && Number.isInteger(more) && more > 0) {
    const item = doc.createElement("li");
    item.className = "more";
    item.textContent = t("hud.more", { count: more });
    items.push(item);
  }
  list.replaceChildren(...items);
  list.hidden = items.length === 0;
  list.setAttribute("aria-label", t("hud.work"));
}

/**
 * Whether her turn stays down whatever it says: while Listening is on, hearing or not, so that the
 * island does not go up into the strip and back while the person speaks and she thinks (ADR 0918).
 * At rest it folds into the strip, Listening on or off, where the small microphone says that she
 * listens (ADR 0968).
 * @param {{ ear?: string, rest?: boolean }} view
 */
export function listensDown(view) {
  return view.rest !== true && (view.ear === "hearing" || view.ear === "deaf");
}

/**
 * Whether Listening hears: a small microphone in the strip while it is on, the sentence for it and
 * the button that turns it on or off under the pointer.
 * @param {{ mark: HTMLElement, line: HTMLElement, button: HTMLElement }} parts
 * @param {Rest} view
 * @param {boolean} down
 * @param {Say} t
 */
export function drawEar({ mark, line, button }, view, down, t) {
  const ear = EARS.includes(view.ear ?? "") ? /** @type {Ear} */ (view.ear) : undefined;
  const says = ear ? t(`hud.ear.${ear}`) : "";
  for (const el of [mark, line, button]) {
    if (ear) el.dataset.ear = ear;
    else delete el.dataset.ear;
  }
  // A question of its own kind and the subtitles leave the sentence out: only the small mark says
  // that she hears (ADR 0951).
  const own = down && Boolean(view.state || view.subtitles);
  mark.hidden = (down && !own) || !ear || ear === "off";
  mark.setAttribute("aria-label", says);
  line.textContent = says;
  line.hidden = !ear || own;
  button.hidden = !ear;
  const press = t(ear === "off" ? "hud.listen.on" : "hud.listen.off");
  button.setAttribute("aria-label", press);
  button.setAttribute("aria-pressed", String(ear !== undefined && ear !== "off"));
  button.title = press;
}
