import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

// Dialogs, sheets, banners and toasts (ADR 0956) as only a browser shows them: what is behind a dialog
// is out of reach, the focus stays in it and comes back, what is long scrolls between its head and its
// foot, a toast is in reach over a dialog and outlives it, and a sheet has the list's place in a
// narrow page.
const guide = readFileSync(new URL("../../../docs/design/overlays.md", import.meta.url), "utf8");
const MARKUP = [...guide.matchAll(/^```html\n([\s\S]*?)^```/gm)].map((m) => m[1]).join("\n");

/** A page of the kit's sheets with `body`, after `script` has run with the kit's functions. */
async function open(page: Page, body: string, script = ""): Promise<void> {
  await page.route("**/overlays-kit.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><meta charset="utf-8" /><title>Overlays</title>
        <link rel="stylesheet" href="/_desk/tokens.css" />
        <link rel="stylesheet" href="/_desk/base.css" />
        <body style="margin: 0">${body}
        <script type="module">
          import { confirmDialog, openDialog, toast } from "/_desk/ui.js";
          const $ = (selector) => document.querySelector(selector);
          ${script}
          document.body.dataset.ready = "";
        </script></body></html>`,
    }),
  );
  await page.goto("/overlays-kit.html");
  await expect(page.locator("body[data-ready]")).toBeAttached();
}
/** Where things are once they have come in: nothing moves for a person who asked for that. */
test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "reduce" }));

const boxOf = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not in sight`);
  return box;
};
const DELETE = `
  $("#delete").addEventListener("click", async () => {
    $("#said").textContent = await confirmDialog({
      title: "Delete 12 notes?", body: "They do not go to the bin.", action: "Delete 12 notes", danger: true,
    });
  });
  $("#behind").addEventListener("click", () => { $("#said").textContent = "behind"; });`;
const PAGE = `<button class="desk-btn" id="delete">Delete</button>
  <button class="desk-btn" id="behind">Behind</button><output id="said"></output>`;

test("the guide's parts hold in a narrow page, and the sheet has the list's place", async ({
  page,
}) => {
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, MARKUP);
  // Beside the list: the page's own row, as high as it is.
  const sheet = await boxOf(page, ".desk-sheet");
  expect(sheet.x + sheet.width).toBe(900);
  expect(sheet.width).toBe(288);
  expect(sheet.height).toBe((await boxOf(page, "main")).height);
  await expect(page.locator("dialog")).toBeHidden();
  await page.evaluate(() => document.querySelector("dialog")?.showModal());
  await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();
  const inside = await page.locator("dialog .desk-dialog-head").boundingBox();
  // Edge to edge: the parts have the room, not the dialog.
  expect((await boxOf(page, "dialog")).width - (inside?.width ?? 0)).toBe(2);

  await page.setViewportSize({ width: 320, height: 600 });
  expect(await wide()).toBeLessThanOrEqual(320);
  for (const name of ["Choose a folder", "Cancel", "Create"])
    await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toBeHidden();
  // The list is there, with its place kept, and neither the eye nor Tab gets to it until it closes.
  expect(await boxOf(page, ".desk-sheet")).toEqual(await boxOf(page, ".desk-columns"));
  await expect(page.locator("main")).toBeHidden();
  await page.locator(".desk-sheet").evaluate((element) => element.toggleAttribute("hidden"));
  await expect(page.locator("main")).toBeVisible();
});

test("a question keeps the focus and gives it back, and what is not a yes is a no", async ({
  page,
}) => {
  await open(page, PAGE, DELETE);
  const said = page.locator("#said");
  const cancel = page.getByRole("button", { name: "Cancel" });
  await page.locator("#delete").press("Enter");
  await expect(page.getByRole("alertdialog", { name: "Delete 12 notes?" })).toBeVisible();
  await expect(cancel).toBeFocused();
  // Enter alone never deletes, and Tab does not reach what is behind.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Delete 12 notes" })).toBeFocused();
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press("Tab");
    await expect(page.locator("#delete, #behind").and(page.locator(":focus"))).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
  await expect(said).toHaveText("false");
  await expect(page.locator("#delete")).toBeFocused();

  // A press outside answers no, and does not reach what is there.
  await page.locator("#delete").click();
  const behind = await boxOf(page, "#behind");
  await page.mouse.click(behind.x + 5, behind.y + 5);
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(said).toHaveText("false");

  await page.locator("#delete").click();
  await page.getByRole("button", { name: "Delete 12 notes" }).click();
  await expect(said).toHaveText("true");
});

