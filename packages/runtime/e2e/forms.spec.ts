import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

// Forms and controls (ADR 0955) as only a browser shows them: the guide's markup in a narrow page, a
// list and a month over a dialog that would cut them, the keys, files over a page, and the same parts
// in the desk's own windows.
const guide = readFileSync(new URL("../../../docs/design/forms.md", import.meta.url), "utf8");
const MARKUP = [...guide.matchAll(/^```html\n([\s\S]*?)^```/gm)].map((m) => m[1]).join("\n");
const ZONES = ["Asia/Seoul", "Asia/Tokyo", "America/New_York", "Europe/Berlin", "Europe/Paris"];

/** A page of the kit's sheets with `body`, after `script` has run with the kit's functions. */
async function open(page: Page, body: string, script = ""): Promise<void> {
  await page.route("**/forms-kit.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Forms</title>
        <link rel="stylesheet" href="/_desk/tokens.css" />
        <link rel="stylesheet" href="/_desk/base.css" />
        <body style="margin: 0; padding: 16px">${body}
        <script type="module">
          import { combobox, dateField, fileDrop, popover } from "/_desk/ui.js";
          const $ = (selector) => document.querySelector(selector);
          ${script}
          document.body.dataset.ready = "";
        </script></body></html>`,
    }),
  );
  await page.goto("/forms-kit.html");
  await expect(page.locator("body[data-ready]")).toBeAttached();
}

/** A dialog too low for a list, with one field in it. */
const low = (field: string) =>
  `<dialog class="desk-dialog" style="height: 150px; overflow: auto">
    <label class="desk-form-field"><span>What</span>${field}</label>
  </dialog>`;
const boxOf = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not in sight`);
  return box;
};

test("the guide's forms hold in a narrow page, and every control has a name", async ({ page }) => {
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  await page.setViewportSize({ width: 640, height: 900 });
  await open(page, MARKUP, "popover($('#show'), $('#columns'));");
  const nameless = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>("input, select, button")]
      .filter((el) => !el.labels?.length && !el.ariaLabel && !el.ariaLabelledByElements?.length)
      .filter((el) => !el.textContent?.trim())
      .map((el) => el.outerHTML),
  );
  expect(nameless).toEqual([]);
  const [host, port] = ['[name="host"]', '[name="port"]'];
  expect((await boxOf(page, port)).y).toBe((await boxOf(page, host)).y);

  await page.setViewportSize({ width: 360, height: 900 });
  expect(await wide()).toBeLessThanOrEqual(360);
  expect((await boxOf(page, port)).y).toBeGreaterThan((await boxOf(page, host)).y);
  // The names beside their fields are one column, and over them where even that has no room.
  const names = page.locator(".is-side .desk-form-field > span");
  const fields = page.locator(".is-side .desk-field");
  const lefts = await fields.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left));
  expect(new Set(lefts).size).toBe(1);
  const status = await names.first().boundingBox();
  expect((status?.x ?? 0) + (status?.width ?? 0)).toBeLessThan(lefts[0] ?? 0);
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await wide()).toBeLessThanOrEqual(320);
  expect((await fields.first().boundingBox())?.x).toBe((await names.first().boundingBox())?.x);
});

