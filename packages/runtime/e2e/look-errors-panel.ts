// What the looks at failures ask of a panel, on an app's page and in the desk's own windows alike.
import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The panel in sight in `within`, and that a person can read it: the words first, the system's own
 * (`raw`) last, behind Details.
 */
export async function readable(page: Page, raw: RegExp, within: Page | Locator = page) {
  const panel = within.locator(":is(.desk-error-panel, .desk-error-page) >> visible=true").first();
  await expect(panel).toBeVisible();
  const title = panel.locator(".desk-error-title");
  await expect(title).not.toBeEmpty();
  const colours = await panel.evaluate((el) => {
    const probe = el.ownerDocument.createElement("span");
    probe.style.color = "var(--desk-text)";
    el.append(probe);
    const text = getComputedStyle(probe).color;
    probe.remove();
    const parts = el.querySelectorAll(".desk-error-title, .desk-error-cause");
    return { text, words: [...parts].map((part) => getComputedStyle(part).color) };
  });
  for (const colour of colours.words) expect.soft(colour, "the words").toBe(colours.text);
  // What the system wrote is on the page only behind Details, and those are closed.
  expect.soft(await page.locator("body").innerText()).not.toMatch(raw);
  const details = panel.locator("details");
  if ((await details.count()) === 0) return panel;
  await expect.soft(details).not.toHaveAttribute("open");
  await details.locator("summary").click();
  await expect.soft(details.locator("pre")).toBeVisible();
  expect.soft(await details.innerText()).not.toContain("/Users/sample");
  await details.locator("summary").click();
  return panel;
}
