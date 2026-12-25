/**
 * The page of an app Eris makes (ADR 0807), as one HTML file. A body she writes is wrapped in the
 * desk's page: the design tokens and the base sheet, then a small `desk` object every script of the
 * page can use, which connects the page to the desk with the app SDK. The kit's elements are defined
 * (`<desk-icon>`, `<desk-universal-view>`), so a page draws numbers, options and charts with the
 * answer parts (docs/design/answers.md). `desk.load(key, fallback)` and
 * `desk.save(key, value)` keep the app's data in its own store (store.get and store.set), so it is
 * there after a restart; `desk.ready` resolves to the SDK's context. `desk.on(name, handler)`
 * answers a command the app declares (#1999), with the handler's result or what it throws, set
 * once the page is connected when it is called before. A command waits for the page's reads in
 * flight and a turn more, as `untilRead` makes an app's commands wait (#2012), and fails while the
 * last read failed; `desk.answers()` lists the commands answered so, which the trial of a page
 * before it is installed reads (`trial.ts`, ADR 0958). A whole document she writes
 * keeps its own head and body, and gets the same lines at the top of its head. App pages have no
 * network (the scheme's CSP), so nothing she writes reaches out but through the desk: what the app
 * declares (#2016, ADR 0949) its page reaches with `desk.fetch`, `desk.events`, `desk.saveEvent`,
 * `desk.pick`, `desk.read` and `desk.write`, each asking first (perm.request), so the person's
 * review comes before the first; a refusal throws plain words in the page's language. Every page
 * runs the check of `check-page.ts` first, which tells the desk what went wrong in it (#1937). What a
 * friend changes in an app used together comes to `desk.watch` (`page-together.ts`, ADR 0964).
 */

import { CHECK_SCRIPT } from "./check-page";
import { ASCII_KEY, KEY_OF, TOGETHER_SCRIPT } from "./page-together";

/** The parts of a page: what she wrote, and the app's title and language. */
export interface PageParts {
  title: string;
  lang: string;
  html: string;
  css?: string;
  js?: string;
  /** The words a refusal throws, in the page's language (`pageRefusals`); English when left out. */
  refusals?: PageRefusals;
}

/** What the page says when the person refused, gave only picked files, or the app did not ask. */
export interface PageRefusals {
  refused: string;
  chosen: string;
  undeclared: string;
}

/**
 * What the desk's pages link first, and the room a body gets from the window's edge: before her
 * own sheet, so hers wins.
 */
const SHEETS =
  '<link rel="stylesheet" href="/_desk/tokens.css" />\n' +
  '<link rel="stylesheet" href="/_desk/base.css" />\n' +
  "<style>body { padding: var(--desk-space-4); }</style>";

/**
 * The `desk` object, before any script of the page runs: a classic script, so an inline script in
 * the body can use it too. It waits for the SDK's context, which the module below hands it.
 */
