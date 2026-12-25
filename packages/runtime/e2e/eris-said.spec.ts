import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// Eris's words on the desk at the app's 1280×800 (#161 findings 6, 11 and 12; #158 finding 14):
// her answer can be read whole and found again in her conversations (#1156), and nothing says she
// listens before the person allows the microphone.
test.use({ viewport: { width: 1280, height: 800 } });

const PROMPT =
  "Tell me why the answer under Eris has to wrap: it has more than two hundred characters, so " +
  "one line would run off the desk, and a person should still be able to read all of it later.";
const REPLY = `I'll look into "${PROMPT}" and tell you.`;
const FAILED = "Something went wrong on my side. Try that again in a moment.";

declare global {
  interface Window {
    /** This spec's answer to the desk's microphone question, once it is asked. */
    __mic?: (granted: boolean) => void;
  }
}

/** Say `text` to Eris on the talk line, as a person does, and let her answer. */
async function tell(page: Page, text: string): Promise<void> {
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  // The last choice says it to Eris.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  // The line flies into her (1.4 s) and she reads it (0.48 s) before she answers (ADR 0275); the
  // clock runs a step's frames before what waits on them, so each wait ends in a step of its own.
  await step(page, 1500);
  await step(page, 600);
  await step(page, 400);
}

/** Whether Eris stands over the talk pill, centred on it with 12 between (ADR 0254). */
const overPill = (page: Page) =>
  page.evaluate(() => {
    const eris = document.querySelector(".eris")?.getBoundingClientRect();
    const pill = document.querySelector(".talk-pill")?.getBoundingClientRect();
    if (!eris || !pill) return false;
    const centred = Math.abs(eris.left + eris.width / 2 - (pill.left + pill.width / 2)) < 1;
    return centred && Math.round(pill.top - eris.bottom) === 12;
  });

/** Bring her out of the pill (a state other than idle), so she can be pressed or dragged. */
async function bringOut(page: Page): Promise<void> {
  await page.evaluate(() => window.__shell.desk.eris.setState("heads-up"));
  await step(page, 16);
  await expect.poll(() => overPill(page)).toBe(true);
}

/** Her card's text, its lines and whether every one of their boxes is inside the desk. */
function card(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".eris-said");
    if (!el || el.hidden) return null;
    const text = el.querySelector<HTMLElement>(".eris-said-text");
    const glyphs = text?.hidden ? el.querySelector(".soul") : text;
    const range = document.createRange();
    if (glyphs) range.selectNodeContents(glyphs);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const box = el.getBoundingClientRect();
    const within = (r: DOMRect) =>
      r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    return {
      text: text?.hidden ? "" : (text?.textContent ?? ""),
      lines: new Set(rects.map((r) => Math.round(r.top))).size,
      inside: rects.length > 0 && rects.every(within) && within(box),
      overlay: el.classList.contains("popover"),
    };
  });
}

test("an answer of 240 characters wraps inside the desk and is still there after 10 s", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await expect(page.locator(".eris")).toBeHidden();
  await tell(page, PROMPT);
  // A typed line brings her out above the pill, her words above her, inside the app.
  await expect(page.locator(".eris")).toBeVisible();
  await expect.poll(() => overPill(page)).toBe(true);
  const shown = await card(page);
  expect(shown).toMatchObject({ text: REPLY, inside: true, overlay: true });
  expect(shown?.lines).toBeGreaterThanOrEqual(3);
  await step(page, 10_000);
  expect(await card(page)).toEqual(shown);
  // While her answer is kept she stays out with it.
  await expect(page.locator(".eris")).toBeVisible();
  // Screen readers hear it once.
  await expect(page.locator(".soul-live")).toHaveText(REPLY);
});

