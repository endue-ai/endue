// The trial of an app's page before it is installed (ADR 0958): the page as the trial opens it has
// the script that plays the desk and the trial's check at the top of its head, in place of the
// desk's own check; the trial refuses a page that shows nothing, one with an uncaught error or
// rejection or a refusal of its security policy, one that did not load or report in time, and one
// that does not answer a command its manifest declares; a refused page's reasons end with how the
// trial opens pages; and where the desk cannot open a page, nothing is refused for it.
import type { AppManifest, AppTrialResult } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { CHECK_SCRIPT } from "./check-page";
import { appOf, readMake } from "./model";
import {
  declaredCommands,
  frameTheme,
  problemWords,
  REPORT_MARK,
  TRIAL_NOTE,
  TRIAL_SETTLE_MS,
  trialPage,
  trialScript,
  tryPage,
  verdictOf,
} from "./trial";

const SETUP = { app: "local.todo", language: "ko" };
const PNG = "iVBORw0KGgo=";

function todo(commands = [{ name: "add-task", title: "Add a task" }]) {
  const made = readMake({ name: "Todo", html: "<ul id=tasks></ul>", js: "1", commands });
  return appOf(made, "local.todo", "ko", { width: 480, height: 560, icon: "tasks" });
}

const result = (over: Partial<AppTrialResult> = {}): AppTrialResult => ({
  app: "local.todo",
  report: { problems: [], blank: false, answers: ["local.todo.add-task"] },
  image: PNG,
  width: 480,
  height: 560,
  picture: "/data/builds/.pictures/local.todo.png",
  ...over,
});

/** A core that answers app.trial with `answer`, and keeps what it was asked. */
function core(answer: (params: Record<string, unknown>) => Promise<unknown>) {
  const asked: Array<Record<string, unknown>> = [];
  return {
    asked,
    call: (method: string, params: Record<string, unknown>) => {
      if (method !== "app.trial") return Promise.reject(new Error(`unexpected ${method}`));
      asked.push(params);
      return answer(params);
    },
  } as never as { asked: Array<Record<string, unknown>>; call: never };
}

describe("the page as the trial opens it", () => {
  it("has the desk's part and the trial's check first in its head, and not the desk's own check", () => {
    const page = todo().files[0]?.text ?? "";
    expect(page).toContain(CHECK_SCRIPT);
    const tried = trialPage(page, SETUP);
    expect(tried).not.toContain(CHECK_SCRIPT);
    const head = tried.indexOf("<head>");
    const script = tried.indexOf(trialScript(SETUP));
    const check = tried.indexOf(`}, ${TRIAL_SETTLE_MS}));`);
    expect(head).toBeGreaterThan(-1);
    expect(script).toBeGreaterThan(head);
    expect(check).toBeGreaterThan(script);
    expect(tried.indexOf('<meta charset="utf-8" />')).toBeLessThan(script);
    expect(tried).toContain('trial: true }, "*");');
    // Her own scripts come after it all: the desk object, the connection, her module.
    expect(tried.indexOf("window.desk = ")).toBeGreaterThan(check);
  });

  it("goes first in a page with no head, and in one with no html either", () => {
    const bare = trialPage("<html lang=ko><body><p>hi</p></body></html>", SETUP);
    expect(bare).toMatch(/^<html lang=ko>\n<head>\n<meta charset="utf-8" \/>\n<script>/);
    expect(bare.endsWith("<body><p>hi</p></body></html>")).toBe(true);
    expect(trialPage("<p>hi</p>", SETUP)).toMatch(
      /^<meta charset="utf-8" \/>\n<script>[\s\S]*<p>hi<\/p>$/,
    );
  });

  it("plays the desk for its app, in the person's language and theme, with nothing to end it early", () => {
    const theme = frameTheme({
      scheme: "light",
      contrast: "high",
      reducedMotion: true,
      variables: { "--desk-bg": "#fff" },
      fonts: [],
      themes: [],
      tokens: {},
      fixes: [],
    });
    expect(theme).toEqual({
      scheme: "light",
      contrast: "high",
      reducedMotion: true,
      variables: { "--desk-bg": "#fff" },
      fonts: [],
    });
    const script = trialScript({
      app: "local.a</script>",
      language: "ko",
      ...(theme ? { theme } : {}),
    });
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script).toContain('"local.a\\u003c/script>"');
    expect(script).toContain('"--desk-bg":"#fff"');
    expect(script).toContain(JSON.stringify(REPORT_MARK));
    expect(frameTheme(undefined)).toBeUndefined();
  });
});

