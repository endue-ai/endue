// The trial of an app's page before it is installed (ADR 0958), on the CEF desk: app.trial opens
// the page in the shell's own off-screen browser, where the person never sees it, under the app
// frames' CSP and with no bridge, and answers the page's report and a picture of its first screen
// at the size asked, which the desk keeps in its data folder. The pages are made as Eris makes
// them (page.ts) and opened as the trial opens them (trial.ts). The spec asks the core as the
// runtime does, through the `bridge_call` command, caller `desk`.
import { existsSync, readFileSync } from "node:fs";
import { expect } from "@wdio/globals";
import { pageOf } from "../../packages/runtime/src/eris-make/page.ts";
import { trialPage } from "../../packages/runtime/src/eris-make/trial.ts";
import { shellCommand } from "../support/compositor";
import { appData, shellReady } from "../support/desk";

interface Report {
  problems: Array<{ kind: string; message: string }>;
  blank: boolean;
  answers: string[] | null;
}
interface Tried {
  report?: Report;
  unloaded?: string;
  image?: string;
  width: number;
  height: number;
  picture?: string;
}
type Answer = { ok?: boolean; result?: Tried; error?: { code: string; message: string } };

/** The page `app` would have with `html` and `js`, as the trial opens it. */
function trial(app: string, html: string, js = ""): string {
  const page = pageOf({ title: app, lang: "en", html, ...(js ? { js } : {}) });
  return trialPage(page, { app, language: "en" });
}

/** app.trial of `app`'s page at 480 × 360. */
async function tried(app: string, text: string): Promise<Tried> {
  const params = {
    app,
    entry: "index.html",
    files: [{ path: "index.html", text }],
    width: 480,
    height: 360,
    scope: { permission: "app:manage" },
  };
  const request = { id: 1, method: "app.trial", params };
  const answer = await shellCommand<Answer>("bridge_call", { request });
  if (!answer.result) throw new Error(`app.trial: ${answer.error?.message ?? "no answer"}`);
  return answer.result;
}

/** The PNG's width and height, from its header. */
function pngSize(base64: string): [number, number] {
  const bytes = Buffer.from(base64, "base64");
  expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe("the trial of an app's page before it is installed", () => {
  before(async () => {
    await shellReady();
  });

  it("opens a page that draws and answers its commands, with no bridge, and keeps its picture", async () => {
    const html = '<h1>Tasks</h1><ul id="tasks"></ul><button class="desk-btn">Add</button>';
    // It throws if the desk's bridge reached it: the report would say so.
    const js = `
if (typeof globalThis.__deskNative !== "undefined") throw new Error("the bridge reached the page");
const kept = await desk.load("tasks", ["Call home"]);
document.getElementById("tasks").replaceChildren(...kept.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
desk.on("add-task", () => 1);
`;
    const result = await tried("local.e2e-trial-good", trial("local.e2e-trial-good", html, js));
    expect(result.report).toEqual({
      problems: [],
      blank: false,
      answers: ["local.e2e-trial-good.add-task"],
    });
    expect(result.unloaded).toBeUndefined();
    expect([result.width, result.height]).toEqual([480, 360]);
    expect(pngSize(result.image ?? "")).toEqual([480, 360]);
    // The desk keeps the picture in its data folder, the same bytes.
    const picture = result.picture ?? "";
    expect(picture.startsWith(appData())).toBe(true);
    expect(existsSync(picture)).toBe(true);
    expect(readFileSync(picture).toString("base64")).toBe(result.image);
  });

  it("reports a page that throws, and one that shows nothing, whose picture is plainer", async () => {
    const thrown = await tried(
      "local.e2e-trial-throws",
      trial("local.e2e-trial-throws", "<p>Hello</p>", 'throw new Error("Broken on purpose");'),
    );
    expect(thrown.report?.problems).toHaveLength(1);
    expect(thrown.report?.problems[0]?.message).toContain("Broken on purpose");

    const blank = await tried(
      "local.e2e-trial-blank",
      trial("local.e2e-trial-blank", "<div></div>"),
    );
    expect(blank.report).toEqual({ problems: [], blank: true, answers: [] });
    const drawn = await tried(
      "local.e2e-trial-drawn",
      trial("local.e2e-trial-drawn", "<h1>Weather</h1><p>Seoul, 3 °C and clear.</p>"),
    );
    expect(drawn.report?.blank).toBe(false);
    // A page of one colour compresses to less than one with words on it.
    expect(Buffer.from(blank.image ?? "", "base64").length).toBeLessThan(
      Buffer.from(drawn.image ?? "", "base64").length,
    );
  });

  it("keeps a page from reaching the network: its policy refuses it, and the report says so", async () => {
    const result = await tried(
      "local.e2e-trial-net",
      trial("local.e2e-trial-net", '<p>Hi</p><img src="https://example.com/a.png" alt="">'),
    );
    expect(result.report?.problems.map((p) => p.kind)).toContain("refused");
  });
});
