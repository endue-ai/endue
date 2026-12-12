// Scene 6's search under the source cards: beside the usual sources the person looks for files and
// folders on this computer (the OS index, `search.system`, as the palette does) and connects the ones
// Eris should see. A connected one joins the rail as a chip and is kept with the first run's state;
// a second press takes it back. Nothing is read from it here: the connectors are not built yet.
import { icon } from "./icons.js";
import { t } from "./words.js";

const $ = (id) => document.getElementById(id);
/** @param {string} tag @param {string} className @param {string} [text] */
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** At most this many results show; the OS index wants two characters before it answers. */
const SHOWN = 5;
const MIN_QUERY = 2;
const WAIT_MS = 250;
const SCOPE = { permission: "search:system" };

/** The words of a hit, and whether it is a folder. */
const folderish = (hit) => hit.kind === "file" && !/\.[A-Za-z0-9]{1,6}$/.test(hit.title);

/** A file or folder in the rail: its icon, the live dot, and its name. */
export function connectFile(d, file, at) {
  const chip = element("div", "chip");
  chip.dataset.file = file.id;
  const face = element("i", "chip-face");
  face.append(icon(file.folder ? "folder" : "file", 16));
  chip.append(face, element("span", "chip-name", file.title));
  $("frame").querySelector(".toolbar")?.append(chip);
  d.move(
    chip,
    [
      { opacity: 0, transform: "scale(0.6)", filter: "blur(4px)" },
      { opacity: 1, transform: "none", filter: "blur(0px)" },
    ],
    at,
    420,
  );
}

/** One result: a toggle named by the file, its place under it, Connect or Connected. */
function row(d, hit, changed) {
  const file = { id: hit.id, title: hit.title, detail: hit.detail ?? "", folder: folderish(hit) };
  const on = () => d.state.files.some((f) => f.id === file.id);
  const button = element("button", "desk-btn found-item");
  button.type = "button";
  const face = element("span", "found-face");
  face.append(icon(file.folder ? "folder" : "file", 18));
  const text = element("span", "found-text");
  text.append(
    element("span", "found-name", file.title),
    element("span", "found-place", file.detail),
  );
  const state = element("span", "source-state");
  const words = element("span", "source-state-text");
  state.append(icon("check", 14), words);
  button.append(face, text, state);
  const mark = () => {
    button.setAttribute("aria-pressed", String(on()));
    words.textContent = t(on() ? "source.connected" : "source.connect");
  };
  button.addEventListener("click", () => {
    if (on()) {
      d.state.files = d.state.files.filter((f) => f.id !== file.id);
      $("frame")
        .querySelector(`.toolbar [data-file="${CSS.escape(file.id)}"]`)
        ?.remove();
    } else {
      d.state.files.push(file);
      connectFile(d, file, d.timeline.time);
    }
    mark();
    changed();
  });
  mark();
  return button;
}

/**
 * The search field and its results. `changed` runs when a file is connected or taken back, so the
 * button that ends the question can say Done. Without the OS index the field says so and stays.
 */
export function finder(d, changed) {
  const box = element("div", "find");
  const label = element("label", "find-field");
  label.append(icon("search", 16));
  const input = element("input", "desk-field find-input");
  input.type = "search";
  input.placeholder = t("source.find.placeholder");
  input.setAttribute("aria-label", t("source.find.label"));
  label.append(input);
  const list = element("div", "found");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", t("source.find.label"));
  const note = element("p", "found-note");
  note.setAttribute("aria-live", "polite");
  box.append(label, list, note);
  let asked = 0;
  let timer;
  const ask = async (query) => {
    const mine = ++asked;
    let hits;
    try {
      ({ hits } = await d.ctx.bridge.call("search.system", { query, scope: SCOPE }));
    } catch {
      if (mine !== asked) return;
      list.replaceChildren();
      note.textContent = t("source.find.unavailable");
      return;
    }
    if (mine !== asked) return;
    const files = hits.filter((hit) => hit.kind === "file" || hit.kind === "document");
    list.replaceChildren(...files.slice(0, SHOWN).map((hit) => row(d, hit, changed)));
    note.textContent = files.length ? "" : t("source.find.none");
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < MIN_QUERY) {
      asked++;
      list.replaceChildren();
      note.textContent = "";
      return;
    }
    timer = setTimeout(() => void ask(query), WAIT_MS);
  });
  // The person types here: keys stay in the field, not the scene's own shortcuts.
  input.addEventListener("keydown", (event) => event.stopPropagation());
  return box;
}
