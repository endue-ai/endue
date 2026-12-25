// Which thing of a window a step's words call (ADR 0976): by the names its app gives it, by the words in
// it where it has none, and for a field by the words beside it. Words that only say what kind of thing is
// meant ("the … button", "… 칸") are no part of a name. What none is called just so, the decision model is
// asked for: `lineOf` is what it is told of a control, never with what a field holds.
import { labelOf, nameOf } from "./outline.js";
import { centre, holds } from "./pictures.js";

/** @typedef {import("./pictures.js").Rect} Rect */
/**
 * @typedef {{ e: any, names: string[], label: string, row: boolean, control: boolean }} Thing
 *   `names` what it may be called, as `plain` makes them; `label` what a person reads on it
 */

/** Things whose tops are within this many points share a row, as the numbers count them. */
const ROW = 12;
/** How far beside and above a field the words that name it may stand, in points. */
const BESIDE = { across: 320, above: 28 };
/** The longest line the decision model is told of a control, and of where the steps are. */
const LONG = { line: 200, name: 140, around: 900 };

/** Words that say what kind of thing is meant, the longer first, and the roles it has. */
const KINDS = /** @type {Array<[RegExp, string[]]>} */ ([
  [/checkbox$|switch$/i, ["checkbox", "check box", "switch", "체크박스", "체크 박스", "스위치"]],
  [/checkbox$|switch$/i, ["チェックボックス", "复选框", "case à cocher", "kontrollkästchen"]],
  [/button$/i, ["button", "버튼", "단추", "ボタン", "按钮", "bouton", "schaltfläche"]],
  [/link$/i, ["link", "링크", "リンク", "链接", "lien"]],
  [/radiobutton$|tab$/i, ["tab", "탭", "タブ", "标签页", "标签", "onglet"]],
  [/field$|area$|combobox$/i, ["text field", "input field", "field", "text box", "box"]],
  [/field$|area$|combobox$/i, ["입력란", "입력창", "입력칸", "칸", "창", "入力欄", "欄"]],
  [/field$|area$|combobox$/i, ["输入框", "框", "champ", "feld"]],
  [/menuitem$|menubutton$|popupbutton$/i, ["menu", "메뉴", "メニュー", "菜单", "menü"]],
  [/row$|cell$/i, ["row", "줄", "행", "行", "ligne", "zeile"]],
]);
const ARTICLE = /^(?:the|an?|le|la|les|der|die|das) /;
/** What Korean puts after the thing that is pressed: "저장 버튼을 눌러", "“Send”를 눌러". */
const PARTICLE = /(?<=\S) ?[을를]$/;

const keyOf = (/** @type {number[]} */ path) => path.join("/");
const under = (/** @type {number[]} */ path, /** @type {number[]} */ over) =>
  path.length > over.length && over.every((i, at) => path[at] === i);
const oneLine = (/** @type {string} */ text) => text.replace(/\s+/g, " ").trim();
const cut = (/** @type {string} */ text, /** @type {number} */ most) =>
  [...text].slice(0, most).join("");

