/**
 * The app templates Eris makes an app from without writing code (ADR 0807): a checklist, notes, a
 * counter, a timer, a table and a chart. Each is a working page on the desk's tokens and kit, its
 * ticks, counters and chart the answer parts (docs/design/answers.md), so an app of hers and her
 * answer look alike. It keeps its data with `desk.load` and `desk.save` (page.ts), filled from the
 * data she gives:
 * the checklist's first items, the table's columns, the chart's entries. Used together with a friend
 * (ADR 0964), each draws what they changed with `desk.watch` where the person is in it: what is being
 * typed, the caret and the focus stay. Any brain, however small, only has to pick one and name it.
 * Pure.
 */
import { escapeHtml } from "./page";
import { templateWords } from "./template-words";

export const TEMPLATES = ["checklist", "notes", "counter", "timer", "table", "chart"] as const;
export type TemplateName = (typeof TEMPLATES)[number];

/** A template's page parts, its icon and its window's size. */
export interface Filled {
  html: string;
  css: string;
  js: string;
  icon: string;
  size: { width: number; height: number };
}

type Data = Record<string, unknown>;

const texts = (value: unknown, most: number): string[] =>
  Array.isArray(value)
    ? value
        .filter((v): v is string | number => typeof v === "string" || typeof v === "number")
        .map((v) => String(v).trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, most)
    : [];