test("a question that says it all in its title has the same edges", async ({ page }) => {
  await open(page, "", `confirmDialog({ title: "Move “Echo” to the trash?", action: "Move" });`);
  const dialog = await boxOf(page, "dialog");
  const foot = await boxOf(page, "dialog .desk-dialog-foot");
  expect(dialog.width - foot.width).toBe(2);
  expect(dialog.y + dialog.height - (foot.y + foot.height)).toBe(1);
});

test("a long dialog scrolls between its title and its buttons, in Korean too", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 420 });
  const title = "오래된 회의 노트와 그 안의 사진을 모두 지울까요?";
  await open(
    page,
    "",
    `document.documentElement.lang = "ko";
     confirmDialog({ title: ${JSON.stringify(title)}, danger: true, action: "노트 128개 지우기",
       body: Array.from({ length: 40 }, (_, i) => "회의 노트 " + (i + 1)) });`,
  );
  const dialog = await boxOf(page, "dialog");
  expect(dialog.y).toBeGreaterThanOrEqual(16);
  expect(dialog.y + dialog.height).toBeLessThanOrEqual(404);
  await expect(page.getByRole("heading", { name: title })).toBeInViewport({ ratio: 1 });
  for (const name of ["취소", "노트 128개 지우기"])
    await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  // Nothing is under the title yet; what goes there is cut by a line, where the browser can draw one.
  const line = () =>
    page.evaluate(() => {
      const head = document.querySelector(".desk-dialog-head");
      if (!head || !CSS.supports("timeline-scope: --a")) return null;
      return getComputedStyle(head).borderBottomColor !== "rgba(0, 0, 0, 0)";
    });
  expect(await line()).not.toBe(true);
  await page.getByText("회의 노트 40", { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading", { name: title })).toBeInViewport({ ratio: 1 });
  expect(await line()).not.toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("a window too short for a head and a foot has it all in one scroll", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 200 });
  await open(page, MARKUP);
  await page.evaluate(() => document.querySelector("dialog")?.showModal());
  const scrolls = (selector: string) =>
    page.locator(selector).evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(await scrolls("dialog")).toBe(true);
  expect(await scrolls("dialog .desk-dialog-body")).toBe(false);
  // By the keys alone every control comes into sight, the last one too.
  const dialog = page.locator("dialog");
  for (const control of [
    dialog.getByRole("button", { name: "Close" }),
    dialog.getByRole("textbox", { name: "Name" }),
    dialog.getByRole("button", { name: "Create" }),
  ]) {
    await control.focus();
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press("Escape");
  // So does a sheet whose row is all that a toolbar left.
  await page.locator(".desk-columns").evaluate((row) => row.style.setProperty("height", "60px"));
  expect(await scrolls(".desk-sheet")).toBe(true);
  expect(await scrolls(".desk-sheet .desk-dialog-body")).toBe(false);
});

test("a toast is in reach over a dialog, and stays when the dialog closes", async ({ page }) => {
  await open(
    page,
    "",
    `const dialog = openDialog({ title: "Share", body: "One link for everyone." });
     $("dialog").addEventListener("dblclick", () => dialog.close());
     window.kit = { toast };`,
  );
  const kit = (words: string, options: object) =>
    page.evaluate(
      ([said, how]) => {
        const { toast } = (window as unknown as { kit: { toast: (...all: unknown[]) => void } })
          .kit;
        toast(said, {
          ...how,
          action: { label: "Try again", run: () => (document.title = "again") },
        });
      },
      [words, options] as const,
    );
  await kit("The link was not made", { tone: "error", detail: "The connection was lost." });
  const toast = page.locator("desk-toast");
  await expect(toast).toBeVisible();
  // Over the dialog's own scrim: the press is the toast's.
  const box = await toast.boundingBox();
  const view = page.viewportSize();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBe((view?.width ?? 0) - 16);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBe((view?.height ?? 0) - 16);
  await page.locator("dialog").dblclick({ position: { x: 20, y: 20 } });
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(toast).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(toast).toHaveCount(0);
  expect(await page.title()).toBe("again");

  // With a dialog open again, its button is pressed there.
  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.showModal();
    document.title = "";
  });
  await kit("The link was not made", { tone: "error" });
  await page.getByRole("button", { name: "Try again" }).click();
  expect(await page.title()).toBe("again");
});
