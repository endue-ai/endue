import { expect, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

test("the talk line shows delegated workers on request, and their agent floats while the work runs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({
      colorScheme: scheme,
      reducedMotion: "reduce",
      forcedColors: scheme === "dark" ? "active" : "none",
    });
    await openShell(page, "?lang=ko&reduced=1&endue=signed-in&holdHelpers=1");
    await expect(page.locator(".eris-helpers-panel")).toHaveCount(0);
    await page.evaluate(async () => {
      const { desk, bridge } = window.__shell;
      const studio = bridge.studio;
      if (!studio?.ask) throw new Error("missing studio");
      const [agent] = await studio.agents();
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
      .poll(() =>
        page.evaluate(() => window.__shell.desk.store.get().helpers.map((row) => row.state)),
      )
      .toEqual(["running", "running"]);
    // The agent with handed work floats on the desk (ADR 0766): her threads end on its face, so no
    // moon face stays beside her. IntersectionObserver may deliver the move between clock ticks.
    await expect
      .poll(async () => {
        await step(page, 100);
        return page.locator(".agent-float[data-kind='endue']").count();
      })
      .toBe(1);
    await expect(page.locator(".eris [data-helper]")).toHaveCount(0);
    await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.shell.talk"));
    await page.locator("#composer-input").fill("하위 에이전트를 보여줘");
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: "Eris의 에이전트" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("endue AI · 작업 중")).toHaveCount(2);
    const box = await panel.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBeTruthy();
    await page.evaluate(() => window.dispatchEvent(new Event("finish-helper")));
    await expect(panel.getByText("The outline is ready.")).toHaveCount(2);
    // What it answered runs back into her (moon-flow.ts BACK_MS), and its profile goes.
    await step(page, 1500);
    await expect(page.locator(".eris [data-helper]")).toHaveCount(0);
    await expect(page.locator(".agent-float")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
});
