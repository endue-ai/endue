import { expect, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

test("first spoken request offers local synthesis and Settings can opt in after never asking", async ({
  page,
}) => {
  await openShell(page, "?nativeVoice=1&reduced=1");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    window.__shell.desk.eris.talk();
  });
  const offer = page.getByRole("dialog", { name: "Eris가 로컬 음성 모델로 답변을 읽을까요?" });
  await expect(offer).toBeVisible();
  await expect(offer).toContainText("이 Mac에서");
  await offer.getByRole("button", { name: "새 음성 모델에 대해 다시 묻지 않기" }).click();
  await expect(offer).toHaveCount(0);
  await step(page, 16);
  await expect(page.locator(".eris")).toHaveAttribute("data-talk", "listening");
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.settings.open"));
  const settings = page.locator(".desk-settings");
  const voice = settings.getByRole("combobox", { name: "Eris 음성" });
  await expect(voice).toHaveValue("system");
  await expect(
    settings.getByRole("checkbox", { name: "새 음성 모델에 대해 다시 묻지 않기" }),
  ).toBeChecked();
  await voice.selectOption("local");
  await expect(voice).toHaveValue("local");
  await expect(
    settings.getByRole("checkbox", { name: "새 음성 모델에 대해 다시 묻지 않기" }),
  ).toBeChecked();
});

test("the English voice dialog fits a narrow light and dark viewport with keyboard choices", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion: "reduce",
      forcedColors: colorScheme === "dark" ? "active" : "none",
    });
    await openShell(page, "?nativeVoice=1&reduced=1&lang=en");
    await page.evaluate(() => window.__shell.desk.eris.talk());
    const offer = page.locator("dialog.eris-voice-offer");
    await expect(offer).toBeVisible();
    const box = await offer.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
    await offer.getByRole("button").first().focus();
    await page.keyboard.press("Tab");
    await expect(offer.getByRole("button").nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(offer).toHaveCount(0);
  }
});