test("closed, Show what Eris said leads to her conversations", async ({ page }) => {
  await openShell(page, "?lang=en");
  await tell(page, PROMPT);
  await page.getByRole("button", { name: "Close" }).click();
  await step(page, 100);
  expect(await card(page)).toBeNull();
  await page.locator("#composer-input").focus();
  await page.keyboard.type("what Eris said");
  await expect(page.getByRole("option").first().locator(".composer-label")).toHaveText(
    "Show what Eris said",
  );
  await page.keyboard.press("Enter");
  await step(page, 100);
  // Her conversations open in the Eris app, where the core keeps them (ADR 0575); this desk has no
  // Eris app, so her card says where they are instead of lines of its own.
  expect(await card(page)).toMatchObject({
    text: "Conversations with Eris open in the Eris app. Turn it on to read them.",
    inside: true,
  });
});

test("a short line wraps inside the desk wherever she floats", async ({ page }) => {
  await openShell(page, "?lang=en");
  const eris = page.locator(".eris");
  await bringOut(page);
  const at = await eris.boundingBox();
  if (!at) throw new Error("no Eris");
  await page.mouse.move(at.x + 64, at.y + 69);
  await page.mouse.down();
  await page.mouse.move(1200, 300, { steps: 8 });
  await page.mouse.move(1270, 300, { steps: 4 });
  await page.mouse.up();
  await page.evaluate(() => window.__shell.desk.eris.setState("idle"));
  await step(page, 100);
  await page.evaluate((line) => window.__shell.desk.eris.say(line), FAILED);
  await step(page, 3000);
  const shown = await card(page);
  expect(shown).toMatchObject({ text: "", inside: true });
  expect(shown?.lines).toBeGreaterThanOrEqual(2);
  // It leaves with its soul text.
  await step(page, 4000);
  expect(await card(page)).toBeNull();
});

test("nothing says she listens until the microphone is allowed", async ({ page }) => {
  await openShell(page, "?lang=en");
  await page.evaluate(() => {
    const { perm } = window.__shell.bridge;
    perm.request = () => new Promise<boolean>((answer) => (window.__mic = answer));
  });
  const eris = page.locator(".eris");
  await bringOut(page);
  await eris.click();
  // Back to idle, so only the question is hers: she waits for its answer.
  await page.evaluate(() => window.__shell.desk.eris.setState("idle"));
  await step(page, 500);
  await expect(eris).toHaveAttribute("data-talk", "asking");
  await expect(eris).not.toHaveAttribute("data-state", "listening");
  await expect(eris).toHaveAttribute("aria-label", "Eris");
  const rail = page.locator('[data-rail="listen"]');
  await rail.click();
  await step(page, 100);
  await expect(rail).toHaveAttribute("aria-label", "Listening · off");
  await expect(rail).toHaveAttribute("aria-pressed", "false");
  // The person says no: she says she can be typed to, and nothing listens.
  await page.evaluate(() => window.__mic?.(false));
  await step(page, 300);
  await expect(page.locator(".soul-live")).toHaveText(
    "I need the microphone to hear you. You can type instead.",
  );
  await expect(eris).not.toHaveAttribute("data-state", "listening");
  await expect(rail).toHaveAttribute("aria-label", "Listening · off");
});

test("the open talk line's results are drawn over her card, the chosen row first (#1681)", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await tell(page, PROMPT);
  expect(await card(page)).toMatchObject({ text: REPLY });
  // The person opens the line again and types: its list rises over where her answer is kept.
  await page.locator("#composer-input").focus();
  await page.keyboard.type("e");
  await expect(page.getByRole("option").first()).toBeVisible();
  await step(page, 300);
  const rows = await page.evaluate(() => {
    const said = document.querySelector(".eris-said")?.getBoundingClientRect();
    if (!said) return [];
    return [...document.querySelectorAll<HTMLElement>(".composer [role=option]")].map((row) => {
      const r = row.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      return {
        chosen: row.getAttribute("aria-selected") === "true",
        under: x >= said.left && x <= said.right && y >= said.top && y <= said.bottom,
        hit: row.contains(document.elementFromPoint(x, y)),
      };
    });
  });
  // Her card is still there, where some of the rows are; a press on each reaches the row.
  expect(rows.some((row) => row.under)).toBe(true);
  expect(rows.filter((row) => row.under || row.chosen).every((row) => row.hit)).toBe(true);
});
