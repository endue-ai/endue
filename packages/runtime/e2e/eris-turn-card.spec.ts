import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// The card of Eris's turn in flight (FT-06, ADR 0409, ER-01): a scripted turn with four components
// shows what the person wrote, then four rows in the order she went to them (one done, one at work,
// one that needs the person, one that failed), then her answer, and a working line with the star and
// Stop; Stop ends it with every row said; a turn that ends keeps its rows and answer, and its working
// line goes. It holds with reduced motion and on the narrowest desk.
test.use({ viewport: { width: 1280, height: 800 } });

/** Where the PR's frames go, when asked: `TURN_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.TURN_SHOTS;

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.evaluate(() => window.__shell.desk.runtime.settings.set("desk.theme.scheme", "dark"));
}

/** Hold Eris's next turn, say `text` on the talk line, and let it fly into her. */
async function tell(page: Page, text: string): Promise<void> {
  await page.evaluate(() => window.__shell.bridge.fake.holdTurn());
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await step(page, 800);
  await step(page, 600);
}

/** Four components: mail done, files at work, notes waiting on an approval, calendar failed. */
async function fourComponents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const turn = window.__shell.bridge.fake.turn();
    if (!turn) throw new Error("no turn held");
    const call = (callId: string, command: string, provider: string, title: string) => ({
      callId,
      command,
      provider,
      title,
    });
    const mail = call("c1", "endue.mail.latest", "endue.mail", "Latest mail");
    const files = call("c2", "endue.files.list", "endue.files", "List Downloads");
    const notes = call("c3", "endue.notes.write", "endue.notes", "Save a note");
    const calendar = call("c4", "endue.calendar.today", "endue.calendar", "Today's events");
    turn.step({ kind: "tool", ...mail });
    turn.step({ kind: "tool-result", ...mail, ok: true });
    turn.step({ kind: "tool", ...files });
    turn.step({ kind: "tool", ...notes });
    turn.needs("a-1", true);
    turn.step({ kind: "tool", ...calendar });
    turn.step({ kind: "tool-result", ...calendar, ok: false, message: "the calendar is offline" });
    turn.answer("Two new messages, and your Downloads are next.");
  });
  await step(page, 1200);
  await step(page, 600);
}

const rows = (page: Page) =>
  page
    .locator(".turn-row")
    .evaluateAll((els) =>
      els.map((el) => [
        el.querySelector(".turn-name")?.firstChild?.textContent ?? "",
        (el as HTMLElement).dataset.state ?? "",
      ]),
    );

test("a turn with four components shows four rows in order, and Stop ends it", async ({ page }) => {
  await openShell(page, "?lang=en");
  await tell(page, "Go through my morning");
  await fourComponents(page);
  const card = page.locator(".turn-card");
  await expect(card).toBeVisible();
  // The line she took in comes first: typed on the talk line, so what the person wrote.
  await expect(card.locator(".turn-line")).toHaveText("You wrote “Go through my morning”");
  expect(await rows(page)).toEqual([
    ["Mail", "done"],
    ["Files", "working"],
    ["Notes", "needs"],
    ["Calendar", "failed"],
  ]);
  // A failure says what failed, and why on a line of its own.
  const failed = card.locator("[data-state=failed]");
  await expect(failed.locator(".turn-say")).toHaveText("Today's events failed");
  await expect(failed.locator(".turn-why")).toHaveText("the calendar is offline");
  await expect(card.locator("[data-act=review]")).toHaveText("Review");
  await expect(card.locator(".turn-answer")).toHaveText(
    "Two new messages, and your Downloads are next.",
  );
  // Every row can be reached by keyboard and names its component and state.
  await expect(card.locator(".turn-row-main").nth(2)).toHaveAttribute(
    "aria-label",
    "Notes: Needs your answer",
  );
  // Among the rows the star marks only the one at work (the dot after it is the approval's).
  const marked = await card
    .locator(".turn-row .turn-mark")
    .evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)"),
    );
  expect(marked).toEqual([true, true, false]);
  // The last line while she works: the star, how long, and Stop. No count of rows over.
  const working = card.locator(".turn-working");
  await expect(working).toBeVisible();
  await expect(working.locator(".turn-working-text")).toHaveText(/^Eris is still working · \d+ s$/);
  expect(
    await working
      .locator(".turn-mark")
      .evaluate((el) => getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)"),
  ).toBe(true);
  await expect(card.locator(".turn-count")).toHaveCount(0);
  await shot(page, "1-four-components");

  await working.locator(".turn-stop").click();
  await step(page, 400);
  await step(page, 1600);
  await expect(card).toHaveAttribute("data-outcome", "stopped");
  await expect(working).toBeHidden();
  expect(await rows(page)).toEqual([
    ["Mail", "done"],
    ["Files", "sent"],
    ["Notes", "sent"],
    ["Calendar", "failed"],
  ]);
  await expect(card.locator("[data-state=sent] .turn-say").first()).toHaveText(
    "Sent; cannot be taken back",
  );
  // A stop is the person's; she does not look as if something went wrong.
  await expect(page.locator(".eris")).not.toHaveAttribute("data-state", "oops");
});