describe("what the trial refuses a page for", () => {
  const declared = ["local.todo.add-task"];

  it("refuses nothing in a page that drew, threw nothing and answered what it declares", () => {
    expect(verdictOf(result(), declared)).toEqual({
      reasons: [],
      check: { problems: [], blank: false },
      answers: ["local.todo.add-task"],
    });
  });

  it("refuses a page that shows nothing, and says each problem as a sentence for the agent", () => {
    const report = {
      blank: true,
      problems: [
        { kind: "error", message: "x is not defined", where: "index.html:12" },
        { kind: "rejection", message: "You did not allow this app to reach that." },
        { kind: "refused", message: "https://cdn.test/a.js (script-src-elem)" },
        { kind: "odd", message: "dropped" },
      ],
      answers: declared,
    };
    const { reasons } = verdictOf(result({ report }), declared);
    expect(reasons).toEqual([
      "The page showed nothing when the desk opened it: no text, no control and nothing drawn.",
      "An error was not caught: x is not defined (index.html:12).",
      "A promise was rejected and nothing handled it: You did not allow this app to reach that..",
      "The page's security policy refused https://cdn.test/a.js (script-src-elem): an app page loads only its own files and the desk's.",
    ]);
    expect(problemWords({ kind: "error", message: "오류" })).toBe("An error was not caught: 오류.");
  });

  it("refuses a command declared and not answered by the end, and reads no answers it was not given", () => {
    const two = ["local.todo.add-task", "local.todo.count"];
    const late = verdictOf(result(), two);
    expect(late.reasons).toEqual([
      "The app declares the command local.todo.count, but its page did not answer it with desk.on by the end of the trial.",
    ]);
    // A page with no desk object (one the SDK connects itself) is not read for its commands.
    const report = { problems: [], blank: false, answers: null };
    expect(verdictOf(result({ report }), two)).toMatchObject({ reasons: [], answers: null });
    // What it answers beyond what it declares is its own business.
    const extra = { problems: [], blank: false, answers: [...two, "local.todo.more", 7] };
    expect(verdictOf(result({ report: extra }), two).reasons).toEqual([]);
  });

  it("refuses a page that did not load, did not report in ten seconds, or reported nonsense", () => {
    const { report: _, ...silent } = result();
    expect(verdictOf({ ...silent, unloaded: "ERR_FAILED (-2)" }, declared).reasons).toEqual([
      "The page did not load: ERR_FAILED (-2).",
    ]);
    expect(verdictOf(silent, declared).reasons).toEqual([
      "The page did not finish loading and report within 10 seconds.",
    ]);
    const odd = result({ report: { problems: "none", blank: false } });
    expect(verdictOf(odd, declared).reasons).toEqual(["The page's report could not be read."]);
  });
});

describe("trying an app's page", () => {
  it("opens its page made for the trial at the size it declares, its other files as they are", async () => {
    const saved = todo();
    saved.files.push({ path: "notes.txt", text: "kept" });
    const c = core(() => Promise.resolve(result()));
    const tried = await tryPage(c, saved, { language: "ko" });
    expect(tried).toEqual({
      opened: true,
      ok: true,
      reasons: [],
      check: { problems: [], blank: false },
      answers: ["local.todo.add-task"],
      picture: {
        src: `data:image/png;base64,${PNG}`,
        width: 480,
        height: 560,
        path: "/data/builds/.pictures/local.todo.png",
      },
    });
    const [params] = c.asked;
    expect(params).toMatchObject({
      app: "local.todo",
      entry: "index.html",
      width: 480,
      height: 560,
      scope: { permission: "app:manage" },
    });
    const files = params?.files as Array<{ path: string; text: string }>;
    expect(files[0]?.text).toContain(trialScript({ app: "local.todo", language: "ko" }));
    expect(files[1]).toEqual({ path: "notes.txt", text: "kept" });
  });

  it("keeps the size within what the desk opens, and takes the usual one when none is declared", async () => {
    const c = core(() => Promise.resolve(result()));
    const manifest = (size?: { width: number; height: number }): AppManifest =>
      ({
        id: "local.todo",
        name: "Todo",
        version: "0.1.0",
        entry: "ui/index.html",
        surfaces: size ? [{ id: "panel", window: { size } }] : [],
      }) as AppManifest;
    const files = [{ path: "ui/index.html", text: "<p>x</p>" }];
    await tryPage(
      c,
      { manifest: manifest({ width: 40, height: 9000 }), files },
      { language: "en" },
    );
    await tryPage(c, { manifest: manifest(), files }, { language: "en" });
    expect(c.asked.map(({ width, height, entry }) => [width, height, entry])).toEqual([
      [160, 2000, "ui/index.html"],
      [480, 560, "ui/index.html"],
    ]);
  });

  it("gives a refused page's reasons with how the trial opens pages last, and no picture it did not paint", async () => {
    const report = {
      problems: [{ kind: "rejection", message: "refused" }],
      blank: false,
      answers: [],
    };
    const { image: _, ...unpainted } = result({ report });
    const tried = await tryPage(
      core(() => Promise.resolve(unpainted)),
      todo(),
      { language: "en" },
    );
    expect(tried.ok).toBe(false);
    expect(tried.picture).toBeUndefined();
    expect(tried.reasons.at(-1)).toBe(TRIAL_NOTE);
    expect(tried.reasons).toHaveLength(3);
    expect(TRIAL_NOTE).toMatch(/empty store, every permission refused/);
    expect(TRIAL_NOTE).toMatch(/handle a refusal on purpose/);
  });

  it("refuses nothing where the desk cannot open a page, and says why it was not opened", async () => {
    const unsupported = Object.assign(new Error("no shell"), { code: "unsupported" });
    const none = await tryPage(
      core(() => Promise.reject(unsupported)),
      todo(),
      { language: "en" },
    );
    expect(none).toEqual({
      opened: false,
      ok: true,
      reasons: [],
      why: "this desk cannot open a page where the person does not see it, so it was checked by its files alone",
    });
    const broken = await tryPage(
      core(() => Promise.reject(new Error("the browser did not open"))),
      todo(),
      {
        language: "en",
      },
    );
    expect(broken).toMatchObject({ opened: false, ok: true });
    expect(broken.why).toContain("the browser did not open");
  });

  it("reads the commands a manifest declares by their full ids", () => {
    expect(declaredCommands(todo().manifest)).toEqual(["local.todo.add-task"]);
    expect(declaredCommands({ id: "local.x", name: "X", version: "0.1.0" } as AppManifest)).toEqual(
      [],
    );
  });
});
