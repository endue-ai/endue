import { expect, type Page, test } from "@playwright/test";
import { answer, NOT_NOW, open, run, stored, until, untilSaid, untilScene } from "./first-run";

// "Start as suggested" (ADR 0809): where the desk tells what this computer has, the microphone
// question carries a card of what Eris would switch on, and one press answers both. The fixture's
// ?setup serves the desk's three commands and keeps what the first run asked of them.

const START = "Start as suggested";

const asked = (page: Page) => page.evaluate(() => window.__deskSetup ?? []);

test.describe("first run, start as suggested", () => {
  test("one press allows the microphone and keeps the card's choice", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=found");
    await untilScene(page, frame, "microphone");
    const start = frame.getByRole("button", { name: START });
    await until(page, start);
    const card = frame.getByRole("region", { name: "What Eris would set up" });
    await expect(card).toContainText("Found here");
    await expect(card).toContainText("Codex");
    await expect(card).toContainText("takes work");
    for (const words of [
      "Answer when you say my name",
      "Open when the computer starts",
      "Morning briefing at 07:00",
    ]) {
      await expect(card.getByRole("checkbox", { name: words })).toBeChecked();
    }

    // Turning one off says the press keeps what is chosen.
    await card.getByRole("checkbox", { name: "Open when the computer starts" }).uncheck();
    await expect(frame.getByRole("button", { name: "Start with these" })).toBeVisible();
    await frame.getByRole("button", { name: "Start with these" }).click();

    await expect(frame.locator("html")).toHaveAttribute("data-microphone", "on");
    await untilSaid(page, frame, "Thanks. I'm listening.");
    await expect(card).toHaveCount(0);
    expect(await asked(page)).toEqual([["apply", { hey: true, login: false, briefing: true }]]);
    await untilScene(page, frame, "name");
    expect(await stored(page, "first-run")).toMatchObject({ setup: { hey: true }, micAsked: true });
  });

  test("Not now keeps nothing and asks the desk nothing", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=none");
    await untilScene(page, frame, "microphone");
    await until(page, frame.getByRole("button", { name: START }));
    await expect(frame.getByText("No Codex or Claude Code here yet.")).toBeVisible();
    await frame.getByRole("button", { name: NOT_NOW }).click();
    await untilSaid(page, frame, "That's fine. Type to me instead.");
    expect(await asked(page)).toEqual([]);
  });

  test("the end switches on what was kept, and says how to reach her without her name", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=task&name=Ada&setup=found&kept=quiet");
    await answer(page, frame, "Type a task", "Plan my week");
    await answer(page, frame, "Name this layout", "Work week");
    await untilScene(page, frame, "outro");
    await untilSaid(page, frame, "When you need me, press me.");
    await expect(frame.locator("#live")).not.toContainText('Say "Hey Eris" anytime.');
    for (let i = 0; i < 40 && (await asked(page)).length === 0; i++) await run(page, 500);
    expect(await asked(page)).toEqual([["finish", undefined]]);
  });
});
