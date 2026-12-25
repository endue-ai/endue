// Eris's sub-agents (ADR 0460, ADR 0766): an agent she handed work to floats on the desk as its own
// face while the work runs, and the pointer on her shows who they are and what each was asked. FLEET_SHOTS=<dir> keeps a picture of
// the card in each scheme.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

const SHOTS = process.env.FLEET_SHOTS;

/** Eris hands two outlines to the first endue agent, which holds them until told to finish. */
async function delegate(page: Page) {
  await page.evaluate(async () => {
    const { desk, bridge } = window.__shell;
    const [agent] = (await bridge.studio?.agents()) ?? [];
    if (!agent) throw new Error("missing registered agent");
    await desk.runtime.commands.run(
      "desk.eris.delegate",
      {
        tasks: [
          { source: "endue", agent: agent.id, task: "First outline" },
          { source: "endue", agent: agent.id, task: "Second outline" },
        ],
      },
      "agent:eris",
    );
  });
  await expect
    .poll(async () => {
      await step(page, 100);
      return page.locator(".agent-float[data-kind='endue']").count();
    })
    .toBe(1);
}

test("her agents at work float as their faces, and the pointer on her says who they are and on what", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShell(page, "?lang=en&reduced=1&endue=signed-in&holdHelpers=1");
  await delegate(page);
  // The agent floats as its face; her threads go to it, so no moon face stays beside her.
  await expect(page.locator(".agent-float[data-kind='endue'] .agent-float-face")).toHaveCount(1);
  await expect(page.locator(".eris [data-helper]")).toHaveCount(0);
  const card = page.locator("#eris-fleet");
  await expect(card).toBeHidden();
  await page.locator(".eris").hover();
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("role", "tooltip");
  await expect(page.locator(".eris")).toHaveAttribute("aria-describedby", "eris-fleet");
  await expect(card).toContainText("Working with 2 agents");
  await expect(card.locator(".eris-fleet-task")).toHaveText(["First outline", "Second outline"]);
  await expect(card.locator(".eris-fleet-row .eris-face")).toHaveCount(2);
  // It never stands between the pointer and what is under it, and stays inside the desk.
  expect(await card.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
  const box = await card.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= DESK.width).toBe(true);
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    for (const scheme of ["dark", "light"]) {
      await page.evaluate(
        (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
        scheme,
      );
      await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
      await page.screenshot({ path: join(SHOTS, `fleet-${scheme}.png`) });
    }
  }
  // Off her, it goes, and she is no longer described by it.
  await page.mouse.move(4, DESK.height / 2);
  await expect(card).toBeHidden();
  await expect(page.locator(".eris")).not.toHaveAttribute("aria-describedby", "eris-fleet");
  // With the work done there is nothing to show, even under the pointer.
  await page.evaluate(() => window.dispatchEvent(new Event("finish-helper")));
  // What it answered runs back into her (moon-flow.ts BACK_MS), and its profile goes.
  await step(page, 1500);
  await expect(page.locator(".eris [data-helper]")).toHaveCount(0);
  await expect(page.locator(".agent-float")).toHaveCount(0);
  await page.locator(".eris").hover();
  await expect(card).toBeHidden();
});
