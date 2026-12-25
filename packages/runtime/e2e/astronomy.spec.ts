import { expect, test } from "@playwright/test";

test("opens the solar system, explores a moon and carries one clock through Korean calendars and solar terms", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(
    "/desk.html?astronomy=1&init=" +
      encodeURIComponent(JSON.stringify({ "desk.language": "ko", "desk.theme.scheme": "dark" })),
  );
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  await page.evaluate(() =>
    window.__desk.runtime.commands.run("desk.apps.open", { app: "endue.astronomy" }),
  );
  await expect
    .poll(() => page.evaluate(() => window.__desk.runtime.commands.has("endue.astronomy.open")))
    .toBe(true);
  await page.evaluate(() => window.__desk.runtime.commands.run("endue.astronomy.open"));
  const surface = page.locator('[data-surface="endue.astronomy"]');
  await surface.evaluate((el: HTMLElement) => {
    el.style.flexBasis = "980px";
    el.style.height = "760px";
  });
  const frame = surface.locator("iframe").contentFrame();
  await expect(frame.locator("#body-name")).toHaveText("지구");
  await expect(frame.locator("#chart .target")).toHaveCount(9);
  await frame.getByRole("button", { name: "일시 정지", exact: true }).click();
  await frame.getByRole("button", { name: "재생", exact: true }).waitFor();
  const paused = await frame.locator("#current-time").getAttribute("datetime");
  await frame.locator("#rate").selectOption("86400");
  await frame.locator("#reverse").click();
  await expect(frame.locator("#current-time")).toHaveAttribute("datetime", paused ?? "");
  await frame.locator("main").screenshot({ path: info.outputPath("solar-system.png") });
  const openPortrait = frame.getByRole("button", { name: "지구 관측 사진 확대" });
  await expect(frame.locator("#chart image")).toHaveCount(9);
  await openPortrait.click();
  const viewer = frame.getByRole("dialog");
  const photo = viewer.locator("#portrait-photo");
  for (const body of ["지구", "화성", "목성", "토성", "천왕성", "해왕성", "태양", "수성", "금성"]) {
    await expect(viewer.getByRole("heading")).toHaveText(body);
    await photo.evaluate(async (image: HTMLImageElement) => image.decode());
    expect(await photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(
      500,
    );
    if (body === "토성") {
      await viewer.screenshot({ path: info.outputPath("saturn-observation.png") });
      await viewer.getByRole("button", { name: "원본 크기로 보기" }).click();
      expect(
        await viewer
          .locator("#portrait-viewport")
          .evaluate((el) => el.scrollWidth > el.clientWidth),
      ).toBe(true);
    }
    await viewer.getByRole("button", { name: "다음 천체" }).click();
  }
  await expect(viewer.getByRole("heading")).toHaveText("지구");
  await page.keyboard.press("ArrowLeft");
  await expect(viewer.getByRole("heading")).toHaveText("금성");
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(openPortrait).toBeFocused();
  await frame.locator("#play").click();
  await expect
    .poll(async () =>
      Date.parse((await frame.locator("#current-time").getAttribute("datetime")) ?? ""),
    )
    .toBeLessThan(Date.parse(paused ?? ""));
  await frame.locator("#play").click();
  await frame.locator("#search").fill("유로파");
  await frame.locator("#body").selectOption("m-502");
  await expect(frame.locator("#system-title")).toHaveText("목성 주위");
  await expect(frame.locator("#portrait")).toBeHidden();
  await expect(frame.locator("#body-facts")).toContainText("목성");
  await frame.locator("#home").click();
  await frame.locator("#explore").click();
  await expect(frame.locator("#body option")).toHaveCount(116);
  await frame.locator("#time-settings summary").click();
  // Opened, the settings take the clock's date, and would take it over what is typed before.
  await expect(frame.locator("#lunar-year")).toHaveValue(/\d/);
  await frame.locator("#zone").selectOption("Asia/Seoul");
  await frame.locator("#date-mode").selectOption("lunar");
  await frame.locator("#lunar-year").fill("2023");
  await frame.locator("#lunar-month").fill("2");
  await frame.locator("#lunar-day").fill("1");
  await frame.locator("#lunar-leap").check();
  await frame.locator("#jump button").click();
  await expect(frame.locator("#current-time")).toHaveAttribute(
    "datetime",
    "2023-03-22T03:00:00.000Z",
  );
  await frame.locator('[data-tab="calendars"]').click();
  await expect(frame.locator("#calendar-dates")).toContainText("윤2월");
  await frame.locator("main").screenshot({ path: info.outputPath("calendars.png") });
  await frame.locator('[data-tab="terms"]').click();
  await expect(frame.locator("#term-list button")).toHaveCount(24);
  await frame.locator('[data-term="18"]').click();
  await expect(frame.locator("#term-title")).toHaveText("현재 절기 · 동지");
  await frame.locator("#now").click();
  await expect(frame.locator("#rate")).toHaveValue("1");
  await expect(frame.locator("#reverse")).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.light"));
  await expect(frame.locator("html")).toHaveAttribute("data-scheme", "light");
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.motion"));
  await expect(frame.locator("html")).toHaveAttribute("data-motion", "reduce");
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.contrast"));
  await expect(frame.locator("html")).toHaveAttribute("data-contrast", "high");
  await frame.locator('[data-tab="orbits"]').click();
  await surface.locator("iframe").evaluate((el) => {
    el.style.width = "360px";
    el.style.maxWidth = "360px";
  });
  await expect
    .poll(() => frame.locator("html").evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
  await frame.locator(".import summary").click();
  const elements = Object.entries({
    a: "3",
    e: "0.2",
    i: "8",
    om: "40",
    w: "52",
    ma: "60",
    per: "1900",
  }).map(([name, value]) => ({ name, value }));
  const record = {
    object: { des: "sample", fullname: "Example asteroid", kind: "an" },
    orbit: { equinox: "J2000", epoch: "2451545", elements },
  };
  await frame.locator("#import-file").setInputFiles({
    name: "asteroid.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(record)),
  });
  await expect(frame.locator("#body-name")).toHaveText("Example asteroid");
  await expect(frame.locator('[data-body="sb-sample"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
