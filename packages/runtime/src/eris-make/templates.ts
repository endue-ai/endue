/**
 * The app templates Eris makes an app from without writing code (ADR 0806): a checklist, notes, a
 * counter, a timer, a table and a chart. Each is a working page on the desk's tokens and kit classes
 * that keeps its data with `desk.load` and `desk.save` (page.ts), filled from the data she gives:
 * the checklist's first items, the table's columns, the chart's entries. Any brain, however small,
 * only has to pick one and name it. Pure.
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
.grow { flex: 1; min-width: 0; }
ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; overflow: auto; }
li { display: flex; gap: var(--desk-space-2); align-items: center; padding: var(--desk-space-1) var(--desk-space-2); border-radius: var(--desk-radius-md); }
li:hover { background: var(--desk-hover); }
li.done span { text-decoration: line-through; color: var(--desk-text-muted); }`;

const json = (value: unknown) => JSON.stringify(value);

function checklist(data: Data, w: ReturnType<typeof templateWords>) {
  const items = texts(data.items, 100);
  return {
    icon: "tasks",
    size: { width: 420, height: 520 },
    html: `<form id="form" class="line"><input id="new" class="desk-field grow" placeholder="${escapeHtml(w.newItem)}" autocomplete="off" /><button class="desk-btn desk-btn-primary">${escapeHtml(w.add)}</button></form>
<ul id="items"></ul>
<div class="line muted"><span id="left" class="grow"></span><button id="clear" type="button" class="desk-btn desk-btn-quiet">${escapeHtml(w.clearDone)}</button></div>`,
    css: "",
    js: `const W = ${json(w)};
const list = document.querySelector("#items");
const field = document.querySelector("#new");
const left = document.querySelector("#left");
let items = ${json(items)}.map((text) => ({ text, done: false }));
function draw() {
  list.replaceChildren(...items.map((item, i) => {
    const row = document.createElement("li");
    if (item.done) row.className = "done";
    const box = document.createElement("input");
    box.type = "checkbox"; box.className = "desk-check"; box.checked = item.done;
    box.addEventListener("change", () => { item.done = box.checked; keep(); });
    const text = document.createElement("span");
    text.className = "grow"; text.textContent = item.text;
    const drop = document.createElement("button");
    drop.type = "button"; drop.className = "desk-btn desk-btn-quiet"; drop.textContent = "×"; drop.title = W.remove;
    drop.addEventListener("click", () => { items.splice(i, 1); keep(); });
    row.append(box, text, drop);
    return row;
  }));
  left.textContent = W.left.replace("{n}", String(items.filter((i) => !i.done).length));
}
function keep() { draw(); desk.save("items", items); }
document.querySelector("#form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = field.value.trim();
  if (!text) return;
  items.push({ text, done: false }); field.value = ""; keep();
});
document.querySelector("#clear").addEventListener("click", () => { items = items.filter((i) => !i.done); keep(); });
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
let wait;
area.addEventListener("input", () => { clearTimeout(wait); wait = setTimeout(() => desk.save("text", area.value), 400); });
area.value = await desk.load("text", area.value);`,
  };
}

function counter(data: Data, w: ReturnType<typeof templateWords>, title: string) {
  const names = texts(data.counters, 12);
  return {
    icon: "plus",
    size: { width: 380, height: 420 },
    html: `<ul id="counts"></ul><div class="line"><span class="grow"></span><button id="reset" type="button" class="desk-btn desk-btn-quiet">${escapeHtml(w.reset)}</button></div>`,
    css: "li { font-size: var(--desk-text-base, 1rem); } .n { min-width: 3ch; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }",
    js: `const names = ${json(names.length ? names : [title])};
let counts = Object.fromEntries(names.map((n) => [n, 0]));
const list = document.querySelector("#counts");
function draw() {
  list.replaceChildren(...names.map((name) => {
    const row = document.createElement("li");
    const label = document.createElement("span"); label.className = "grow"; label.textContent = name;
    const n = document.createElement("span"); n.className = "n"; n.textContent = String(counts[name] ?? 0);
    const down = document.createElement("button"); down.type = "button"; down.className = "desk-btn"; down.textContent = "−";
    const up = document.createElement("button"); up.type = "button"; up.className = "desk-btn desk-btn-primary"; up.textContent = "+";
    down.addEventListener("click", () => step(name, -1));
    up.addEventListener("click", () => step(name, 1));
    row.append(label, down, n, up);
    return row;
  }));
}
function step(name, by) { counts[name] = (counts[name] ?? 0) + by; draw(); desk.save("counts", counts); }
document.querySelector("#reset").addEventListener("click", () => { counts = Object.fromEntries(names.map((n) => [n, 0])); draw(); desk.save("counts", counts); });
draw();
counts = { ...counts, ...(await desk.load("counts", {})) };
draw();`,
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
show();
field.value = String(await desk.load("minutes", Number(field.value)));
left = Number(field.value) * 60_000; show();`,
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
    js: `const W = ${json(w)};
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
    const drop = Object.assign(document.createElement("button"), { type: "button", className: "desk-btn desk-btn-quiet", textContent: "×", title: W.remove });
    drop.addEventListener("click", () => { rows.splice(r, 1); draw(); desk.save("rows", rows); });
    x.append(drop); tr.append(x);
    return tr;
  }));
  totals();
}
document.querySelector("#add").addEventListener("click", () => { rows.push(columns.map(() => "")); draw(); body.lastElementChild?.firstElementChild?.focus(); desk.save("rows", rows); });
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
      label: texts([e.label ?? e.title ?? ""], 1)[0] ?? "",
      value: number(e.value, -1e12, 1e12, 0),
    }));
  const kind = data.kind === "line" ? "line" : "bar";
  const unit = typeof data.unit === "string" ? data.unit.slice(0, 20) : "";
  return {
    icon: "bars",
    size: { width: 560, height: 400 },
    // icon: own — the chart the page draws, not an icon.
    html: `<svg id="chart" class="grow" role="img"></svg>`,
    css: "svg { width: 100%; flex: 1; min-height: 0; } text { fill: var(--desk-text-muted); font-size: 11px; } .bar { fill: var(--desk-chart-1); } .path { fill: none; stroke: var(--desk-chart-1); stroke-width: 2; } .dot { fill: var(--desk-chart-1); } .axis { stroke: var(--desk-border); }",
    js: `const entries = ${json(entries)}, kind = ${json(kind)}, unit = ${json(unit)};
const svg = document.querySelector("#chart"), NS = "http://www.w3.org/2000/svg";
const el = (name, attrs, text) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text !== undefined) e.textContent = text; return e; };
function draw() {
  const { width, height } = svg.getBoundingClientRect();
  if (!width || !height) return;
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  const pad = { l: 44, r: 12, t: 12, b: 28 }, w = width - pad.l - pad.r, h = height - pad.t - pad.b;
  const top = Math.max(0, ...entries.map((e) => e.value)), low = Math.min(0, ...entries.map((e) => e.value));
  const y = (v) => pad.t + h - ((v - low) / ((top - low) || 1)) * h;
  const step = w / Math.max(1, entries.length);
  const parts = [el("line", { class: "axis", x1: pad.l, x2: pad.l + w, y1: y(0), y2: y(0) })];
  for (const v of [low, top]) parts.push(el("text", { x: pad.l - 6, y: y(v) + 4, "text-anchor": "end" }, v.toLocaleString() + (unit ? " " + unit : "")));
  entries.forEach((e, i) => {
    const x = pad.l + step * i + step / 2;
    parts.push(el("text", { x, y: height - 8, "text-anchor": "middle" }, e.label));
    if (kind === "bar") parts.push(el("rect", { class: "bar", x: x - step * 0.3, width: step * 0.6, y: Math.min(y(e.value), y(0)), height: Math.abs(y(e.value) - y(0)), rx: 2 }, undefined));
    else parts.push(el("circle", { class: "dot", cx: x, cy: y(e.value), r: 3 }));
  });
  if (kind === "line") parts.push(el("polyline", { class: "path", points: entries.map((e, i) => (pad.l + step * i + step / 2) + "," + y(e.value)).join(" ") }));
  svg.replaceChildren(...parts);
}
new ResizeObserver(draw).observe(svg);
draw();`,
  };
}

/** The template `name` filled with `data`, in the desk's language `lang`. */
export function fill(name: TemplateName, data: Data, title: string, lang: string): Filled {
  const w = templateWords(lang);
  const made =
    name === "checklist"
      ? checklist(data, w)
      : name === "notes"
        ? notes(data, w)
        : name === "counter"
          ? counter(data, w, title)
          : name === "timer"
            ? timer(data, w)
            : name === "table"
              ? table(data, w)
              : chart(data);
  // The window's title bar names the app, so the page does not again.
  return { ...made, css: `${BASE_CSS}\n${made.css}` };
}
