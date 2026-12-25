// Eris's feed asks for the calendar and the mail as the desk starts (ADR 0625). The two questions
// show by themselves, with nothing pressed, on one sheet (ADR 0998): they once went out before the
// Permissions app's page listened, and whoever asked waited for ever. A row switched off is a no,
// which turns off what reads it, there and in the briefing, so the next start of the desk asks
// nothing for it; the sheet's Allow lasts for the rows left on (ADR 0917), so it does not ask for
// those either.
import { $, browser, expect } from "@wdio/globals";
import { dataFile, inFrame, press, shellReady, waitForData } from "../support/desk";

const PERMISSIONS = "endue.permissions";
/** Longer than the desk must have been clear before the feed asks (SETTLE_MS, 6 s). */
const PAST_THE_QUESTION = 12_000;

/** The question on screen, or "" while none is. */
const question = () =>
  inFrame(PERMISSIONS, async () => {
    const card = $("#prompt");
    return (await card.isDisplayed()) ? card.getText() : "";
  });

/** What each row of the sheet asks for, in order; none while a card of one request shows. */
const rows = () =>
  inFrame(PERMISSIONS, () =>
    browser.execute(() =>
      [...document.querySelectorAll("#prompt-rows label")].map((label) => label.textContent ?? ""),
    ),
  );

/** The feed's switch, and the briefing's part that reads the same. */
const off = (value: unknown) =>
  ["feed.calendar", "briefing.schedule"].every((key) =>
    JSON.stringify(value ?? "").includes(`"desk.eris.${key}":false`),
  );
const reads = (kind: string) => (value: unknown) =>
  JSON.stringify(value ?? "").includes(`"kinds":["${kind}"]`);

describe("the feed's questions at the desk's start", () => {
  it("show by themselves on one sheet; the calendar switched off is a no, and Allow lasts for the mail", async () => {
    await shellReady();
    await browser.waitUntil(async () => (await rows()).length === 2, {
      timeout: 30_000,
      timeoutMsg: "the calendar's and the mail's questions did not come on one sheet",
    });
    const asked = await rows();
    expect(asked[0]).toMatch(/events/i);
    expect(asked[1]).toMatch(/messages/i);
    expect(await question()).toMatch(/asks for 2 permissions/i);
    // A sheet a request has just joined answers nothing for a moment (ADR 0438, ADR 0998).
    await browser.pause(900);
    await inFrame(PERMISSIONS, () => press("#prompt-rows label:nth-of-type(1) input"));
    await browser.waitUntil(async () => /allow the 1 switched on/i.test(await question()), {
      timeoutMsg: "the sheet's Allow did not say that one row is left on",
    });
    await inFrame(PERMISSIONS, () => press("#prompt button[data-answer=always]"));
    await waitForData("store.json", off, "the feed's calendar off, among the person's settings");
    await waitForData("grants.json", reads("message"), "a lasting grant to read messages");
    expect(reads("event")(dataFile("grants.json"))).toBe(false);
    expect(await question()).toBe("");
  });

  it("do not come again at the next start", async () => {
    await browser.reloadSession();
    await shellReady();
    await browser.pause(PAST_THE_QUESTION);
    expect(await question()).toBe("");
  });
});
