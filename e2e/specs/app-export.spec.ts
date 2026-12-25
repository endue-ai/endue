// The export of an app made on the desk (ADR 0961), on the CEF desk: `endue app export` asks the
// runtime's desk.apps.export, which tries the page in the shell's off-screen browser with an empty
// store and packs the app's own files under the publishing id. The app keeps a colour and paints
// its page with it: the person's own window shows the colour they gave it, while the picture of
// the export's trial shows the empty store's, so the picture is never taken from a window of the
// person's and holds nothing they keep. The app is saved as Eris saves hers (model.ts), through
// the `bridge_call` command, caller `desk`; the rest goes through the CLI, as a developer does.

import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@wdio/globals";
import { appOf, readMake } from "../../packages/runtime/src/eris-make/model.ts";
import { desk, deskOk } from "../support/cli";
import { shellCommand } from "../support/compositor";
import { inFrame, shellReady } from "../support/desk";
import { decodePng, pixel } from "../support/pixels";

const APP = "local.e2e-export";
const ID = "acme.e2e-export";
const KEPT = "rgb(200, 0, 0)";
const EMPTY = "rgb(0, 128, 0)";

type Answer = { ok?: boolean; result?: unknown; error?: { code: string; message: string } };

/** The app: a swatch the size of its page in the colour it keeps, with a word over it. */
function made() {
  const make = readMake({
    name: "Swatch",
    html: '<div id="swatch" style="position:fixed;inset:0"></div><p style="position:relative">Swatch</p>',
    js: `
const paint = (color) => { document.getElementById("swatch").style.background = color; };
desk.on("paint", async ({ color }) => { await desk.save("color", color); paint(color); return color; });
paint(await desk.load("color", ${JSON.stringify(EMPTY)}));
`,
    commands: [
      {
        name: "paint",
        title: "Paint the swatch",
        args: { type: "object", properties: { color: { type: "string" } } },
      },
    ],
  });
  return appOf(make, APP, "en", { width: 480, height: 360, icon: "tasks" });
}

async function save(): Promise<void> {
  const params = { ...made(), scope: { permission: "app:manage" } };
  const request = { id: 1, method: "app.save", params };
  const answer = await shellCommand<Answer>("bridge_call", { request });
  if (!answer.result) throw new Error(`app.save: ${answer.error?.message ?? "no answer"}`);
}

/** The swatch's colour in the person's own window of the app. */
function shown(): Promise<string> {
  return inFrame(APP, () =>
    browser.execute(
      () => getComputedStyle(document.getElementById("swatch") as Element).backgroundColor,
    ),
  );
}

describe("the export of an app made on the desk", () => {
  let folder = "";
  before(async () => {
    await shellReady();
    folder = mkdtempSync(join(tmpdir(), "desk-export-"));
  });
  after(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it("packs the app's own files after its trial, whose picture is the empty store's and not the person's window", async () => {
    await save();
    deskOk(["cmd", "run", "desk.apps.open", "--args", JSON.stringify({ app: APP })]);
    deskOk(["cmd", "run", `${APP}.paint`, "--args", JSON.stringify({ color: KEPT })]);
    await browser.waitUntil(async () => (await shown()) === KEPT, {
      timeout: 15_000,
      timeoutMsg: "the person's window does not show the colour they gave it",
    });

    const file = join(folder, "swatch.desk-app");
    const run = desk(["--json", "app", "export", APP, ID, file]);
    expect(run.status).toBe(0);
    const answer = JSON.parse(run.stdout) as {
      ok: boolean;
      id: string;
      sha256: string;
      private: unknown[];
      picture: string;
    };
    expect(answer).toMatchObject({ ok: true, id: ID, private: [] });

    // The bundle is the app's own files under the publishing id, with the sha256 said.
    const bytes = readFileSync(file);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(answer.sha256);
    const bundle = JSON.parse(bytes.toString("utf8"));
    expect(bundle.format).toBe("desk-app/1");
    expect(bundle.manifest.id).toBe(ID);
    expect(bundle.manifest.contributes.commands[0].id).toBe(`${ID}.paint`);
    expect(Object.keys(bundle.files)).not.toContain("app.json");
    expect(bytes.toString("utf8")).not.toContain(KEPT);

    // The picture of the trial: the empty store's green, never the person's red.
    const image = decodePng(readFileSync(answer.picture));
    expect([image.width, image.height]).toEqual([480, 360]);
    const [red, green] = pixel(image, 240, 180) ?? [];
    expect(green).toBeGreaterThan(100);
    expect(red).toBeLessThan(40);
    // The person's window is as it was.
    expect(await shown()).toBe(KEPT);
  });

  it("refuses a publishing id inside the desk's own names, and writes nothing", async () => {
    const file = join(folder, "refused.desk-app");
    const run = desk(["app", "export", APP, "desk.swatch", file]);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("desk.");
    expect(() => readFileSync(file)).toThrow();
  });
});
