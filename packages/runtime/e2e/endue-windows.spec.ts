// The person's endue agents and spaces on the desk (ADR 0129): signed in, the agent bar lists them
// from studio.* with their faces (ADR 0232). An agent opens as its conversation with Studio as a tab
// (ADR 0411; the thread itself is endue-thread.spec.ts); a space opens as a card that Studio turns
// over to its status, and asks its Front Desk.
import { expect, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";
const SCOUT = "ag_sample0000000000000000003";

test.describe("endue agents and spaces as windows", () => {
  test("asks the space Front Desk from its window", async ({ page }) => {
    await openShell(page, "?lang=en&endue=signed-in");
    await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
    const view = page.locator('[data-endue-space-view="sp_sample001"]');
    await view.getByRole("button", { name: "Ask Front Desk" }).click();
    await view.getByRole("textbox", { name: "Question" }).fill("What is ready for review?");
    await view.getByRole("button", { name: "Send question" }).click();
    await expect(view.getByRole("status")).toContainText("The outline is ready.");
    await view.getByRole("button", { name: "Continue conversation" }).click();
    await view.getByRole("textbox", { name: "Reply to Front Desk" }).fill("Which draft?");
    await view.getByRole("button", { name: "Send", exact: true }).click();
    await expect(view.locator(".thread-prose")).toContainText("Here is what I found.");
    await view.getByRole("button", { name: "Back to space" }).click();
    await view.getByRole("button", { name: "Browse rooms" }).click();
    await view.getByRole("searchbox").fill("launch mail");
    await view.getByRole("button", { name: "Copy", exact: true }).click();
    await expect(view.getByText("Unread threads", { exact: true })).toBeVisible();
  });

  test("appear in the agent bar once the desk signs in", async ({ page }) => {
    await openShell(page, "?lang=en&endue=1");
    await expect(page.locator(".sidebar [data-endue-agent]")).toHaveCount(0);
    await expect(page.locator(".sidebar [data-agent]").first()).toBeVisible();
    await page.evaluate(() =>
      window.__shell.bridge.fake.setAccount({
        state: "signed-in",
        profile: { displayName: "Ada" },
      }),
    );
    await expect(page.locator(".sidebar [data-endue-agent]")).toHaveCount(3);
    await expect(page.locator(".sidebar [data-endue-space]")).toHaveCount(2);
    await expect(page.locator(".sidebar [data-agent]")).toHaveCount(0);
    await expect(page.locator(`.sidebar [data-endue-agent="${MISO}"]`)).toHaveAttribute(
      "data-presence",
      "working",
    );
    // Each agent's face, read by the core and handed over as a data: URL (ADR 0232).
    const faces = page.locator(".sidebar [data-endue-agent] img.avatar-face");
    await expect(faces).toHaveCount(3);
    await expect(faces.first()).toHaveAttribute("src", /^data:image\//);
  });

  test("an agent opens as its conversation, with Studio as a tab", async ({ page }) => {
    await openShell(page, "?lang=en&endue=signed-in");
    await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
    const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
    await expect(view.locator(".thread-head .thread-name")).toHaveText("Miso");
    await expect(view.locator(".thread-head .thread-handle")).toHaveText("@miso");
    // The window clears the band Eris floats over (ADR 0411).
    const top = await view.evaluate(
      (el) => el.closest("section.surface")?.getBoundingClientRect().top ?? 0,
    );
    expect(top).toBeGreaterThan(150);
    await expect(view.getByRole("textbox", { name: "Reply to Miso" })).toBeInViewport();
    await view.locator('[data-tab="studio"]').click();
    await step(page, 300);
    const studio = view.locator(".thread-studio");
    await expect(studio).toBeVisible();
    await expect(view.locator(".thread-home")).toBeHidden();
    // Studio is the board the card's back showed (ADR 0232): the ways in, the sheet, what it reaches.
    await expect(studio.locator(".studio-name")).toHaveText("Miso");
    await expect(studio.locator('[data-col="in"] [data-row]')).toHaveCount(5);
    await expect(studio.locator('[data-section="model"] .studio-sheet-value')).toHaveText(
      "claude-sonnet-4.5",
    );
    await expect(studio.locator('[data-row="channel"]')).toHaveAttribute("data-state", "on");
    await expect(studio.locator('[data-row="channel"] .studio-row-sub')).toHaveText("Acme");
    await expect(studio.locator('[data-section="memory"] .studio-sheet-value')).toHaveText(
      "12 memories · 3 rules",
    );
    await expect(studio.locator('svg.studio-lines [data-line="console:branch"]')).toBeAttached();
    await studio.locator('[data-row="live"] [data-row-head]').click();
    await expect(studio.locator('[data-row="live"] .studio-row-body')).toBeVisible();
    await expect(studio.locator('.endue-actions [data-action^="open-"]')).toHaveText([
      "Edit in Studio",
    ]);
    await view.locator('[data-tab="home"]').click();
    await step(page, 300);
    await expect(studio).toBeHidden();
  });

  test("a space without a colour sits on the same face as every letter", async ({ page }) => {
    await openShell(page, "?lang=en&endue=signed-in");
    const face = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--desk-secondary)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
    // Reading club has no colour of its own: its letter on the face every avatar has (#1017).
    const reading = page.locator('.sidebar [data-endue-space="sp_sample002"]');
    await expect(reading).toHaveText("R");
    await expect(reading).toHaveCSS("background-color", face);
    // Launch has one: its glyph on that colour.
    const launch = page.locator('.sidebar [data-endue-space="sp_sample001"]');
    await expect(launch).not.toHaveCSS("background-color", face);
    await expect(launch).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });

  test("a space opens as a window, and its Studio opens one of its agents", async ({ page }) => {
    await openShell(page, "?lang=en&endue=signed-in");
    await page.click('.sidebar [data-endue-space="sp_sample001"]');
    const view = page.locator('[data-endue-space-view="sp_sample001"]');
    await expect(view.locator('[data-face="front"] .endue-title')).toHaveText("Launch");
    await expect(view.locator('[data-face="front"] .endue-handle')).toHaveText("Front desk · Miso");
    await view.locator('[data-face="front"] [data-action="studio"]').click();
    await step(page, 600);
    await expect(view.locator('[data-fact="rooms"] dd')).toHaveText("2 · 3 unread · 1 discussing");
    await view.locator(`[data-member="${SCOUT}"]`).click();
    await expect(page.locator(`[data-endue-agent-view="${SCOUT}"]`)).toBeVisible();
  });
});
