import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

// What the person hands Eris with the next line (ED-12, ADR 0485): a file dropped on the bottom
// zone and a picture pasted into the talk line show as chips above it; one removed stays home, and
// Send carries the rest to brain.say with the line.
test.use({ viewport: DESK });

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** Record each brain.say's line and attachments in `window.__said`. */
async function record(page: Page) {
  await page.evaluate(() => {
    const brain = window.__shell.bridge.brain;
    const say = brain.say.bind(brain);
    const said: { text: string; attachments: unknown }[] = [];
    (window as unknown as { __said: typeof said }).__said = said;
    brain.say = (text, onStep, desk, turn, attachments) => {
      said.push({ text, attachments });
      return say(text, onStep, desk, turn, attachments);
    };
  });
}

const chips = (page: Page) => page.locator(".attach-chip .attach-name");

test("a dropped file and a pasted picture go with the next line, a removed one does not", async ({
  page,
}) => {
  await openShell(page);
  await record(page);

  // A file dropped on the bottom third of the desk.
  await page.evaluate(() => {
    const drag = new DataTransfer();
    drag.items.add(new File(["- milk\n- eggs\n"], "list.txt", { type: "text/plain" }));
    const at = { clientX: 720, clientY: 860, bubbles: true, cancelable: true, dataTransfer: drag };
    window.dispatchEvent(new DragEvent("dragover", at));
    window.dispatchEvent(new DragEvent("drop", at));
  });
  await expect(chips(page)).toHaveText(["list.txt"]);

  // A picture pasted into the talk line.
  await page.locator("#composer-input").focus();
  await page.evaluate((png) => {
    const clip = new DataTransfer();
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    clip.items.add(new File([bytes], "pasted.png", { type: "image/png" }));
    const paste = new ClipboardEvent("paste", {
      clipboardData: clip,
      bubbles: true,
      cancelable: true,
    });
    document.querySelector("#composer-input")?.dispatchEvent(paste);
  }, PNG);
  await expect(chips(page)).toHaveText(["list.txt", "pasted.png"]);

  // The list stays home.
  await page.getByRole("button", { name: /list\.txt/ }).click();
  await expect(chips(page)).toHaveText(["pasted.png"]);

  await page.locator("#composer-input").focus();
  await page.keyboard.type("what is in this picture?");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __said: unknown[] }).__said.length))
    .toBe(1);
  const said = await page.evaluate(
    () => (window as unknown as { __said: { text: string; attachments: unknown }[] }).__said[0],
  );
  expect(said?.text).toBe("what is in this picture?");
  expect(said?.attachments).toEqual([{ name: "pasted.png", mediaType: "image/png", data: PNG }]);
  await expect(chips(page)).toHaveCount(0);
});
