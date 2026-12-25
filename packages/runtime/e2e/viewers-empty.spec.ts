// The apps that open files, opened by hand with no file: each says what it opens and offers Open
// file, which has the focus when the window takes the keys and runs the desk's own "Open a file",
// asked on the talk line (ADR 0755).
import { expect, type Page, test } from "@playwright/test";
import { VIEWERS } from "./fixture/viewers";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const run = (page: Page, id: string, args?: unknown) =>
  page.evaluate(
    ([id, args]) => window.__shell.desk.runtime.commands.run(id as string, args),
    [id, args],
  );
const iframe = (page: Page, app: string) =>
  page.locator(`.desk-surface[data-surface="${app}"] iframe`);
const frame = (page: Page, app: string) => iframe(page, app).contentFrame();

/** Open `app` by hand and give its window the keys, as the window manager does on the desk. */
async function open(page: Page, app: string) {
  await run(page, "desk.apps.open", { app });
  const button = frame(page, app).getByRole("button", { name: "Open file…" });
  await expect(button).toBeVisible();
  await iframe(page, app).focus();
  await expect(button).toBeFocused();
  return button;
}

test.beforeEach(async ({ page }) => {
  await openShell(page, "?files=1&viewers=1&lang=en");
  await page.evaluate(() => window.__shell.desk.runtime.apps?.ready);
});

for (const app of VIEWERS)
  test(`${app} opened by hand offers Open file`, async ({ page }, info) => {
    const button = await open(page, app);
    await expect(frame(page, app).locator("#empty")).toHaveCSS("opacity", "1");
    for (const scheme of ["light", "dark"])
      for (const [w, h] of [
        [962, 680],
        [362, 300],
      ] as const) {
        await page.evaluate(
          ([app, scheme, w, h]) => {
            window.__shell.desk.runtime.settings.set("desk.theme.scheme", scheme);
            return window.__shell.wm.place(app, { x: 200, y: 120, w, h });
          },
          [app, scheme, w, h] as const,
        );
        // The page is the window less its border.
        const html = frame(page, app).locator("html");
        await expect.poll(() => html.evaluate(() => innerWidth)).toBe(w - 2);
        // All of it is in the page, at the size of a window made small too.
        await expect(button).toBeInViewport({ ratio: 1 });
        await expect(frame(page, app).locator("#empty .desk-empty-title")).toBeInViewport({
          ratio: 1,
        });
        await iframe(page, app).screenshot({
          path: info.outputPath(`${app}-${scheme}-${w}.png`),
        });
      }
  });

test("Open file opens the file the person picks, in the window it was pressed in", async ({
  page,
}) => {
  await open(page, "endue.images");
  const images = frame(page, "endue.images");
  await page.keyboard.press("Enter");
  await expect(page.locator("#composer-input")).toBeFocused();
  await expect(page.locator(".composer-heading")).toBeVisible();
  await expect(page.locator('[data-surface="desk.palette"]')).toBeHidden();
  await page.keyboard.type("~/Documents/photo.jpg");
  await page.keyboard.press("Enter");
  await expect(images.locator("#name")).toHaveText("photo.jpg");
  await expect(images.locator("#empty")).toBeHidden();
  await expect(page.locator('section.surface[data-surface^="endue.images"]')).toHaveCount(1);

  await run(page, "desk.buffers.close", { id: "file:~/Documents/photo.jpg" });
  await expect(images.locator("#empty")).toBeVisible();
  await iframe(page, "endue.images").focus();
  await expect(images.locator("#open-file")).toBeFocused();
});
