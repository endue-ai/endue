// A larger app handed to a coding agent (#2025, ADR 0952), on the shell page with ?build=1
// (fixture/build.ts): her question names the agent, the cost and the retries and shows the whole
// prompt; a build tells the person which agent and where, with Stop and Open folder; one that
// passes waits for Install, which saves it as hers; one that failed says so plainly, installs
// nothing, and offers Try again from here and Discard. Also in Korean, with a long name. Where the
// desk can open its page (ADR 0958), the spec opens it as the shell would, alone in a tab at the
// size asked, and the Install card shows the picture of its first screen.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

test.use({ viewport: { width: 1280, height: 860 } });

/** Where the PR's frames go, when asked: `BUILD_SHOTS=<dir>`, each in the light scheme and the dark. */
const SHOTS = process.env.BUILD_SHOTS;
async function shot(
  page: Page,
  name: string,
  clip?: string,
  schemes = ["light", "dark"],
): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of schemes) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    // A notice comes in on the desk's clock, which the page moves by hand.
    await page.evaluate(() => window.__shell.step(600));
    const path = join(SHOTS, `${name}-${scheme}.png`);
    if (clip) await page.locator(clip).screenshot({ path });
    else await page.screenshot({ path });
  }
}

const PROMPT = [
  "Build a weather app for Seoul.",
  "Show today's temperature, the sky and the next seven days.",
  "Use api.weather.test for the forecast; refresh every hour.",
].join("\n");
const ASK = { name: "Weather", summary: "A weather app for Seoul.", prompt: PROMPT };
const PAGE = [
  { path: "make.json", text: JSON.stringify({ description: "Today's weather in Seoul." }) },
  { path: "index.html", text: "<main><h1 id=sky>Sunny</h1></main>" },
  { path: "script.js", text: "document.getElementById('sky').textContent = 'Sunny, 3°C';" },
];

const status = (page: Page) => page.locator("footer.desk-status");
const action = (page: Page, label: string) =>
  status(page).locator(".desk-status-action", { hasText: label });

/** Eris's build tool runs, as her call does once the person said yes. */
const build = (page: Page, args: object) =>
  page.evaluate(
    (args) => window.__shell.desk.runtime.commands.run("desk.eris.app.build", args),
    args,
  );
const end = (page: Page, app: string, read: object) =>
  page.evaluate(([app, read]) => window.__shell.build?.end(app, read as never), [
    app,
    read,
  ] as const);
const calls = (page: Page, method: string) =>
  page.evaluate(
    (method) => window.__shell.stub.calls.filter((c) => c.method === method).map((c) => c.params),
    method,
  );

test("her question names the agent, the cost and the retries, and shows the whole prompt", async ({
  page,
}) => {
  await openShell(page, "?lang=en&local-agents=1&build=1");
  // The person is at the desk: a key was pressed (ADR 0500).
  await page.keyboard.press("Shift");
  const text = JSON.stringify({ agent: "codex", ...ASK });
  await page.evaluate(
    (text) =>
      window.__shell.stub.emit({
        event: "perm.approval",
        data: {
          approvalId: "b-1",
          caller: "agent:eris",
          action: "cmd.invoke",
          target: "desk.eris.app.build",
          preview: { kind: "args", text },
        },
      } as never),
    text,
  );
  const ask = page.locator(".talk-ask");
  await expect(ask.locator(".talk-ask-line")).toContainText(
    "May I hand Weather to Codex to build in a folder of its own (it uses your Codex usage, may take a while, and may try again up to twice): A weather app for Seoul?",
  );
  await expect(ask.locator(".talk-ask-whole")).toHaveText(PROMPT);
  await expect(ask).toBeInViewport({ ratio: 1 });
  await shot(page, "ask", ".talk-ask");
});

test("a build says which agent and where; Install saves what passed as hers", async ({ page }) => {
  await openShell(page, "?lang=en&local-agents=1&build=1");
  const started = await build(page, ASK);
  expect(started).toMatchObject({ app: "local.weather", agent: "Codex", building: true });
  await expect(status(page)).toContainText("Codex is building Weather");
  await expect(action(page, "Stop")).toBeVisible();
  await expect(action(page, "Open folder")).toBeVisible();
  await shot(page, "started", "footer.desk-status");
  const [params] = await calls(page, "app.build");
  expect(params).toMatchObject({ app: "local.weather", agent: "codex" });
  expect(await calls(page, "app.save")).toEqual([]);

  await end(page, "local.weather", { state: "done", files: PAGE });
  await expect(status(page)).toContainText("Weather is ready to install");
  await expect(status(page)).toContainText("Nothing is installed until you press Install.");
  await shot(page, "ready", "footer.desk-status");
  await action(page, "Install").click();
  await expect(status(page)).toContainText("Eris made the app Weather.");
  const [saved] = await calls(page, "app.save");
  expect(saved).toMatchObject({
    manifest: { id: "local.weather", name: "Weather", description: "Today's weather in Seoul." },
  });
  expect(await calls(page, "app.build.drop")).toHaveLength(1);
});

/**
 * Open the page of the oldest trial waiting as the shell does: alone in a tab of its own host, at
 * the size asked, under the app frames' CSP and the top page's sandbox; hand back its report line
 * and a PNG of what it drew.
 */