/** A name as two of them are compared: case, spaces, quotes and the dots or colon at its end say nothing. */
export const plain = (/** @type {unknown} */ text) =>
  oneLine(
    String(text ?? "")
      .normalize("NFC")
      .replace(/[\u200b-\u200f\u2060\ufeff]/g, "")
      .replace(/[‘’`´]/g, "'")
      .replace(/["“”„«»「」『』]/g, " "),
  )
    .replace(/^'(.+)'$/, "$1")
    .replace(/\s*(?:…|\.{3}|[:：])$/, "")
    .toLowerCase();

/** `name` without a count at its end: "장바구니 2", "Downloads (3)". */
const uncounted = (/** @type {string} */ name) => name.replace(/[\s(]+\d+\)?$/, "");

/** Plain `words` without what only says the kind of thing that is meant, and the roles of that kind. */
function bareOf(/** @type {string} */ words) {
  const bare = words.replace(ARTICLE, "");
  for (const [roles, said] of KINDS)
    for (const word of said) {
      if (bare === word) return { bare: "", roles };
      // Scripts that part no words join it to the name; Latin ones have a space between.
      const end = /^[a-z]/.test(word) ? ` ${word}` : word;
      if (bare.endsWith(end)) return { bare: bare.slice(0, -end.length).trim(), roles };
      if (bare.startsWith(`${word} `)) return { bare: bare.slice(word.length).trim(), roles };
    }
  return { bare, roles: undefined };
}

/** The words that stand beside a field on its left, else just above it. */
function beside(/** @type {any} */ field, /** @type {any[]} */ texts) {
  const { x, y, width, height } = field.frame;
  const near = texts
    .map((e) => {
      const at = e.frame;
      const level = Math.abs(at.y + at.height / 2 - (y + height / 2)) <= Math.max(ROW, height / 2);
      const left = x - (at.x + at.width);
      if (level && left >= -4 && left <= BESIDE.across) return { e, far: left };
      const over = y - (at.y + at.height);
      const across = at.x < x + width && at.x + at.width > x;
      return across && over >= -4 && over <= BESIDE.above ? { e, far: BESIDE.across + over } : null;
    })
    .filter((found) => found !== null)
    .sort((a, b) => a.far - b.far);
  return near[0] && labelOf(near[0].e);
}

/** In reading order: rows from the top, each from the left. @param {Thing[]} things */
function inOrder(things) {
  const down = [...things].sort((a, b) => a.e.frame.y - b.e.frame.y);
  let [top, row] = [Number.NEGATIVE_INFINITY, 0];
  const rows = down.map((thing) => {
    if (thing.e.frame.y - top >= ROW) [top, row] = [thing.e.frame.y, row + 1];
    return { thing, row };
  });
  rows.sort((a, b) => a.row - b.row || a.thing.e.frame.x - b.thing.e.frame.x);
  return rows.map(({ thing }) => thing);
}

/**
 * What a window has that a step may mean, in reading order: its controls, the rows of its lists, and the
 * words on it, which are pressed where they stand. Under an open sheet only what is on the sheet. What
 * is switched off, and what has to be clicked where it is but lies outside the window, is left out. A
 * control nothing names is there with no names, for a number of the last look may stand for it.
 * @param {any[]} nodes the window as computer.ax.tree told it, parents before what is in them
 * @returns {Thing[]}
 */
export function thingsIn(nodes) {
  const sheet = nodes.findLast((e) => /sheet$/i.test(e.role));
  const seen = sheet ? nodes.filter((e) => e === sheet || under(e.path, sheet.path)) : nodes;
  const area = nodes.find((e) => /window$/i.test(e.role))?.frame;
  const isRow = (/** @type {any} */ e) => /(?:row|cell)$/i.test(e.role);
  /** The things others are in, by their paths. @type {Map<string, { e: any, texts: string[] }>} */
  const holders = new Map();
  /** @type {any[]} */
  const loose = [];
  for (const e of seen) {
    let held;
    for (let end = e.path.length - 1; end > 0 && !held; end -= 1)
      held = holders.get(keyOf(e.path.slice(0, end)));
    // A cell is its row's; one in no row is one itself.
    if (e.number !== undefined || (isRow(e) && !(held && isRow(held.e))))
      holders.set(keyOf(e.path), { e, texts: [] });
    else if (e.enabled && labelOf(e) && !/window$|sheet$/i.test(e.role)) {
      const text = oneLine(/** @type {string} */ (labelOf(e)));
      if (!held) loose.push(e);
      else if (!held.texts.includes(text)) held.texts.push(text);
    }
  }
  const words = loose.filter((e) => e.frame);
  /** @type {Thing[]} */
  const things = [];
  for (const { e, texts } of holders.values()) {
    if (!e.enabled || !e.frame) continue;
    const name = nameOf(e);
    // What is read on it may be cut, as a look tells it.
    const own = [e.title, e.description, e.placeholder, e.help, labelOf(e)];
    if (!e.field && !e.checked) own.push(e.value);
    const inside = name ? [] : [...texts, texts.join(" · ")];
    const by = e.field && !e.title && !e.description ? beside(e, words) : undefined;
    const label = (e.field ? by : undefined) ?? name ?? (texts.join(" · ") || labelOf(e));
    const names = [...own, ...inside, by].map(plain).filter(Boolean);
    const row = isRow(e);
    things.push({
      e,
      names: [...new Set(names)],
      label: label ? cut(oneLine(label), LONG.name) : "",
      row,
      control: !row,
    });
  }
  for (const e of words) {
    const label = oneLine(/** @type {string} */ (labelOf(e)));
    things.push({ e, names: [plain(label)], label, row: false, control: false });
  }
  const pressed = (/** @type {any} */ e) =>
    e.number !== undefined && (e.actions?.length || e.field);
  const there = (/** @type {Thing} */ { e }) => pressed(e) || !area || holds(area, centre(e.frame));
  return inOrder(things.filter((thing) => (thing.control || thing.names.length) && there(thing)));
}

/**
 * Those of `things` that `words` call: by a whole name, else without what only says the kind of thing
 * that is meant and without a count at the name's end. Words that say a kind and nothing else ("the text
 * field") call the only one of it.
 * @param {Thing[]} things
 * @param {string} words
 */
export function called(things, words) {
  const wanted = plain(words);
  const whole = things.filter((thing) => thing.names.includes(wanted));
  if (whole.length) return whole;
  const { bare, roles } = bareOf(wanted);
  const kind = (/** @type {Thing} */ { e }) => roles?.test(e.role) === true;
  if (!bare) {
    const all = things.filter(kind);
    return all.length === 1 ? all : [];
  }
  const near = things.filter(({ names }) =>
    names.some((name) => uncounted(name) === bare || bareOf(name).bare === bare),
  );
  // Many a name ends in such a syllable itself ("마을"), so it comes off only where nothing is called so.
  if (!near.length && PARTICLE.test(wanted)) return called(things, wanted.replace(PARTICLE, ""));
  return near.some(kind) ? near.filter(kind) : near;
}

/**
 * The one that is pressed for a name several things have: a control before a row, a row before a field
 * and a field before words that stand there; the inner of two in each other; and of links nothing tells
 * apart the first, for they lead to the same place. More than one where a person would have to say which.
 * @param {Thing[]} found
 * @param {any[]} nodes
 */
export function oneOf(found, nodes) {
  const ranks = [
    (/** @type {Thing} */ thing) => thing.control && !thing.e.field,
    (/** @type {Thing} */ thing) => thing.row,
    (/** @type {Thing} */ thing) => thing.e.field === true,
    () => true,
  ];
  const best = ranks.map((rank) => found.filter(rank)).find((some) => some.length) ?? [];
  const inner = best.filter(({ e }) => !best.some((other) => under(other.e.path, e.path)));
  const links = inner.length > 1 && inner.every(({ e }) => /link$/i.test(e.role));
  return links && !inner.some((thing) => apart(thing, inner, nodes)) ? inner.slice(0, 1) : inner;
}

/**
 * What tells one of several things of the same name from the others: the nearest words round it that are
 * round no other of them.
 * @param {Thing} thing
 * @param {Thing[]} alike
 * @param {any[]} nodes
 */
export function apart(thing, alike, nodes) {
  const { path } = thing.e;
  for (let end = path.length - 1; end > 0; end -= 1) {
    const over = path.slice(0, end);
    if (alike.some((other) => other !== thing && under(other.e.path, over))) return undefined;
    const words = nodes.find((e) => {
      const label = under(e.path, over) && !under(e.path, path) && e !== thing.e && labelOf(e);
      return label && !thing.names.includes(plain(label));
    });
    if (words) return oneLine(/** @type {string} */ (labelOf(words)));
  }
  return undefined;
}

/** What a control is in, as far as it says which one is meant. */
function stateOf(/** @type {any} */ e) {
  if (/radio/i.test(e.role)) return e.checked === "on" ? " selected" : "";
  if (e.checked === "mixed") return " partly checked";
  if (e.checked) return e.checked === "on" ? " checked" : " unchecked";
  return e.selected ? " selected" : "";
}

/**
 * The lines the decision model picks from: a control's role and state, what it is called, what it is set
 * to, and what tells it from another of the same name.
 * @param {Thing[]} things
 * @param {any[]} nodes
 */
export function linesOf(things, nodes) {
  /** @type {Map<string, Thing[]>} */
  const alike = new Map();
  for (const thing of things) alike.set(thing.label, [...(alike.get(thing.label) ?? []), thing]);
  return things.map((thing) => {
    const { e, label } = thing;
    const same = alike.get(label) ?? [];
    const by = same.length > 1 ? (apart(thing, same, nodes) ?? same.indexOf(thing) + 1) : undefined;
    const role = /search/i.test(e.subrole ?? "") ? "SearchField" : e.role.replace(/^AX/, "");
    const value = typeof e.value === "string" ? oneLine(e.value) : "";
    const set = !e.field && !e.checked && value && value !== label ? `: ${value}` : "";
    return cut(`${role}${stateOf(e)}: ${label}${set}${by ? ` (${by})` : ""}`, LONG.line);
  });
}

/**
 * Where the steps are, as the decision model is told: the app, its window, and what an open sheet asks.
 * @param {any} app
 * @param {any[]} nodes
 */
export function aroundOf(app, nodes) {
  const window = nodes.find((e) => /window$/i.test(e.role));
  const title = window && nameOf(window);
  const its = title ? `its window “${oneLine(title)}”` : "its window";
  const sheet = nodes.findLast((e) => /sheet$/i.test(e.role));
  const asks = nodes
    .filter((e) => sheet && under(e.path, sheet.path) && /statictext$/i.test(e.role))
    .map((e) => labelOf(e))
    .filter(Boolean)
    .join(" ");
  const there = sheet ? `a sheet over ${its}${asks ? ` asks: ${oneLine(asks)}` : "."}` : `${its}.`;
  return cut(`The app in front is ${app?.name ?? "unknown"}, ${there}`, LONG.around);
}
