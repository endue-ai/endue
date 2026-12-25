import { expect, type Frame, type Page, test } from "@playwright/test";
import {
  answer,
  answerMicrophone,
  NOT_NOW,
  open,
  run,
  stored,
  until,
  untilSaid,
  untilScene,
} from "./first-run";

// "Start as suggested" (ADR 0809): where the desk tells what this computer has, a card of what Eris
// would switch on follows the microphone question as a question of its own (ADR 0997), so neither
// answer to the first throws the second away. The fixture's ?setup serves the desk's commands and
// keeps what the first run asked of them.

const START = "Start as suggested";
const NONE = "Switch nothing on";
const CARD = "What Eris would set up";

const asked = (page: Page) => page.evaluate(() => window.__deskSetup ?? []);

/** From before the microphone question: answer it, and wait for the card's two answers. */
async function card(page: Page, frame: Frame, microphone?: string) {
  await answerMicrophone(page, frame, microphone);
  await untilScene(page, frame, "setup");
  await until(page, frame.getByRole("button", { name: START }));
  return frame.getByRole("region", { name: CARD });
}

test.describe("first run, start as suggested", () => {
  test("the microphone is one question and the card the next: one press keeps its choice", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=found");
    await untilScene(page, frame, "microphone");
    // Only the microphone is asked first: no card stands under her question.
    await until(page, frame.getByRole("button", { name: "Use my microphone" }));
    await expect(frame.getByRole("region", { name: CARD })).toHaveCount(0);
    await expect(frame.getByRole("button", { name: START })).toHaveCount(0);

    const shown = await card(page, frame);
    await expect(frame.locator("html")).toHaveAttribute("data-microphone", "on");
    await expect(frame.locator("#live")).toContainText("Thanks. I'm listening.");
    await expect(frame.locator("#live")).toContainText(
      "Here's what I'd switch on. Is that all right?",
    );
    await expect(shown).toContainText("Agents on this computer");
    await expect(shown).toContainText("Codex");
    await expect(shown).toContainText("Ready for tasks");
    const group = shown.getByRole("group", { name: "Features to turn on" });
    // Each is the design system's switch, on as the card suggests.
    await expect(group.getByRole("switch")).toHaveCount(4);
    for (const words of [
      "Answer when you say my name",
      "Open when the computer starts",
      "Morning briefing at 07:00",
      "Set up 3 system permissions together afterwards",
    ]) {
      await expect(group.getByRole("switch", { name: words })).toBeChecked();
    }
    await expect(shown.locator("input.desk-check")).toHaveCount(4);
    // The two answers: the one she recommends is the group's only filled button.
    await expect(frame.locator("#edge button")).toHaveText([START, NONE]);
    await expect(frame.locator("#edge .desk-btn-primary")).toHaveText([START]);

    // Turning one off says the press keeps what is chosen; turning it back says "as suggested".
    const login = group.getByRole("switch", { name: "Open when the computer starts" });
    await login.uncheck();
    await expect(frame.getByRole("button", { name: "Start with these" })).toBeVisible();
    await login.check();
    await expect(frame.getByRole("button", { name: START })).toBeVisible();
    await login.uncheck();
    await frame.getByRole("button", { name: "Start with these" }).click();

    await expect(shown).toHaveCount(0);
    await expect
      .poll(() => asked(page))
      .toEqual([["apply", { hey: true, login: false, briefing: true, walk: true }]]);
    await untilScene(page, frame, "hey");
    await expect
      .poll(() => stored(page, "first-run"))
      .toMatchObject({ setup: { hey: true }, micAsked: true, listening: true });
  });

  test("offers the developer tools and keeps the choice", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=found&devtools=3");
    const shown = await card(page, frame);
    const tools = "Get developer tools (Docker, Docker Studio and 1 more)";
    await expect(shown.getByRole("switch", { name: tools })).toBeChecked();
    await frame.getByRole("button", { name: START }).click();
    await expect(shown).toHaveCount(0);
    await expect
      .poll(() => asked(page))
      .toEqual([["apply", { hey: true, login: true, briefing: true, walk: true, devtools: true }]]);
  });

  // The card used to ride on the microphone's answer: Not now threw every choice away.
  test("Not now on the microphone keeps the card: her name is not offered, the rest is", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=found");
    const shown = await card(page, frame, NOT_NOW);
    await expect(frame.locator("html")).toHaveAttribute("data-microphone", "off");
    await expect(frame.locator("#live")).toContainText("That's fine. Type to me instead.");
    // She cannot hear her name without the microphone, so the card does not offer it.
    await expect(shown.getByRole("switch")).toHaveCount(3);
    await expect(shown.getByRole("switch", { name: "Answer when you say my name" })).toHaveCount(0);
    await frame.getByRole("button", { name: START }).click();
    await expect
      .poll(() => asked(page))
      .toEqual([["apply", { login: true, briefing: true, walk: true }]]);
    // No name to learn: the sign-in comes next.
    await untilScene(page, frame, "sign-in");
    await expect
      .poll(() => stored(page, "first-run"))
      .toMatchObject({ setup: { hey: false }, listening: false, scene: "sign-in" });
  });

  test("Switch nothing on keeps every switch off, whatever the card showed", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=found&devtools=3");
    const shown = await card(page, frame);
    await frame.getByRole("button", { name: NONE }).click();
    await expect(shown).toHaveCount(0);
    await expect
      .poll(() => asked(page))
      .toEqual([
        ["apply", { hey: false, login: false, briefing: false, walk: false, devtools: false }],
      ]);
    await untilScene(page, frame, "sign-in");
    await expect.poll(() => stored(page, "first-run")).toMatchObject({ setup: { hey: false } });
  });

  test("a computer with nothing that takes work says what would, and still asks", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?setup=none");
    const shown = await card(page, frame);
    await expect(
      shown.getByText(
        "No Codex or Claude Code here yet. Install either one and I can hand it work.",
      ),
    ).toBeVisible();
    // Nothing to walk through and no developer tools: her name, the login item and the briefing.
    await expect(shown.getByRole("switch")).toHaveCount(3);
    await frame.getByRole("button", { name: NONE }).click();
    await expect
      .poll(() => asked(page))
      .toEqual([["apply", { hey: false, login: false, briefing: false }]]);
  });

  test("a desk that tells nothing of itself shows no card, and a pressed answer is asked once", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let frame = await open(page);
    await answerMicrophone(page, frame);
    await untilScene(page, frame, "sign-in");
    await expect(frame.getByRole("region", { name: CARD })).toHaveCount(0);
    await expect.poll(() => asked(page)).toEqual([]);

    // Two presses of the answer, as a double click gives: the desk is asked once.
    frame = await open(page, "?setup=found");
    await card(page, frame);
    await frame.getByRole("button", { name: START }).dblclick();
    await untilScene(page, frame, "hey");
    expect((await asked(page)).filter(([what]) => what === "apply")).toHaveLength(1);
  });

  test("a first run quit at the card asks it again, and not the microphone", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=setup&listening=1&setup=found");
    await untilSaid(page, frame, "Where were we? Right, your desk.");
    await untilScene(page, frame, "setup");
    await until(page, frame.getByRole("button", { name: START }));
    await expect(frame.getByRole("button", { name: "Use my microphone" })).toHaveCount(0);
    await expect(frame.getByRole("region", { name: CARD }).getByRole("switch")).toHaveCount(4);
  });

  // ADR 0998: her question about what she may see is answered once, for the desk as well.
  test("the sources the person chose, and the ones they left out, are told to the desk", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let frame = await open(page, "?resume=desk&setup=found");
    const calendar = frame.getByRole("button", { name: "Calendar" });
    await until(page, calendar);
    await calendar.click();
    await frame.getByRole("button", { name: "Connect 1 and continue" }).click();
    await expect
      .poll(() => asked(page))
      .toEqual([["apply", { sources: { calendar: true, mail: false } }]]);

    // "Later" with nothing chosen is an answer too: both are left out, and said so once.
    frame = await open(page, "?resume=desk&setup=found");
    const later = frame.getByRole("button", { name: "Later" });
    await until(page, later);
    await later.dblclick();
    await expect
      .poll(() => asked(page))
      .toEqual([["apply", { sources: { calendar: false, mail: false } }]]);
    await untilScene(page, frame, "agents");
    expect((await asked(page)).length).toBe(1);
  });

  test("the end switches on what was kept, and says how to reach her without her name", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=task&setup=found&kept=quiet");
    await answer(page, frame, "Type a task", "Plan my week");
    await answer(page, frame, "Name this layout", "Work week");
    await untilScene(page, frame, "outro");
    await untilSaid(page, frame, "When you need me, press me.");
    await expect(frame.locator("#live")).not.toContainText('Say "Hey Eris" anytime.');
    for (let i = 0; i < 40 && (await asked(page)).length === 0; i++) await run(page, 500);
    await expect.poll(() => asked(page)).toEqual([["finish", undefined]]);
  });

  test("her name, said three times, is learned before the first run goes on", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=hey&setup=found&kept=hey");
    await untilScene(page, frame, "hey");
    await untilSaid(page, frame, "Now say my name, “Eris”, three times.");
    await untilSaid(page, frame, "Got it. Call my name and I'll answer.");
    await expect
      .poll(() => asked(page))
      .toEqual([
        ["learn", undefined],
        ["learn", undefined],
        ["learn", undefined],
      ]);
    await untilScene(page, frame, "sign-in");
    expect(await stored(page, "first-run")).toMatchObject({ heyLearned: true, scene: "sign-in" });
  });

  test("two sayings not heard leave her name for when the first run is done", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=hey&setup=found&kept=hey&learn=miss");
    await untilSaid(page, frame, "I'll ask for it again when we're done.");
    expect((await asked(page)).length).toBe(2);
    await untilScene(page, frame, "sign-in");
    expect(await stored(page, "first-run")).toMatchObject({ heyLearned: false });
  });

  test("one saying heard and two missed go on with the one", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=hey&setup=found&kept=hey&learn=once");
    await untilSaid(page, frame, "I'll answer to what I heard.");
    expect((await asked(page)).length).toBe(3);
    await untilScene(page, frame, "sign-in");
    expect(await stored(page, "first-run")).toMatchObject({ heyLearned: false });
  });

  test("Later leaves her name for when the first run is done", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, "?resume=hey&setup=found&kept=hey&learn=wait");
    const later = frame.getByRole("button", { name: "Later" });
    await until(page, later);
    await expect(frame.getByRole("list", { name: "Times I heard my name" })).toBeVisible();
    await expect(frame.getByText("Say “Eris” when you're ready.")).toBeVisible();
    await later.click();
    await untilSaid(page, frame, "I'll ask for it again when we're done.");
    await untilScene(page, frame, "sign-in");
    expect(await stored(page, "first-run")).toMatchObject({ heyLearned: false });
  });
});