async function openTrial(page: Page, context: BrowserContext): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__shell.build?.waiting().length)).toBe(1);
  const params = await page.evaluate(() => window.__shell.build?.waiting()[0]);
  if (!params) throw new Error("no trial waiting");
  const port = new URL(page.url()).port;
  const csp = (await page.request.get("/apps/local.trial-good/index.html")).headers()[
    "content-security-policy"
  ];
  const host = `http://desk-trial-1.${params.app.replaceAll("-", "--").replaceAll(".", "-")}.localhost:${port}`;
  const tab = await context.newPage();
  await tab.setViewportSize({ width: params.width, height: params.height });
  const text = params.files.find((f) => f.path === params.entry)?.text ?? "";
  // Every file of its host comes through here, the page from the trial's files and the desk's own
  // from this server, as the app scheme serves both from one place.
  await tab.route(`${host}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    // By the server's own address: the browser knows every *.localhost, a computer's resolver may not.
    if (pathname !== "/index.html")
      return route.fulfill({
        response: await route.fetch({ url: new URL(pathname + search, page.url()).href }),
      });
    const headers = { "content-type": "text/html", "content-security-policy": csp ?? "" };
    return route.fulfill({ body: text, headers });
  });
  const line = new Promise<string>((resolve) =>
    tab.on("console", (m) => m.text().startsWith("desk.trial ") && resolve(m.text().slice(11))),
  );
  await tab.goto(`${host}/index.html`);
  const report = JSON.parse(await line);
  const image = (await tab.screenshot({ type: "png" })).toString("base64");
  await tab.close();
  const result = { app: params.app, report, image, width: params.width, height: params.height };
  await page.evaluate((r) => window.__shell.build?.tried(r as never), result);
}

for (const scheme of ["light", "dark"])
  test(`a page the desk opened is offered with the picture of its first screen, ${scheme}`, async ({
    page,
    context,
  }) => {
    await openShell(page, "?lang=en&local-agents=1&build=1");
    // The picture is taken in the theme the person uses.
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await page.evaluate(() => window.__shell.build?.trials());
    await build(page, ASK);
    await end(page, "local.weather", { state: "done", files: PAGE });
    await expect.poll(() => page.evaluate(() => window.__shell.build?.waiting().length)).toBe(1);
    const tried = await page.evaluate(
      () => window.__shell.build?.waiting()[0]?.files[0]?.text ?? "",
    );
    expect(tried).toContain(`"scheme":"${scheme}"`);
    await openTrial(page, context);
    await expect(status(page)).toContainText("Weather is ready to install");
    await expect(status(page)).not.toContainText("could not be opened");
    const picture = page.locator("figure.desk-status-picture img");
    await expect(picture).toBeVisible();
    await expect(picture).toHaveAttribute(
      "alt",
      "The first screen of Weather, as the desk opened it before you install it",
    );
    // It is the page as it drew itself: its own words, in the desk's sheets.
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480);
    // Beside the card, inside the window, and not over the card's buttons.
    const placed = async () => {
      const card = await status(page).boundingBox();
      const shown = await picture.boundingBox();
      const view = page.viewportSize();
      if (!card || !shown || !view) throw new Error("no boxes");
      // Under the middle of the card it belongs to.
      expect(Math.abs(shown.x + shown.width / 2 - (card.x + card.width / 2))).toBeLessThan(2);
      const apart = shown.y >= card.y + card.height || shown.y + shown.height <= card.y;
      expect(apart, "the picture does not cover the card").toBe(true);
      expect(shown.y).toBeGreaterThanOrEqual(0);
      expect(shown.x).toBeGreaterThanOrEqual(0);
      expect(shown.y + shown.height).toBeLessThanOrEqual(view.height);
      expect(shown.x + shown.width).toBeLessThanOrEqual(view.width);
    };
    await placed();
    await shot(page, "ready-picture", undefined, [scheme]);
    await action(page, "Install").click();
    await expect(page.locator("figure.desk-status-picture")).toBeHidden();
    const [saved] = await calls(page, "app.save");
    expect(JSON.stringify(saved)).not.toContain("desk.trial ");
  });

test("a failed build says so, installs nothing, and Discard takes its folder", async ({ page }) => {
  await openShell(page, "?lang=en&local-agents=1&build=1");
  await build(page, { ...ASK, agent: "claude" });
  await expect(status(page)).toContainText("Claude Code is building Weather");
  await end(page, "local.weather", { state: "failed", files: [], error: "Usage limit reached" });
  await expect(status(page)).toContainText(
    "Claude Code stopped with an error while building Weather",
  );
  await expect(action(page, "Try again from here")).toBeVisible();
  await shot(page, "failed", "footer.desk-status");
  await action(page, "Discard").click();
  await expect(status(page)).toContainText("The build of Weather was discarded.");
  expect(await calls(page, "app.save")).toEqual([]);
  expect(await calls(page, "app.build.drop")).toHaveLength(1);
});

test("in Korean, with a long name, the start card keeps its buttons in view", async ({ page }) => {
  await openShell(page, "?lang=ko&local-agents=1&build=1");
  const name = "서울과 수도권의 날씨를 시간마다 보여 주는 커다란 앱";
  await build(page, { ...ASK, name });
  await expect(status(page)).toContainText(`Codex이(가) ${name}을(를) 만드는 중이에요`);
  await expect(action(page, "멈추기")).toBeInViewport();
  await expect(action(page, "폴더 열기")).toBeInViewport();
  await shot(page, "started-ko", "footer.desk-status");
});