export const DESK_OBJECT = `<script>
window.desk = (() => {
  let given;
  const ready = new Promise((resolve) => { given = resolve; });
  const key = ${KEY_OF};
  // Where a page made before kept a name in other letters: read while nothing is kept under its own
  // key, unless this page names that key itself.
  const before = ${ASCII_KEY};
  const named = new Set();
  const kept = async (ctx, name) => {
    const get = async (at) => (await ctx.bridge.call("store.get", { key: at })).value;
    const value = await get(key(name));
    const old = before(name);
    return value === undefined && !named.has(old) ? get(old) : value;
  };
  // The reads in flight. A command waits for them and a turn more, so the page has put what it
  // read in place first: one that added to an empty list would save it over the kept one. While
  // the last read failed, a command fails too.
  const pending = new Set();
  let broken;
  const turn = () => new Promise((done) => setTimeout(done, 0));
  const waited = (read) => {
    pending.add(read);
    read.then(() => { broken = undefined; }, (why) => { broken = why; })
      .then(turn)
      .then(() => pending.delete(read));
  };
  const readsDone = async () => {
    while (pending.size) await Promise.allSettled([...pending]).then(turn);
    if (broken !== undefined)
      throw new Error("The app could not read what it keeps: " + (broken && broken.message ? broken.message : String(broken)));
  };
  // What the app declares, asked for first: the person's review comes before the first use, and a
  // refusal throws the words the page shows as they are.
  const said = (reason) => {
    const words = window.deskRefusals || {};
    const key = reason === "chosen-only" ? "chosen" : reason === "undeclared" ? "undeclared" : "refused";
    const english = {
      refused: "You did not allow this app to reach that. Settings › Apps can show its review again.",
      chosen: "This app opens only a file you pick in it.",
      undeclared: "This app does not ask for that, so it cannot reach it.",
    };
    return words[key] || english[key];
  };
  const allowed = async (ctx, permission) => {
    const answer = await ctx.bridge.call("perm.request", { permission });
    if (!answer.granted) throw new Error(said(answer.reason));
  };
  const plainly = async (act, reason) => {
    try {
      return await act();
    } catch (why) {
      if (why && why.code === "permission_denied") throw new Error(said(reason));
      throw why;
    }
  };
  const CALENDAR = { permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] };
  // The commands the page answers, by id, each with how many handlers it has.
  const answering = new Map();
  return {
    ready,
    keyOf: key,
    connect: (ctx) => given(ctx),
    load(name, fallback) {
      named.add(key(name));
      const read = ready
        .then((ctx) => kept(ctx, name))
        .then((value) => (value === undefined ? fallback : value));
      waited(read);
      return read;
    },
    async save(name, value) {
      named.add(key(name));
      const ctx = await ready;
      await ctx.bridge.call("store.set", { key: key(name), value });
    },
    on(name, handler) {
      let off;
      let gone = false;
      ready.then((ctx) => {
        const own = ctx.appId + ".";
        const id = String(name).startsWith(own) ? String(name) : own + String(name);
        if (gone) return;
        const stop = ctx.commands.on(id, async (args) => {
          await readsDone();
          return handler(args);
        });
        answering.set(id, (answering.get(id) || 0) + 1);
        off = () => {
          stop();
          const left = answering.get(id) - 1;
          if (left > 0) answering.set(id, left);
          else answering.delete(id);
        };
      });
      return () => { gone = true; off?.(); off = undefined; };
    },
    answers: () => [...answering.keys()],
    async fetch(url, init) {
      const ctx = await ready;
      const target = new URL(String(url));
      const scope = { permission: "net:fetch", hosts: [target.host] };
      await allowed(ctx, scope);
      const given = init || {};
      const params = { url: target.href, scope };
      if (given.method) params.method = String(given.method).toUpperCase();
      if (given.headers) params.headers = Object.fromEntries(Object.entries(given.headers).map(([k, v]) => [k, String(v)]));
      if (given.body !== undefined && given.body !== null) params.body = typeof given.body === "string" ? given.body : JSON.stringify(given.body);
      const answer = await plainly(() => ctx.bridge.call("net.fetch", params), "refused");
      // A body the desk sent as base64 is read as UTF-8, as fetch's text() reads it.
      const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const text = answer.bodyEncoding === "base64" ? new TextDecoder().decode(bytes(answer.body)) : answer.body;
      return { status: answer.status, ok: answer.status >= 200 && answer.status < 300, headers: answer.headers, text, json: () => JSON.parse(text) };
    },
    async events(range) {
      const ctx = await ready;
      await allowed(ctx, CALENDAR);
      const where = [];
      if (range && range.from) where.push({ field: "end", op: "gt", value: String(range.from) });
      if (range && range.to) where.push({ field: "start", op: "lt", value: String(range.to) });
      const query = { kinds: ["event"], sources: ["desk.calendar"], sort: [{ field: "start", dir: "asc" }], limit: 200 };
      if (where.length) query.where = where;
      const page = await plainly(() => ctx.bridge.call("data.query", { scope: CALENDAR, query }), "refused");
      return page.items.map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end, allDay: e.allDay === true, location: e.location, calendar: e.calendar }));
    },
    async saveEvent(change) {
      const ctx = await ready;
      await allowed(ctx, { permission: "cmd:invoke", ids: ["desk.calendar.save"] });
      const { calendar, ...rest } = change || {};
      return ctx.commands.run("desk.calendar.save", { calendar: String(calendar || ""), changes: [rest] });
    },
    async pick(options) {
      const ctx = await ready;
      const saving = Boolean(options && options.save);
      const answer = await plainly(() => ctx.bridge.call(saving ? "dialog.save" : "dialog.open", {}), "refused");
      if (answer.cancelled) return null;
      return saving ? answer.path : answer.paths[0];
    },
    async read(path) {
      const ctx = await ready;
      const scope = { permission: "fs:read", paths: [String(path)] };
      const answer = await plainly(() => ctx.bridge.call("fs.read", { path: String(path), scope }), "chosen-only");
      return answer.content;
    },
    async write(path, text) {
      const ctx = await ready;
      const scope = { permission: "fs:write", paths: [String(path)] };
      await plainly(() => ctx.bridge.call("fs.write", { path: String(path), content: String(text), scope }), "chosen-only");
    },
  };
})();
</script>`;

