// Scene 6's search under the source cards: beside the usual sources the person looks for files and
// folders on this computer (the OS index, `search.system`, as the palette does) and connects the ones
// Eris should see. What a person keeps comes before what the system keeps. A connected one joins the
// rail as a chip and is kept with the first run's state; a second press takes it back. Nothing is
// read from it here: the connectors are not built yet.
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

/** Where the system and its programs keep their own files: nobody means those by a name. */
const SYSTEM = /^\/(System|Library|usr|private|opt|bin|sbin|cores|dev|etc|var|tmp)(\/|$)/;
/** Inside a hidden folder, a package's dependencies or the Library of a home. */
const BURIED = /(^|\/)(\.[^/]+|node_modules|Library)(\/|$)/;

/**
 * How far a hit is from what a person keeps: 0 their own files, 1 other places they may have put
 * some (another disk, the applications), 2 buried in a hidden or library folder, 3 the system's.
 * @param {{ detail?: string }} hit
 */
export function distance(hit) {
  const place = hit.detail ?? "";
  if (SYSTEM.test(place)) return 3;
  if (BURIED.test(place.replace(/^~\//, "").replace(/^\/Users\/[^/]+\//, ""))) return 2;
  return place.startsWith("~") || place.startsWith("/Users/") ? 0 : 1;
}

/**
 * The hits to show, nearest first and in the index's own order within each distance; the system's
 * own files only when nothing nearer was found.
 * @template {{ kind: string, detail?: string }} T
 * @param {T[]} hits
 * @returns {T[]}
 */
export function nearest(hits) {
  const files = hits.filter((hit) => hit.kind === "file" || hit.kind === "document");
  const ranked = files
    .map((hit, i) => ({ hit, i, far: distance(hit) }))
    .sort((a, b) => a.far - b.far || a.i - b.i);
  const near = ranked.filter((entry) => entry.far < 3);
  return (near.length > 0 ? near : ranked).slice(0, SHOWN).map((entry) => entry.hit);
}

/**
 * The folder a hit lies in, as a person reads it: without the file's own name at its end, the home
 * folder as "~".
 * @param {{ title: string, detail?: string }} hit
 */
export function placeOf(hit) {
  let place = (hit.detail ?? "").replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
  if (place.endsWith(`/${hit.title}`)) place = place.slice(0, -hit.title.length - 1);
  return place;
}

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

/** A card's or a found row's state, the design system's badge: Connect, or a check and Connected. */
export function state() {
  const badge = element("span", "desk-badge source-state");
  badge.append(icon("check", 12), element("span", "source-state-text", t("source.connect")));
  return badge;
}

/** Show a card or a row as connected or not: its badge says which. */
export function mark(node, on) {
  node.setAttribute("aria-pressed", String(on));
  const words = node.querySelector(".source-state-text");
  if (words) words.textContent = t(on ? "source.connected" : "source.connect");
}

/** One result: a row to press, named by the file, its folder after it, Connect or Connected. */
function row(d, hit, changed) {
  const file = { id: hit.id, title: hit.title, detail: hit.detail ?? "", folder: folderish(hit) };
  const on = () => d.state.files.some((f) => f.id === file.id);
  const node = element("button", "desk-row found-item");
  node.type = "button";
  const face = element("span", "found-face");
  face.append(icon(file.folder ? "folder" : "file", 16));
  // The folder is cut at its start (sources.css): its own direction keeps "~/" and the slashes in order.
  const place = element("span", "found-place");
  place.append(element("bdi", "", placeOf(hit)));
  node.append(face, element("span", "found-name", file.title), place, state());
  node.addEventListener("click", () => {
    if (on()) {
      d.state.files = d.state.files.filter((f) => f.id !== file.id);
      $("frame")
        .querySelector(`.toolbar [data-file="${CSS.escape(file.id)}"]`)
        ?.remove();
    } else {
      d.state.files.push(file);
      connectFile(d, file, d.timeline.time);
    }
    mark(node, on());
    changed();
  });
  mark(node, on());
  return node;
}

/**
 * The search field and its results. The results open over the cards, above the field, so nothing
 * on the stage moves when they come (the orb keeps its size, the talk line its place). `changed`
 * runs when a file is connected or taken back, so the button that ends the question can say how
 * many go along. Without the OS index the field says so and stays.
 */
export function finder(d, changed) {
  const box = element("div", "find");
  const input = element("input", "desk-field find-input");
  input.type = "search";
  input.placeholder = t("source.find.placeholder");
  input.setAttribute("aria-label", t("source.find.label"));
  const list = element("div", "desk-popover found");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", t("source.find.label"));
  list.hidden = true;
  const note = element("p", "desk-hint found-note");
  note.setAttribute("aria-live", "polite");
  box.append(list, input, note);
  const show = (rows) => {
    list.replaceChildren(...rows);
    list.hidden = rows.length === 0;
  };
  let asked = 0;
  let timer;
  const ask = async (query) => {
    const mine = ++asked;
    let hits;
    try {
      ({ hits } = await d.ctx.bridge.call("search.system", { query, scope: SCOPE }));
    } catch {
      if (mine !== asked) return;
      show([]);
      note.textContent = t("source.find.unavailable");
      return;
    }
    if (mine !== asked) return;
    const files = nearest(hits);
    show(files.map((hit) => row(d, hit, changed)));
    note.textContent = files.length ? "" : t("source.find.none");
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < MIN_QUERY) {
      asked++;
      show([]);
      note.textContent = "";
      return;
    }
    timer = setTimeout(() => void ask(query), WAIT_MS);
  });
  // The person types here: keys stay in the field, not the scene's own shortcuts. Escape puts the
  // results away and keeps what was typed.
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") show([]);
  });
  return box;
}
