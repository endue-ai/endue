import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

const useScheme = async (page: Page, scheme: string) => {
  await page.evaluate((id) => window.__shell.desk.runtime.commands.run(id), `desk.theme.${scheme}`);
  await expect(page.locator(`[data-scheme=${scheme}]`).first()).toBeAttached();
};

/** A spoken turn of hers until she says her answer: the stub's recogniser hears "Hello Eris". */
async function speak(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    window.__shell.desk.eris.talk();
  });
  const eris = page.locator(".eris");
  await step(page, 16);
  await expect(eris).toHaveAttribute("data-talk", "listening");
  // Nothing is asked before she has an answer to say.
  await expect(page.locator(".eris-voice-offer")).toHaveCount(0);
  await step(page, 2700);
  await expect(eris).toHaveAttribute("data-talk", "thinking");
  await step(page, 1200);
  await step(page, 300);
  await expect(eris).toHaveAttribute("data-talk", "speaking");
  await step(page, 300);
}

test("the first spoken reply asks before the voice is downloaded, and Settings shows the download", async ({
  page,
}, info) => {
  await openShell(page, "?nativeVoice=1&reduced=1");
  await speak(page);
  // She speaks while the question is open.
  const offer = page.getByRole("dialog", { name: "Eris의 자연스러운 음성을 다운로드할까요?" });
  await expect(offer).toBeVisible();
  await expect(page.locator(".eris")).toHaveAttribute("data-talk", "speaking");
  await expect(offer).toContainText("약 2.5GB이며 Hugging Face에서");
  await offer.getByRole("button", { name: "새 음성 모델이 나와도 다시 묻지 않기" }).click();
  await expect(offer).toHaveCount(0);

  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.settings.open", { section: "voice" }),
  );
  const settings = page.locator(".desk-settings");
  const voice = settings.getByRole("combobox", { name: "Eris 음성" });
  const never = settings.getByRole("checkbox", { name: "새 음성 모델이 나와도 다시 묻지 않기" });
  await expect(voice).toHaveValue("system");
  await expect(never).toBeChecked();
  await expect(settings).toContainText("다운로드하지 않았습니다");
  await voice.selectOption("local");
  await expect(voice).toHaveValue("local");
  const amount = settings.locator("[data-key=eris-voice-amount]");
  await expect(amount).toBeVisible();
  await expect(amount).toHaveText("2.5GB 중 1.2GB");
  await expect(never).toBeChecked();
  await never.scrollIntoViewIfNeeded();
  for (const scheme of ["light", "dark"]) {
    await useScheme(page, scheme);
    await page.screenshot({ path: info.outputPath(`voice-settings-${scheme}.png`) });
  }
  await settings.getByRole("button", { name: "다운로드 중지" }).click();
  await expect(voice).toHaveValue("system");
  await expect(amount).toBeHidden();
});

test("the English question fits a narrow light and dark viewport, and not now is not asked again", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 700 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion: "reduce",
      forcedColors: colorScheme === "dark" ? "active" : "none",
    });
    await openShell(page, "?nativeVoice=1&reduced=1&lang=en");
    await useScheme(page, colorScheme);
    await speak(page);
    const offer = page.locator("dialog.eris-voice-offer");
    await expect(offer).toBeVisible();
    await page.screenshot({ path: info.outputPath(`voice-offer-${colorScheme}.png`) });
    const box = await offer.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
    await offer.getByRole("button").first().focus();
    await page.keyboard.press("Tab");
    await expect(offer.getByRole("button").nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(offer).toHaveCount(0);
  }
  await speak(page);
  await expect(page.locator("dialog.eris-voice-offer")).toHaveCount(0);
});