test("a turn that ends keeps its rows and answer, and its working line goes", async ({ page }) => {
  await openShell(page, "?lang=en");
  await tell(page, "Go through my morning");
  await page.evaluate(() => {
    const turn = window.__shell.bridge.fake.turn();
    const files = { callId: "c1", command: "endue.files.list", provider: "endue.files" };
    const mail = { callId: "c2", command: "endue.mail.latest", provider: "endue.mail" };
    turn?.step({ kind: "tool", ...files, title: "List Downloads" });
    turn?.step({ kind: "tool-result", ...files, ok: true });
    turn?.step({ kind: "tool", ...mail, title: "Latest mail" });
    turn?.step({ kind: "tool-result", ...mail, ok: true });
    turn?.answer("Your Downloads hold three new files, and two messages wait in your mail.");
    turn?.end();
  });
  await step(page, 1600);
  await step(page, 1600);
  const card = page.locator(".turn-card");
  await expect(card).toHaveAttribute("data-outcome", "done");
  await expect(card.locator(".turn-working")).toBeHidden();
  await expect(card.locator(".turn-fold")).toHaveCount(0);
  await expect(card).not.toContainText(/Done · \d+ steps/);
  await expect(card.locator(".turn-rows")).toBeVisible();
  expect(await rows(page)).toEqual([
    ["Files", "done"],
    ["Mail", "done"],
  ]);
  await expect(card.locator(".turn-answer")).toHaveText(
    "Your Downloads hold three new files, and two messages wait in your mail.",
  );
  // Her answer shows once: in her answer place (ADR 0875), which her turn's card leaves it to.
  const shown = (selector: string) =>
    page.locator(selector).getByText("Your Downloads hold").filter({ visible: true });
  await expect(shown(".eris-answers")).toHaveCount(1);
  await expect(shown(".eris-said")).toHaveCount(0);
  await shot(page, "2-ended");
  // Escape closes her card, the turn's with it.
  await card.locator(".turn-row-main").first().focus();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});

test("with reduced motion and on the narrowest desk the card holds", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShell(page, "?lang=en");
  await tell(page, "Go through my morning");
  await fourComponents(page);
  const card = page.locator(".eris-said");
  await expect(page.locator(".turn-card")).toBeVisible();
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(1024 - 16);
  }
  const moving = await page
    .locator(".turn-row[data-state=working] .turn-mark, .turn-working .turn-mark")
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).animationName));
  expect(moving).toEqual(["none", "none"]);
  await shot(page, "3-narrow");
});