/** The words a refusal throws, before the desk object (ADR 0949); none leaves them English. */
function refusalWords(words: PageRefusals | undefined): string {
  if (!words) return "";
  return `\n<script>window.deskRefusals = ${JSON.stringify(words).replaceAll("<", "\\u003c")};</script>`;
}

/**
 * The module that connects the page to the desk, as every UI app does, and defines the elements. It
 * keeps the fill of each slider (`.desk-range`) too, so what she writes need not: of one that comes
 * later, and of one whose value her script sets, seen by the words that change with it.
 */
export const CONNECT = `<script type="module">
import { defineUiApp } from "/_desk/app-sdk.js";
import { fillRange } from "/_desk/ui.js";
defineUiApp({ mount(ctx) { window.desk.connect(ctx); } });
const fills = new WeakMap();
const fill = () => {
  for (const range of document.querySelectorAll(".desk-range")) {
    if (!fills.has(range)) fills.set(range, fillRange(range));
    fills.get(range)();
  }
};
new MutationObserver(fill).observe(document.body, { childList: true, characterData: true, subtree: true });
fill();
</script>`;

/** Text as HTML shows it. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A `</script>` or `</style>` inside her code would end the element early. */
function inert(code: string, tag: "script" | "style"): string {
  return code.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
}

/** Whether `html` is a whole document rather than a body. */
export function isDocument(html: string): boolean {
  return /^\s*(<!--[\s\S]*?-->\s*)*(<!doctype\b|<html\b)/i.test(html);
}

/**
 * The head lines every page gets: charset, the check (#1937), sheets, the `desk` object and its
 * connection. The check comes before every script, so it hears what goes wrong in any of them.
 */
function headLines(parts: PageParts): string {
  const style = parts.css ? `\n<style>\n${inert(parts.css, "style")}\n</style>` : "";
  return `<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1" />\n${CHECK_SCRIPT}\n${SHEETS}${style}${refusalWords(parts.refusals)}\n${DESK_OBJECT}\n${TOGETHER_SCRIPT}\n${CONNECT}`;
}

/** Her script, after the body, as a module: it runs once the page is parsed. */
function tail(parts: PageParts): string {
  return parts.js ? `\n<script type="module">\n${inert(parts.js, "script")}\n</script>` : "";
}

/** The page's whole file. */
export function pageOf(parts: PageParts): string {
  if (isDocument(parts.html)) return intoDocument(parts);
  const title = escapeHtml(parts.title);
  return `<!doctype html>
<html lang="${escapeHtml(parts.lang)}">
<head>
<title>${title}</title>
${headLines(parts)}
</head>
<body>
${parts.html}${tail(parts)}
</body>
</html>
`;
}

/** A whole document she wrote, with the desk's lines at the top of its head. */
function intoDocument(parts: PageParts): string {
  let html = parts.html;
  const lines = headLines(parts);
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    html = `${html.slice(0, at)}\n${lines}${html.slice(at)}`;
  } else {
    const open = /<html\b[^>]*>/i.exec(html);
    const at = open ? open.index + open[0].length : 0;
    html = `${html.slice(0, at)}\n<head>\n${lines}\n</head>${html.slice(at)}`;
  }
  const end = /<\/body\s*>/i.exec(html);
  const script = tail(parts);
  if (!script) return html;
  return end
    ? `${html.slice(0, end.index)}${script}\n${html.slice(end.index)}`
    : `${html}${script}\n`;
}