const number = (value: unknown, least: number, most: number, usual: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(most, Math.max(least, value))
    : usual;

/** Shared by every template: a quiet layout on the desk's tokens. */
const BASE_CSS = `body { display: flex; flex-direction: column; gap: var(--desk-space-3); }
.muted { color: var(--desk-text-muted); }
.line { display: flex; gap: var(--desk-space-2); align-items: center; }
.grow { flex: 1; min-width: 0; }`;

const json = (value: unknown) => JSON.stringify(value);

/** What a template's script draws with: an element, its attributes and what is in it. */
const MAKE = `const make = (tag, attributes, ...inside) => {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  el.append(...inside);
  return el;
};`;

/** The list reads as a sheet of paper: a name, a line under every row, and the field to add at its
 * end. What a row or the field can do besides shows where the pointer or the keys are. */
const CHECKLIST_CSS = `h1 { margin: 0; font-size: var(--desk-text-xl); font-weight: 700; line-height: 1.3; }
.desk-together:empty { display: none; }
#items { flex: 0 1 auto; gap: 0; min-height: 0; margin: 0; overflow-y: auto; }
#items li { position: relative; display: flex; flex: none; align-items: center; gap: var(--desk-space-3); min-height: 42px; border-bottom: 1px solid var(--desk-border); }
#items .desk-tick-row { margin: 0; padding: var(--desk-space-2) 2px; }
#items .desk-tick-row:hover { background: none; }
#items .desk-icon-btn { position: absolute; inset-inline-end: 0; opacity: 0; }
#items li:hover .desk-icon-btn, #items li:focus-within .desk-icon-btn { opacity: 1; }
#items li:hover .desk-by, #items li:focus-within .desk-by { margin-inline-end: var(--desk-space-8); }
@media (hover: none) { #items .desk-icon-btn { opacity: 1; } #items .desk-by { margin-inline-end: var(--desk-space-8); } }
#form { position: relative; }
#new { width: 100%; }
#form button { position: absolute; inset-block: 4px; inset-inline-end: 4px; height: auto; min-height: 0; }
#new:placeholder-shown + button { visibility: hidden; }`;

function checklist(data: Data, w: ReturnType<typeof templateWords>, title: string) {
  const items = texts(data.items, 100);
  const hint = typeof data.hint === "string" ? data.hint.trim().slice(0, 60) : "";
  return {
    icon: "tasks",
    size: { width: 470, height: 440 },
    html: `<header><h1>${escapeHtml(title)}</h1><p class="desk-together" data-desk-together></p></header>
<ul id="items" class="desk-ticks"></ul>
<form id="form"><input id="new" class="desk-field" placeholder="${escapeHtml(hint || w.newItem)}" aria-label="${escapeHtml(hint || w.newItem)}" autocomplete="off" /><button class="desk-btn desk-btn-primary">${escapeHtml(w.add)}</button></form>
<div class="line muted"><span id="left" class="grow"></span><button id="clear" type="button" class="desk-btn desk-btn-quiet">${escapeHtml(w.clearDone)}</button></div>`,
    css: CHECKLIST_CSS,
    js: `${MAKE}
const W = ${json(w)};
const list = document.querySelector("#items");
const field = document.querySelector("#new");
const left = document.querySelector("#left");
let items = ${json(items)}.map((text) => ({ text, done: false }));
// Whose change a row was last, when it was a friend's.
const by = new Map();
function draw() {
  list.replaceChildren(...items.map((item, i) => {
    const box = make("input", { class: "desk-check", type: "checkbox" });
    box.checked = item.done;
    // The box says it itself, so the list is not drawn anew and the focus stays on it.
    box.addEventListener("change", () => {
      item.done = box.checked;
      by.delete(item.text);
      box.closest("li").querySelector(".desk-by")?.remove();
      count(); desk.save("items", items); mine(box.closest("li"));
    });
    const drop = make("button", { class: "desk-icon-btn is-xs", type: "button", title: W.remove, "aria-label": W.remove }, make("desk-icon", { name: "close", size: "14" }));
    drop.addEventListener("click", () => { items.splice(i, 1); keep(); });
    return make("li", {},
      make("label", { class: "desk-tick-row grow" }, box,
        make("span", { class: "desk-tick", "aria-hidden": "true" }, make("desk-icon", { name: "check", size: "14" })),
        make("span", { class: "desk-tick-text" }, item.text)),
      ...(by.has(item.text) ? [make("span", { class: "desk-by" }, by.get(item.text))] : []),
      drop);
  }));
  count();
}
function count() {
  const open = items.filter((i) => !i.done).length;
  left.textContent = W.left.replace("{n}", String(open));
  document.querySelector("#clear").hidden = open === items.length;
}
function keep() { draw(); desk.save("items", items); }
// Used together, what the person changed is lit too, without a name: it goes over.
function mine(row, fresh) { if (document.querySelector("[data-desk-together]")?.textContent) desk.light(row, "", fresh); }
document.querySelector("#form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = field.value.trim();
  if (!text) return;
  items.push({ text, done: false }); field.value = ""; keep();
  list.scrollTop = list.scrollHeight;
  mine(list.lastElementChild, true);
});
document.querySelector("#clear").addEventListener("click", () => { items = items.filter((i) => !i.done); keep(); });
desk.watch("items", (next, change) => {
  const had = new Set(items.map((item) => item.text));
  const held = list.contains(document.activeElement) ? document.activeElement : undefined;
  const words = held?.closest("li").querySelector(".desk-tick-text").textContent;
  items = next;
  for (const i of change.touched) if (change.by && items[i]) by.set(items[i].text, change.by);
  draw();
  if (held) list.children[items.findIndex((item) => item.text === words)]?.querySelector(held.localName).focus();
  if (change.by) for (const i of change.touched) desk.light(list.children[i], "", !had.has(items[i]?.text));
});
draw();
items = await desk.load("items", items);
draw();`,
  };
}

function notes(data: Data, w: ReturnType<typeof templateWords>) {
  const text = typeof data.text === "string" ? data.text.slice(0, 20_000) : "";
  return {
    icon: "note",
    size: { width: 480, height: 520 },
    html: `<textarea id="text" class="desk-field grow" placeholder="${escapeHtml(w.notes)}"></textarea>`,
    css: "textarea { min-height: 0; height: 100%; resize: none; padding: var(--desk-space-3); line-height: 1.6; }",
    js: `const area = document.querySelector("#text");
area.value = ${json(text)};
let wait = 0;
const keep = () => { clearTimeout(wait); wait = 0; desk.save("text", area.value); };
area.addEventListener("input", () => { clearTimeout(wait); wait = setTimeout(keep, 400); });
desk.watch("text", (next) => {
  // What is typed and not kept yet goes first; the desk puts both together and hands them back.
  if (wait) { keep(); return; }
  const ends = [area.selectionStart, area.selectionEnd], old = area.value.split("\\n"), now = next.split("\\n");
  // The caret stays in its line: the one with the same words, next to the same lines, nearest.
  const at = (n) => {
    const before = area.value.slice(0, n).split("\\n"), row = before.length - 1;
    const like = (i) => (now[i] === old[row] ? 1 + [-1, 1].filter((by) => now[i + by] === old[row + by]).length : 0);
    let line = Math.min(row, now.length - 1);
    now.forEach((_, i) => { if (like(i) > like(line) || (like(i) === like(line) && Math.abs(i - row) < Math.abs(line - row))) line = i; });
    return now.slice(0, line).reduce((sum, words) => sum + words.length + 1, 0) + Math.min(before[row].length, now[line].length);
  };
  const top = area.scrollTop;
  const [from, to] = ends.map(at);
  area.value = next;
  area.setSelectionRange(from, to);
  area.scrollTop = top;
});
area.value = await desk.load("text", area.value);`,
  };
}

function counter(data: Data, w: ReturnType<typeof templateWords>, title: string) {
  const names = texts(data.counters, 12);
  return {
    icon: "plus",
    size: { width: 380, height: 420 },
    html: `<div id="counts" class="desk-answer"></div><div class="line"><span class="grow"></span><button id="reset" type="button" class="desk-btn desk-btn-quiet">${escapeHtml(w.reset)}</button></div>`,
    css: "",
    js: `${MAKE}
const W = ${json({ less: w.less, more: w.more })};
const names = ${json(names.length ? names : [title])};
const none = () => Object.fromEntries(names.map((name) => [name, 0]));
let counts = none();
const said = new Map(names.map((name) => [name, make("output", { class: "desk-control-value" }, "0")]));
function show() { for (const [name, el] of said) el.textContent = String(counts[name] ?? 0); }
function keep(next) { counts = next; show(); desk.save("counts", counts); }
function button(name, label, icon, by) {
  const el = make("button", { class: "desk-icon-btn", type: "button", "aria-label": label }, make("desk-icon", { name: icon }));
  el.addEventListener("click", () => keep({ ...counts, [name]: (counts[name] ?? 0) + by }));
  return el;
}
document.querySelector("#counts").append(...names.map((name) =>
  make("div", { class: "desk-control" },
    make("div", { class: "desk-control-head" },
      make("span", { class: "desk-control-label" }, name),
      make("div", { class: "desk-stepper", role: "group", "aria-label": name },
        button(name, W.less, "minus", -1), said.get(name), button(name, W.more, "plus", 1))))));
document.querySelector("#reset").addEventListener("click", () => keep(none()));
desk.watch("counts", (next, change) => {
  counts = { ...none(), ...next };
  show();
  if (change.by) for (const name of change.touched) desk.light(said.get(name)?.closest(".desk-control"));
});
counts = { ...counts, ...(await desk.load("counts", {})) };
show();`,
  };
}

function timer(data: Data, w: ReturnType<typeof templateWords>) {
  const minutes = number(data.minutes, 1, 600, 25);
  return {
    icon: "clock",
    size: { width: 360, height: 300 },
    html: `<div id="face" class="face">00:00</div>
<div class="line"><input id="minutes" class="desk-field" type="number" min="1" max="600" value="${minutes}" /><span class="muted">${escapeHtml(w.minutes)}</span><span class="grow"></span>
<button id="go" type="button" class="desk-btn desk-btn-primary">${escapeHtml(w.start)}</button><button id="reset" type="button" class="desk-btn">${escapeHtml(w.reset)}</button></div>`,
    css: ".face { font-size: 4rem; font-weight: 600; text-align: center; font-variant-numeric: tabular-nums; padding: var(--desk-space-4) 0; border-radius: var(--desk-radius-lg); } .face.over { background: var(--desk-primary-soft); color: var(--desk-primary-text); } #minutes { width: 6ch; }",
    js: `const W = ${json(w)};
const face = document.querySelector("#face"), go = document.querySelector("#go"), field = document.querySelector("#minutes");
let left = Number(field.value) * 60_000, end = 0, tick = 0;
const show = () => { const s = Math.ceil(Math.max(0, left) / 1000); face.textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };
function run() {
  left = end - Date.now();
  if (left <= 0) { stop(); left = 0; face.classList.add("over"); }
  show();
}
function stop() { clearInterval(tick); tick = 0; go.textContent = W.start; }
go.addEventListener("click", () => {
  if (tick) { stop(); return; }
  face.classList.remove("over");
  if (left <= 0) left = Number(field.value) * 60_000;
  end = Date.now() + left; tick = setInterval(run, 250); go.textContent = W.pause;
});
document.querySelector("#reset").addEventListener("click", () => { stop(); face.classList.remove("over"); left = Number(field.value) * 60_000; show(); });
field.addEventListener("change", () => { if (!tick) { left = Number(field.value) * 60_000; show(); desk.save("minutes", Number(field.value)); } });
const set = (minutes) => { field.value = String(minutes); left = Number(field.value) * 60_000; show(); };
desk.watch("minutes", (minutes) => { if (tick) field.value = String(minutes); else set(minutes); });
show();
set(await desk.load("minutes", Number(field.value)));`,
  };
}

function table(data: Data, w: ReturnType<typeof templateWords>) {
  const columns = texts(data.columns, 8);
  const rows = Array.isArray(data.rows)
    ? data.rows.slice(0, 200).map((row) => texts(Array.isArray(row) ? row : [], 8))
    : [];
  return {
    icon: "table",
    size: { width: 560, height: 480 },
    html: `<div class="scroll"><table class="desk-table"><thead><tr id="head"></tr></thead><tbody id="rows"></tbody><tfoot><tr id="sum"></tr></tfoot></table></div>
<div class="line"><span class="grow"></span><button id="add" type="button" class="desk-btn desk-btn-primary">${escapeHtml(w.addRow)}</button></div>`,
    css: ".scroll { overflow: auto; flex: 1; } td[contenteditable] { outline: none; } td[contenteditable]:focus { box-shadow: inset 0 0 0 2px var(--desk-ring); } tfoot td { font-weight: 600; } td.x { width: 1%; }",
    js: `${MAKE}
const W = ${json(w)};
const columns = ${json(columns.length ? columns : ["", ""])};
let rows = ${json(rows)};
const head = document.querySelector("#head"), body = document.querySelector("#rows"), sum = document.querySelector("#sum");
head.replaceChildren(...columns.map((c) => Object.assign(document.createElement("th"), { textContent: c })), document.createElement("th"));
const num = (v) => (v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
function totals() {
  sum.replaceChildren(...columns.map((_, c) => {
    const values = rows.map((r) => num(r[c] ?? "")).filter((v) => v !== null);
    const all = rows.length > 0 && values.length === rows.length;
    return Object.assign(document.createElement("td"), { textContent: c === 0 && !all ? W.total : all ? String(values.reduce((a, b) => a + b, 0)) : "" });
  }), document.createElement("td"));
}
function draw() {
  body.replaceChildren(...rows.map((row, r) => {
    const tr = document.createElement("tr");
    columns.forEach((_, c) => {
      const td = document.createElement("td");
      td.contentEditable = "true"; td.textContent = row[c] ?? "";
      td.addEventListener("input", () => { row[c] = td.textContent.trim(); totals(); desk.save("rows", rows); });
      tr.append(td);
    });
    const x = Object.assign(document.createElement("td"), { className: "x" });
    const drop = make("button", { class: "desk-icon-btn is-xs", type: "button", title: W.remove, "aria-label": W.remove }, make("desk-icon", { name: "close", size: "14" }));
    drop.addEventListener("click", () => { rows.splice(r, 1); draw(); desk.save("rows", rows); });
    x.append(drop); tr.append(x);
    return tr;
  }));
  totals();
}
document.querySelector("#add").addEventListener("click", () => { rows.push(columns.map(() => "")); draw(); body.lastElementChild?.firstElementChild?.focus(); desk.save("rows", rows); });
desk.watch("rows", (next, change) => {
  const cell = body.contains(document.activeElement) ? document.activeElement.closest("td") : undefined;
  const chosen = getSelection();
  const at = cell && { row: JSON.stringify(rows[cell.parentElement.rowIndex - 1]), r: cell.parentElement.rowIndex - 1, c: cell.cellIndex, n: chosen.anchorOffset };
  rows = next;
  draw();
  if (at) {
    const same = rows.findIndex((row) => JSON.stringify(row) === at.row);
    const there = body.children[same < 0 ? at.r : same]?.children[at.c];
    there?.focus();
    if (there?.firstChild) chosen.collapse(there.firstChild, Math.min(at.n, there.textContent.length));
  }
  if (change.by) for (const i of change.touched) desk.light(body.children[i]);
});
draw();
rows = await desk.load("rows", rows);
draw();`,
  };
}

function chart(data: Data) {
  const entries = (Array.isArray(data.entries) ? data.entries : [])
    .slice(0, 60)
    .map((e) => (typeof e === "object" && e ? (e as Data) : {}))
    .map((e) => ({
      title: texts([e.label ?? e.title ?? ""], 1)[0] ?? "",
      value: number(e.value, -1e12, 1e12, 0),
    }));
  const kind = data.kind === "line" ? "line" : "bar";
  const said = (value: unknown, most: number) =>
    typeof value === "string" ? escapeHtml(value.slice(0, most)) : "";
  const unit = said(data.unit, 20);
  const lit = entries.findIndex((e) => e.title !== "" && e.title === data.highlight);
  const attributes = `${unit ? ` unit="${unit}"` : ""}${lit < 0 ? "" : ` highlight="${lit}"`}`;
  return {
    icon: "bars",
    size: { width: 560, height: 400 },
    html: `<figure class="desk-figure"><desk-universal-view id="chart" type="chart"${attributes}></desk-universal-view><figcaption class="desk-figure-foot"><span class="desk-source">${said(data.source, 200)}</span></figcaption></figure>`,
    // The plot takes the window's height but what stands around it.
    css: "#chart { --chart-height: max(120px, calc(100vh - var(--desk-space-16) - var(--desk-space-16))); }",
    js: `const chart = document.querySelector("#chart");
chart.view = ${json({ type: "chart", options: { chart: kind } })};
chart.data = ${json({ entries })};`,
  };
}

/** The template `name` filled with `data`, in the desk's language `lang`. */
export function fill(name: TemplateName, data: Data, title: string, lang: string): Filled {
  const w = templateWords(lang);
  const made =
    name === "checklist"
      ? checklist(data, w, title)
      : name === "notes"
        ? notes(data, w)
        : name === "counter"
          ? counter(data, w, title)
          : name === "timer"
            ? timer(data, w)
            : name === "table"
              ? table(data, w)
              : chart(data);
  // The window's title bar names the app, so a page does not again, but for the checklist's: it is
  // a sheet with its name on top, and who uses it together under the name (ADR 0964).
  return { ...made, css: `${BASE_CSS}\n${made.css}` };
}
