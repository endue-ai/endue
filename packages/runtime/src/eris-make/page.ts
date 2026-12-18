/**
 * The page of an app Eris makes (ADR 0807), as one HTML file. A body she writes is wrapped in the
 * desk's page: the design tokens and the base sheet, then a small `desk` object every script of the
 * page can use, which connects the page to the desk with the app SDK. `desk.load(key, fallback)` and
 * `desk.save(key, value)` keep the app's data in its own store (store.get and store.set), so it is
 * there after a restart; `desk.ready` resolves to the SDK's context. A whole document she writes
 * keeps its own head and body, and gets the same lines at the top of its head. App pages have no
 * network (the scheme's CSP), so nothing she writes reaches out. Pure.
 */

/** The parts of a page: what she wrote, and the app's title and language. */
export interface PageParts {
  title: string;
  lang: string;
  html: string;
  css?: string;
  js?: string;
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
  const key = (name) => String(name).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 64) || "data";
  return {
    ready,
    connect: (ctx) => given(ctx),
    async load(name, fallback) {
      const ctx = await ready;
      const { value } = await ctx.bridge.call("store.get", { key: key(name) });
      return value === undefined ? fallback : value;
    },
    async save(name, value) {
      const ctx = await ready;
      await ctx.bridge.call("store.set", { key: key(name), value });
    },
  };
})();
</script>`;

/** The module that connects the page to the desk, as every UI app does. */
export const CONNECT = `<script type="module">
import { defineUiApp } from "/_desk/app-sdk.js";
defineUiApp({ mount(ctx) { window.desk.connect(ctx); } });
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

/** The head lines every page gets: charset, sheets, the `desk` object and its connection. */
function headLines(parts: PageParts): string {
  const style = parts.css ? `\n<style>\n${inert(parts.css, "style")}\n</style>` : "";
  return `<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1" />\n${SHEETS}${style}\n${DESK_OBJECT}\n${CONNECT}`;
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
