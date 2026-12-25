// The trial of an app's page before it is installed (ADR 0958), in a real browser: the page as the
// trial opens it (fixture/trial.ts), alone at the top of a tab, on a surface host of its own,
// under the app frames' CSP and sandbox, with no desk around it. The script that plays the desk
// answers the SDK's start in the person's language and theme and an empty store, refuses every
// permission, and the page's report comes on one console line: problems, blank, and the commands
// the page answers by the end of the wait, a late one included.
import { expect, type Page, test } from "@playwright/test";
import { THEME } from "./fixture/trial";

const MARK = "desk.trial ";

interface Report {
  problems: Array<{ kind: string; message: string; where?: string }>;
  blank: boolean;
  answers: string[] | null;
}

/** Open the trial page of `kind` on its own host and wait for its report line. */
async function tried(page: Page, kind: string): Promise<Report> {
  const said: string[] = [];
  const reported = new Promise<string>((resolve) => {
    page.on("console", (message) => {
      const text = message.text();
      said.push(text);
      if (text.startsWith(MARK)) resolve(text.slice(MARK.length));
    });
  });
  // The port this run's server is on, as the page's own requests reach it.
  const port = new URL((await page.request.get("/_desk/tokens.css")).url()).port;
  const app = `local.trial-${kind}`;
  const label = app.replaceAll("-", "--").replaceAll(".", "-");
  await page.goto(`http://desk-trial-1.${label}.localhost:${port}/apps/${app}/index.html`);
  const line = await Promise.race([
    reported,
    new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error(`no report; the page said ${said.join(" | ")}`)), 10_000),
    ),
  ]);
  return JSON.parse(line) as Report;
}

test("a page that reads its store, draws and answers both its commands, one late, passes", async ({
  page,
}) => {
  const report = await tried(page, "good");
  expect(report).toEqual({
    problems: [],
    blank: false,
    answers: ["local.trial-good.add-task", "local.trial-good.count"],
  });
  // The empty store answered, and kept what the page saved while it ran.
  await expect(page.locator("#tasks li")).toHaveText(["first"]);
  // In the person's language and theme, with nothing of the desk's bridge.
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("ko");
  const bg = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--desk-bg").trim(),
  );
  expect(bg).toBe(THEME.variables["--desk-bg"]);
  expect(await page.evaluate(() => "__deskNative" in window)).toBe(false);
  // The sandbox the trial's top page keeps: an opaque origin.
  expect(await page.evaluate(() => window.origin)).toBe("null");
});

test("a page that throws reports the error, where it was", async ({ page }) => {
  const report = await tried(page, "throws");
  expect(report.blank).toBe(false);
  expect(report.problems).toHaveLength(1);
  expect(report.problems[0]).toMatchObject({ kind: "error" });
  expect(report.problems[0]?.message).toContain("Broken on purpose");
});

test("a page that shows nothing is blank; one that only draws on a canvas is not", async ({
  page,
}) => {
  expect(await tried(page, "blank")).toEqual({ problems: [], blank: true, answers: [] });
  expect(await tried(page, "canvas")).toEqual({ problems: [], blank: false, answers: [] });
});

test("a page that does not handle the refusal of what it asked for reports it", async ({
  page,
}) => {
  const report = await tried(page, "refused");
  expect(report.problems).toHaveLength(1);
  expect(report.problems[0]?.message).toContain("You did not allow this app to reach that.");
});

test("a page that never answers the command it declares lists none", async ({ page }) => {
  expect(await tried(page, "missing")).toEqual({ problems: [], blank: false, answers: [] });
});
