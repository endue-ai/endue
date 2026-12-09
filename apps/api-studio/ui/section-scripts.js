// The Scripts and Tests sections. Scripts are JavaScript run before the request goes (they can
// change it and set variables) and after the response comes (to read it, set variables, log);
// a folder's or collection's scripts run around every request in it. Tests are JavaScript with
// test() and expect(). Snippets insert the common things at the cursor.

import { codeEditor } from "./code-editor.js";
import { button, h, icon, phrase } from "./dom.js";
import { showMenu } from "./menu.js";
import { addSections } from "./view-request.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").Studio} Studio @typedef {import("./app.js").Tab} Tab */

/** Snippets: a message id and the code. */
export const PRE_SNIPPETS = [
  ["snippet.addHeader", 'req.setHeader("X-Request-Id", api.uuid());'],
  ["snippet.setVariable", 'api.set("startedAt", String(Date.now()));'],
  [
    "snippet.hmac",
    'const signature = await api.hmac256(api.get("secret"), JSON.stringify(req.body));\nreq.setHeader("X-Signature", signature);',
  ],
  ["snippet.changeBody", "req.setBody({ ...req.body, sentAt: new Date().toISOString() });"],
  ["snippet.skip", 'if (!api.get("token")) api.skip();'],
  ["snippet.logRequest", "console.log(req.method, req.url, req.headers);"],
];
export const POST_SNIPPETS = [
  ["snippet.keepValue", 'api.set("userId", res.body.id);'],
  ["snippet.keepHeader", 'api.set("etag", res.header("etag"));'],
  ["snippet.keepInEnv", 'api.env.set("token", res.body.access_token);'],
  ["snippet.logResponse", "console.log(res.status, res.time, res.body);"],
];
export const TEST_SNIPPETS = [
  ["snippet.status", 'test("status is 200", () => {\n  expect(res.status).to.equal(200);\n});'],
  [
    "snippet.fast",
    'test("answers within 500 ms", () => {\n  expect(res.time).to.be.below(500);\n});',
  ],
  ["snippet.field", 'test("has an id", () => {\n  expect(res.body).to.have.property("id");\n});'],
  [
    "snippet.list",
    'test("returns items", () => {\n  expect(res.body.data).to.be.an("array").that.is.not.empty;\n});',
  ],
  [
    "snippet.header",
    'test("sends JSON", () => {\n  expect(res.header("content-type")).to.include("application/json");\n});',
  ],
  [
    "snippet.each",
    'test("each user has an email", () => {\n  for (const user of res.body.data) expect(user.email).to.match(/@/);\n});',
  ],
];

/** What the help names of what a script sees. */
const HELP_NAMES = [
  "req",
  "res",
  "api.get/set",
  "api.env.set",
  "api.uuid()",
  "api.sha256()",
  "console.log",
];

/** An editor with a title and a Snippets menu. @param {{ title: string, hint: string, value: string, snippets: string[][], minLines?: number, onChange(v: string): void }} spec */
function block(spec) {
  const ed = codeEditor({
    value: spec.value,
    lang: "js",
    label: spec.title,
    minLines: spec.minLines ?? 9,
    placeholder: spec.snippets[0]?.[1] ?? "",
    onChange: spec.onChange,
  });
  const snippets = button({
    label: t("scripts.snippets"),
    icon: "code",
    kind: "desk-btn-quiet as-snip-btn",
    onClick: (e) =>
      showMenu(
        spec.snippets.map(([label, code]) => ({
          label: t(label ?? ""),
          run: () => {
            const at = ed.area.selectionStart ?? ed.value.length;
            const before = ed.value.slice(0, at);
            const insert = `${before && !before.endsWith("\n") ? "\n" : ""}${code}\n`;
            ed.area.setRangeText(insert, at, ed.area.selectionEnd ?? at, "end");
            ed.redraw();
            spec.onChange(ed.value);
            ed.focus();
          },
        })),
        /** @type {Element} */ (e.currentTarget),
        { width: 260 },
      ),
  });
  return h(
    "div.as-script",
    null,
    h(
      "div.as-script-head",
      null,
      h("strong", null, spec.title),
      h("span.as-hint", null, spec.hint),
      h("span.as-grow"),
      snippets,
    ),
    ed.el,
  );
}

/** @param {Studio} S @param {Tab} tab */
function drawScripts(S, tab) {
  /** @param {"pre" | "post"} which the editor the person typed in (trust.js counts only that one) */
  const changed = (which) => S.app.emit("req", { field: "scripts", which, tab });
  const group = tab.kind === "group";
  return {
    el: h(
      "div.as-section.as-scripts",
      null,
      block({
        title: t("scripts.pre"),
        hint: t(group ? "scripts.pre.group" : "scripts.pre.hint"),
        value: tab.req.scripts.pre,
        snippets: PRE_SNIPPETS,
        onChange: (v) => {
          tab.req.scripts.pre = v;
          changed("pre");
        },
      }),
      block({
        title: t("scripts.post"),
        hint: t(group ? "scripts.post.group" : "scripts.post.hint"),
        value: tab.req.scripts.post,
        snippets: POST_SNIPPETS,
        onChange: (v) => {
          tab.req.scripts.post = v;
          changed("post");
        },
      }),
      h(
        "p.as-help",
        null,
        icon("info", 14),
        h(
          "span",
          null,
          phrase("scripts.help", {
            names: HELP_NAMES.flatMap((name, i) => [i ? ", " : "", h("code", null, name)]),
          }),
        ),
      ),
    ),
  };
}

/** @param {Studio} S @param {Tab} tab */
function drawTests(S, tab) {
  return {
    el: h(
      "div.as-section.as-scripts",
      null,
      block({
        title: t("section.tests"),
        hint: t("scripts.tests.hint"),
        value: tab.req.tests,
        snippets: TEST_SNIPPETS,
        minLines: 16,
        onChange: (v) => {
          tab.req.tests = v;
          S.app.emit("req", { field: "tests", which: "tests", tab });
        },
      }),
    ),
  };
}

addSections([
  {
    id: "scripts",
    label: "section.scripts",
    group: true,
    badge: (tab) => !!(tab.req.scripts.pre.trim() || tab.req.scripts.post.trim()),
    draw: drawScripts,
  },
  {
    id: "tests",
    label: "section.tests",
    badge: (tab) => tab.req.tests.trim() !== "",
    draw: drawTests,
  },
]);
