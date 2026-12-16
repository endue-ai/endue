import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { open, run, until, untilScene } from "./first-run";
import { DESK, openShell, step } from "./shell-helpers";

// endue's product words as endue.ai draws them (ADR 0777): in the avatar's menu, "endue ID" and the
// endue AI brain show their word as a hand-written mark in the product colour, lavender in the dark
// and a step deeper in the light (on a filled button, the button's ink), while the words stay "endue
// ID" to read and to find, and a button that names one is as tall as its neighbour that does not.
test.use({ viewport: DESK });

/** Where the PR's frames go, when asked: `PRODUCT_SHOTS=<dir>`. */
const SHOTS = process.env.PRODUCT_SHOTS;

async function shot(part: Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await part.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const theme = (page: Page, scheme: string) =>
  page.evaluate((m) => window.__shell.desk.runtime.commands.run(`desk.theme.${m}`), scheme);

/** The colour the mark is drawn in, and the token's, as the page computes them. */
const colours = (mark: Locator) =>
  mark.evaluate((name) => {
    const svg = name.querySelector("svg");
    if (!svg) throw new Error("no mark");
    const probe = document.createElement("span");
    probe.style.color = "var(--desk-product-mark)";
    name.append(probe);
    const token = getComputedStyle(probe).color;
    probe.remove();
    return { mark: getComputedStyle(svg).color, token };
  });

test("the avatar's menu names endue ID and endue AI with their marks", async ({ page }) => {
  await openShell(page, "?lang=en");
  await page.locator(".account-profile").click();
  const account = page.getByRole("dialog", { name: "User information", exact: true });

  // The account row and the sign-in button: endue, then the ID mark, read as "endue ID".
  const row = account.locator("[data-account]");
  const id = row.locator(".desk-product[data-product=id]");
  await expect(id).toBeVisible();
  await expect(id).toHaveText("endue ID");
  await expect(id.locator("svg")).toHaveAttribute("aria-hidden", "true");
  const signIn = account.getByRole("button", { name: "Sign in with endue ID", exact: true });
  await expect(signIn.locator(".desk-product[data-product=id]")).toBeVisible();
  // The taller mark does not open its line: the button stands as tall as the one beside it.
  const create = account.getByRole("button", { name: "Create account", exact: true });
  expect((await signIn.boundingBox())?.height).toBe((await create.boundingBox())?.height);

  for (const [scheme, want] of [
    ["dark", "rgb(182, 163, 245)"],
    ["light", "rgb(143, 122, 232)"],
  ] as const) {
    await theme(page, scheme);
    await step(page, 200);
    const drawn = await colours(id);
    expect(drawn.mark, scheme).toBe(want);
    expect(drawn.token, scheme).toBe(want);
    // On the filled button the mark takes the button's ink, as the logo goes mono on a colour.
    const filled = await signIn.evaluate((button) => ({
      ink: getComputedStyle(button).color,
      mark: getComputedStyle(button.querySelector("svg") as Element).color,
    }));
    expect(filled.mark, scheme).toBe(filled.ink);
    await shot(account, `account-menu-${scheme}`);
  }

  // The brain that thinks on endue: its choice names endue AI with the AI mark.
  await account.getByRole("menuitem", { name: /^Brain/ }).click();
  const choice = page.locator("[data-key=brain-endue]");
  const ai = choice.locator(".desk-product[data-product=ai]");
  await expect(ai).toBeVisible();
  await expect(choice).toHaveText("endue AI");
  expect((await colours(ai)).mark).toBe("rgb(143, 122, 232)");
  await shot(page.locator("[role=radiogroup]").filter({ has: choice }), "brain-light");
});

test("the first run's sign-in names endue ID with its mark, the word out of sight", async ({
  page,
}) => {
  const frame = await open(page, "?resume=sign-in&name=Ada");
  await untilScene(page, frame, "sign-in");
  const signIn = frame.getByRole("button", { name: "Sign in with endue ID", exact: true });
  await until(page, signIn);
  await run(page, 1000);
  const marks = frame.locator(".desk-product[data-product=id]");
  // The entry's title line and its Sign in button.
  await expect(marks).toHaveCount(2);
  for (const mark of await marks.all()) {
    await expect(mark).toHaveText("endue ID");
    const word = await mark.locator(".desk-product-word").boundingBox();
    expect(word?.width).toBeLessThanOrEqual(1);
    expect(word?.height).toBeLessThanOrEqual(1);
  }
  await shot(frame.locator("#formslot"), "first-run-sign-in-dark");
});
