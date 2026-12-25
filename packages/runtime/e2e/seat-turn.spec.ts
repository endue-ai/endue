import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// Her spoken turn at her seat (issue 1826, ADR 0871), on the desk with the edges at `eris`: when
// her ear opens the seat grows in her gold and says that she listens, then the words she hears;
// while she thinks it keeps the words she took; once she speaks it says her answer, and a moment
// after her turn it says how the work stands again. It stays centred and clear of the desktops.
test.use({ viewport: DESK });

/** How long her answer stays after her turn (`LINGER_MS` in `src/eris/hud.ts`, whose catalogs
 * this runner cannot load). */
const LINGER_MS = 3000;

async function open(page: Page, lang: string) {
  await openShell(page, `?lang=${lang}&reduced=1&shellEdges=default`);
  await step(page, 100);
  // The stub's microphone plays the sample voice and its scripted recogniser hears "Hello Eris".
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true });
  });
}

/** Her figure starts a turn: a heads-up brings her out of the talk line, and a click on her. */
async function wake(page: Page) {
  await page.evaluate(() => window.__shell.desk.eris.setState("heads-up"));
  await step(page, 16);
  await page.locator(".eris").click();
  await step(page, 16);
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} has no box`);
  return found;
};

/** The seat's border colour and her gold, as this theme has them. */
const colours = (page: Page) =>
  page.locator(".eris-seat").evaluate((seat) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--desk-eris)";
    seat.append(probe);
    const gold = getComputedStyle(probe).color;
    probe.remove();
    return { border: getComputedStyle(seat).borderTopColor, gold };
  });

test("her seat says what she hears, thinks and answers, then how the work stands", async ({
  page,
}) => {
  await open(page, "en");
  const seat = page.locator(".eris-seat");
  const line = seat.locator(".eris-seat-line");
  await expect(line).toHaveText("Eris is resting");
  await expect(seat).not.toHaveAttribute("data-turn");
  const rest = await colours(page);
  expect(rest.border).not.toBe(rest.gold);

  await wake(page);
  await expect(seat).toHaveAttribute("data-turn", "listening");
  await expect(line).toHaveText("Listening");
  await expect.poll(async () => (await colours(page)).border).toBe(rest.gold);
  // The words so far, as they come.
  await step(page, 1200);
  await expect(line).toHaveText(/^Hello/);
  await expect(page.locator(".eris-seat-button")).toHaveAttribute("aria-label", /^Hello/);
  // 1.1 s of quiet: she thinks, and the seat keeps the words she took.
  await step(page, 1500);
  await expect(seat).toHaveAttribute("data-turn", "thinking");
  await expect(line).toHaveText("Hello Eris");
  await step(page, 600);
  await step(page, 600);
  await step(page, 300);
  await expect(seat).toHaveAttribute("data-turn", "speaking");
  const answer = 'I\'ll look into "Hello Eris" and tell you.';
  await expect(line).toHaveText(answer);

  // Grown to hold her line, centred, level with the desktops and clear of them.
  const [at, desktops] = [await box(page, ".eris-seat"), await box(page, ".desktops")];
  expect(Math.abs(at.x + at.width / 2 - DESK.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(at.y + at.height / 2 - (desktops.y + desktops.height / 2))).toBeLessThanOrEqual(
    2,
  );
  expect(at.x + at.width).toBeLessThan(desktops.x);

  // Escape ends her turn: her answer stays a moment, then the seat says how the work stands.
  await page.locator(".eris").press("Escape");
  await step(page, 16);
  await expect(seat).toHaveAttribute("data-turn", "done");
  await expect(line).toHaveText(answer);
  await step(page, LINGER_MS + 100);
  await expect(seat).not.toHaveAttribute("data-turn");
  await expect(line).toHaveText("Eris is resting");
  await expect(page.locator(".eris-seat-button")).toHaveAttribute("aria-label", "Eris is resting");
});

test("in Korean the seat says that she listens in the desk's words", async ({ page }) => {
  await open(page, "ko");
  const line = page.locator(".eris-seat .eris-seat-line");
  await expect(line).toHaveText("Eris가 쉬고 있어요");
  await wake(page);
  await expect(page.locator(".eris-seat")).toHaveAttribute("data-turn", "listening");
  await expect(line).toHaveText("듣는 중");
});