test("a list is whole over a dialog that would cut it, by the pointer and by the keys", async ({
  page,
}) => {
  await open(
    page,
    low('<input class="desk-field" id="zone" />'),
    `$("dialog").showModal();
     combobox($("#zone"), { options: ${JSON.stringify(ZONES)}.map((value) => ({ value })) });`,
  );
  const field = page.getByRole("combobox", { name: "What" });
  const list = page.getByRole("listbox", { name: "What" });
  await field.click();
  const [dialog, shown] = [await boxOf(page, "dialog"), await list.boundingBox()];
  expect((shown?.y ?? 0) + (shown?.height ?? 0)).toBeGreaterThan(dialog.y + dialog.height);
  // The row under the dialog's edge takes the press.
  await list.getByRole("option", { name: "Europe/Paris" }).click();
  await expect(field).toHaveValue("Europe/Paris");
  await expect(list).toBeHidden();

  await field.fill("");
  await field.pressSequentially("tok");
  await expect(list.getByRole("option")).toHaveText(["Asia/Tokyo"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("Asia/Tokyo");
  await expect(field).toBeFocused();

  // The first Escape is the list's, the second the dialog's.
  await page.keyboard.press("ArrowDown");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(page.locator("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toBeHidden();
});

test("a day is picked from a month by the keys, and the focus comes back", async ({ page }) => {
  await open(
    page,
    low('<input class="desk-field" type="date" id="due" value="2026-12-31" />'),
    `$("dialog").showModal();
     dateField($("#due"), { weekStart: () => 1 });`,
  );
  const button = page.getByRole("button", { name: "Pick a date" });
  await button.press("Enter");
  const month = page.getByRole("dialog", { name: "Pick a date" });
  await expect(month.getByRole("grid", { name: "December 2026" })).toBeVisible();
  await expect(month.getByRole("columnheader").first()).toHaveText("Mon");
  await expect(month.getByRole("button", { name: "Thursday, December 31, 2026" })).toBeFocused();
  const [dialog, shown] = [await boxOf(page, "dialog"), await month.boundingBox()];
  expect(shown?.height ?? 0).toBeGreaterThan(dialog.height);
  await page.keyboard.press("ArrowRight");
  await expect(month.getByRole("grid", { name: "January 2027" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("#due")).toHaveValue("2027-01-01");
  await expect(month).toBeHidden();
  await expect(button).toBeFocused();
});

test("a switch turns with Space and by its words", async ({ page }) => {
  await open(page, MARKUP);
  const start = page.getByRole("switch", { name: /Start with the computer/ });
  await expect(start).toBeChecked();
  await start.press("Space");
  await expect(start).not.toBeChecked();
  await page.getByText("It waits in the menu bar.").click();
  await expect(start).toBeChecked();
});

test("files over a part mark it and are handed over; a dragged word is not", async ({ page }) => {
  await open(
    page,
    `${MARKUP}<p id="got"></p>`,
    `fileDrop($(".desk-drop"), (files) => { $("#got").textContent = files.map((f) => f.name).join(); });`,
  );
  const place = page.locator(".desk-drop");
  const plain = await place.evaluate((el) => getComputedStyle(el).boxShadow);
  const holding = (kind: "file" | "word") =>
    page.evaluateHandle((what) => {
      const data = new DataTransfer();
      if (what === "file") data.items.add(new File(["x"], "그림 1.png", { type: "image/png" }));
      else data.setData("text/plain", "a word");
      return data;
    }, kind);
  await place.dispatchEvent("dragenter", { dataTransfer: await holding("word") });
  await expect(place).not.toHaveAttribute("data-desk-drop");
  const dataTransfer = await holding("file");
  await place.dispatchEvent("dragenter", { dataTransfer });
  await expect(place).toHaveAttribute("data-desk-drop", "copy");
  await expect(place).not.toHaveCSS("box-shadow", plain);
  await place.dispatchEvent("drop", { dataTransfer });
  await expect(page.locator("#got")).toHaveText("그림 1.png");
  await expect(place).not.toHaveAttribute("data-desk-drop");
});

test("the desk's own windows draw a switch and a search as an app's page does", async ({
  page,
}) => {
  const looks = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => {
        const { appearance, borderRadius, backgroundImage } = getComputedStyle(el);
        const knob = getComputedStyle(el, "::before").content;
        return { appearance, borderRadius, knob, icon: backgroundImage };
      });
  await open(page, `${MARKUP}<input class="desk-field" type="search" aria-label="Find" />`);
  const toggle = await looks('[role="switch"]');
  const { icon } = await looks('input[type="search"]');
  expect(toggle).toMatchObject({ appearance: "none", knob: '""' });
  expect(icon).toContain("gradient");
  await openShell(page, "?lang=en");
  await page.keyboard.press("Meta+Shift+n");
  await expect(page.getByRole("switch", { name: "Do not disturb" })).toBeVisible();
  expect(await looks('[role="switch"]')).toEqual(toggle);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.theme.studio"));
  const search = 'input[type="search"].desk-search';
  await expect(page.locator(search).first()).toBeVisible();
  expect((await looks(search)).icon).toBe(icon);
});