test("a long turn stays in her card: its body scrolls, its working line stays", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await tell(page, "Close every window on my desk");
  // Thirty windows closed one after another, as on the person's desk: more rows than her card holds.
  await page.evaluate(() => {
    const turn = window.__shell.bridge.fake.turn();
    if (!turn) throw new Error("no turn held");
    for (let i = 0; i < 30; i++) {
      const close = {
        callId: `c${i}`,
        command: "desk.windows.close",
        provider: `endue.app${i}`,
        title: "Close window",
      };
      turn.step({ kind: "tool", ...close });
      turn.step({ kind: "tool-result", ...close, ok: true });
    }
    turn.answer("I closed every window.");
  });
  await step(page, 1200);
  await step(page, 600);
  const said = page.locator(".eris-said");
  const card = page.locator(".turn-card");
  const body = card.locator(".turn-body");
  await expect(card).toBeVisible();
  await expect(card.locator(".turn-row")).toHaveCount(30);
  // Nothing of the card draws below her card's box, and the working line with Stop is in it.
  const inside = await page.evaluate(() => {
    const box = (s: string) => (document.querySelector(s) as HTMLElement).getBoundingClientRect();
    const frame = box(".eris-said");
    const parts = [".turn-card", ".turn-body", ".turn-working", ".turn-stop"].map(box);
    return parts.every((r) => r.bottom <= frame.bottom + 0.5 && r.top >= frame.top - 0.5);
  });
  expect(inside).toBe(true);
  await expect(card.locator(".turn-stop")).toBeInViewport();
  // The body scrolls, kept at its foot while she works.
  const scroll = () =>
    body.evaluate((el) => ({
      scrolls: el.scrollHeight > el.clientHeight,
      atFoot: el.scrollHeight - el.scrollTop - el.clientHeight < 2,
    }));
  expect(await scroll()).toEqual({ scrolls: true, atFoot: true });
  const height = await said.evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(800);
  await shot(page, "6-long-turn");
});

test("the next line keeps her previous answer apart, above it (#1479)", async ({ page }) => {
  await openShell(page, "?lang=en");
  await tell(page, "What does flip mean?");
  await page.evaluate(() => {
    const turn = window.__shell.bridge.fake.turn();
    const look = { callId: "c1", command: "endue.files.list", provider: "endue.files" };
    turn?.step({ kind: "tool", ...look, title: "List Downloads" });
    turn?.step({ kind: "tool-result", ...look, ok: true });
    turn?.answer(
      "“Flip” means to turn something over. A Galaxy Z Flip is a phone that folds top to bottom.",
    );
    turn?.end();
  });
  await step(page, 1600);
  await step(page, 1600);
  const card = page.locator(".turn-card");
  await expect(card).toHaveAttribute("data-outcome", "done");
  // The next line: her last answer moves apart under "Previous answer"; the new one is still to come.
  await tell(page, "Hi, what's the weather today?");
  await expect(card).toBeVisible();
  const before = card.locator(".turn-before");
  await expect(before).toBeVisible();
  await expect(before.locator(".turn-before-head")).toHaveText(
    "Previous answer “What does flip mean?”",
  );
  await expect(before.locator(".turn-before-answer")).toContainText("A Galaxy Z Flip");
  await expect(card.locator(".turn-line")).toHaveText("You wrote “Hi, what's the weather today?”");
  await expect(card.locator(".turn-answer")).toBeHidden();
  await expect(card.locator(".turn-working-text")).toHaveText(/^Eris is thinking · \d+ s$/);
  // Muted and apart: text-muted words over a hairline, no surface of its own.
  const look = await before.evaluate((el) => {
    const s = getComputedStyle(el);
    const words = getComputedStyle(el.querySelector(".turn-before-answer") as Element);
    return {
      border: s.borderBottomStyle,
      background: s.backgroundColor,
      lines: Math.round(
        (el.querySelector(".turn-before-answer") as HTMLElement).getBoundingClientRect().height /
          Number.parseFloat(words.lineHeight),
      ),
    };
  });
  expect(look.border).toBe("solid");
  expect(look.background).toBe("rgba(0, 0, 0, 0)");
  expect(look.lines).toBeLessThanOrEqual(2);
  await shot(page, "4-previous-thinking");
  await page.evaluate(() => {
    const turn = window.__shell.bridge.fake.turn();
    turn?.answer("It is sunny in Seoul today, with a high of 4 degrees.");
    turn?.end();
  });
  await step(page, 1600);
  await expect(card.locator(".turn-answer")).toHaveText(
    "It is sunny in Seoul today, with a high of 4 degrees.",
  );
  await expect(before).toBeVisible();
  await shot(page, "5-previous-answered");
});
