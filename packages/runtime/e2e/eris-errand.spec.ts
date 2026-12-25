import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// How Eris works a line, end to end (ADR 0089, ADR 0271, ADR 0275, ADR 0408): a trail carries the
// line from the talk line into her, she takes it in and reads it, her ring turning, and only then does an errand
// leave: a labelled spark in her gold, heading the thread of her work to the app's window (drawn on
// the desk's thread canvas, never over a window: ADR 0760), which glows in the star's colour from
// the moment the spark lands until the app answers, and the answer flies back to her in the star's
// colour. A line that runs nothing lights no window.
test.use({ viewport: DESK });

/** How long the line's trail flies into her (trail.ts's FLIGHT_MS) and how long she reads it (READ_MS). */
const FLIGHT = 720;
const READ = 480;
/**
 * One leg of an errand (LEG_MS), how long its spark stays at the window at least (DWELL_MS), and
 * how long a window's glow takes to come (GLOW_IN_MS).
 */
const LEG = 640;
const DWELL = 520;
const GLOW_IN = 240;

/** Say `text` to Eris on the talk line, as a person does; the clock stands still. */
async function tell(page: Page, text: string): Promise<void> {
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  // The last choice says it to Eris.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
}

/** The star's colour as the theme in force has it, as a computed colour. */
const star = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--desk-star)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });

/** A computed colour's red, green and blue in 8 bits: `rgb()` as it is, `color(srgb ...)` scaled. */
const rgb = (colour: string) => {
  const [r = 0, g = 0, b = 0] = (colour.match(/[\d.]+/g) ?? []).map(Number);
  const byte = (v: number) => Math.round(colour.startsWith("color(") ? v * 255 : v);
  return [byte(r), byte(g), byte(b)];
};

/** Every window lit at this moment, by the store the compositor reads. */
const lit = (page: Page) =>
  page.evaluate(() => window.__shell.desk.store.get().erisWindows.map((w) => w.id));
/** The phase of each thread the desk's canvas draws (`data-ways`: `id>x,y:phase`). */
const phases = async (page: Page) =>
  ((await page.locator("canvas.eris-threads").getAttribute("data-ways")) ?? "")
    .split(" ")
    .filter(Boolean)
    .map((way) => way.slice(way.lastIndexOf(":") + 1));
/**
 * Where the canvas's one thread ends, in the page, and how many of its dots lie inside window
 * `id` and outside it.
 */
const drawn = (page: Page, id: string) =>
  page.evaluate((window) => {
    const canvas = document.querySelector<HTMLCanvasElement>("canvas.eris-threads");
    const section = document.querySelector(`.surface[data-surface="${window}"]`);
    if (!canvas || !section) return undefined;
    const c = canvas.getBoundingClientRect();
    const w = section.getBoundingClientRect();
    const [x = 0, y = 0] =
      (canvas.dataset.ways ?? "").split(">")[1]?.split(":")[0]?.split(",") ?? [];
    const scale = canvas.width / c.width;
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    let inside = 0;
    let outside = 0;
    for (let i = 3; pixels && i < pixels.length; i += 4) {
      if (!pixels[i]) continue;
      const px = ((i - 3) / 4) % canvas.width;
      const py = Math.floor((i - 3) / 4 / canvas.width);
      const at = { x: c.left + px / scale, y: c.top + py / scale };
      const inWindow = at.x > w.left && at.x < w.right && at.y > w.top && at.y < w.bottom;
      if (inWindow) inside += 1;
      else outside += 1;
    }
    return { end: { x: c.left + Number(x), y: c.top + Number(y) }, inside, outside };
  }, id);
/** What Eris is at with a line (`data-mind`): reading, waiting, or nothing. */
const mind = (page: Page) =>
  page.evaluate(() => document.querySelector<HTMLElement>(".eris")?.dataset.mind ?? null);
/** For a person to see the flow: ERIS_SHOTS=<dir> keeps a picture of each moment. */
const shot = async (page: Page, name: string) => {
  const dir = process.env.ERIS_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

/**
 * The calendar's window, opened on the desktop in front (the morning desk's first is empty) and put
 * in use, and the surface it shows, which names what an errand to it goes to.
 */
async function windowInUse(page: Page): Promise<{ id: string; app: string }> {
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.shell.open-calendar"));
  await step(page, 16);
  const section = page.locator('.surface[data-surface="calendar"]');
  await expect(section).toBeVisible();
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.windows.focus", { window: "calendar" }),
  );
  await step(page, 16);
  return { id: "calendar", app: "calendar" };
}

test.beforeEach(async ({ page }) => {
  await openShell(page);
  await step(page, 16);
});

test("a line that runs nothing flies into her, she reads it and answers, and no window lights", async ({
  page,
}) => {
  const { id } = await windowInUse(page);
  await step(page, 16);
  const seen = new Set<string>();
  const look = async () => {
    for (const w of await lit(page)) seen.add(w);
    expect(await page.locator(".errand, .is-eris-visiting").count()).toBe(0);
    expect(await phases(page)).toEqual([]);
  };

  await tell(page, "what is this");
  await step(page, 320);
  await look();
  // The line is still on its way into her: its text has faded where it stood, its trail flies.
  await expect(page.locator(".absorb")).toHaveCount(0);
  await expect(page.locator('.trail[data-tone="star"]')).toHaveCount(1);
  expect(await mind(page)).toBeNull();
  await step(page, FLIGHT - 320 + 32);
  // It is in her: she reads it, her ring turning in the star's colour, and the arrival's ring shows.
  expect(
    await page.locator(".trail-ring").evaluate((el) => Number(getComputedStyle(el).opacity)),
  ).toBeGreaterThan(0);
  expect(await mind(page)).toBe("reading");
  const ring = page.locator(".eris .eris-mind");
  await expect(ring).toHaveAttribute("aria-hidden", "true");
  const arc = page.locator(".eris .eris-mind-arc").first();
  expect(rgb(await arc.evaluate((el) => getComputedStyle(el).stroke))).toEqual(
    rgb(await star(page)),
  );
  expect(
    await page
      .locator(".eris .eris-mind-turn")
      .first()
      .evaluate((el) => getComputedStyle(el).animationPlayState),
  ).toBe("running");
  await look();
  await shot(page, "1-reading");

  // She answers once she has read it; her ring goes, and no window was lit at any time.
  await step(page, READ + 32);
  await look();
  expect(await mind(page)).toBeNull();
  await step(page, 600);
  await expect(page.locator(".soul-live")).toHaveText(/what is this/);
  expect([...seen], `window ${id} is in use, but she ran nothing on it`).toEqual([]);
});

test("an errand leaves once the line is read, its window glows while the app works, and the answer flies back", async ({
  page,
}) => {
  const { id, app } = await windowInUse(page);
  // Her brain runs one command of the window's app and waits for the test to let it answer.
  await page.evaluate((provider) => {
    const { bridge } = window.__shell;
    const hold = window as unknown as { __answer?: () => void };
    bridge.brain.say = async (_text, onStep) => {
      const call = { callId: "call-1", command: `${provider}.read`, provider, title: "Read" };
      onStep?.({ kind: "tool", ...call });
      await new Promise<void>((answer) => {
        hold.__answer = answer;
      });
      onStep?.({ kind: "tool-result", ...call, ok: true });
      return { text: "It is tidy now." };
    };
  }, app);
  await step(page, 16);
  const section = page.locator(`.surface[data-surface="${id}"]`);

  await tell(page, "tidy this window");
  await step(page, FLIGHT + 32);
  // The line is in her and she reads it: nothing has left her yet, not even a thread.
  expect(await mind(page)).toBe("reading");
  await expect(page.locator(".errand")).toHaveCount(0);
  expect(await phases(page)).toEqual([]);
  expect(await lit(page)).toEqual([]);

  await step(page, READ + 32);
  // The errand leaves her for the window, labelled with the app, along a thread. (The fixture's
  // clock runs a step's frames before what waits on them: each wait ends in a step of its own.)
  const errand = page.locator(`.errand[data-provider="${app}"]`);
  await expect(errand).toHaveAttribute("role", "status");
  await expect(errand).toHaveAttribute("data-leg", "out");
  await expect(errand.locator(".errand-label small")).toHaveText("Read");
  // The canvas draws on its next frame: the thread leaves her with the spark, not before.
  await step(page, 16);
  expect(await phases(page), "her thread grows out with the spark").toEqual(["out"]);
  expect(await mind(page)).toBe("waiting");
  // Not lit before the spark lands.
  expect(await lit(page)).toEqual([]);
  await step(page, LEG / 2);
  // The spark leads a trail: three followers behind it, fainter the further back (ADR 0408).
  const followers = await page
    .locator(".errand-follower")
    .evaluateAll((dots) => dots.map((d) => Number(getComputedStyle(d).opacity)));
  expect(followers).toHaveLength(3);
  expect(followers[0]).toBeGreaterThan(followers[2] ?? 1);
  await shot(page, "2-request-out");

  await step(page, LEG / 2 + 32);
  await step(page, GLOW_IN + 32);
  // There: the window glows while the app works, and the marks stand still. It is the window the
  // person is using, so it glows only faintly (ADR 0760).
  await expect(errand).toHaveAttribute("data-leg", "there");
  expect(await phases(page)).toEqual(["on"]);
  expect(await lit(page)).toEqual([id]);
  await expect(section).toHaveClass(/is-eris-visiting/);
  expect(await section.evaluate((el) => el.style.getPropertyValue("--eris-glow"))).toBe("0.3");
  await shot(page, "3-window-working");
  // The spark and its thread meet the window on its border, not in its middle, and stay on it as
  // the window moves.
  const onBorder = () =>
    page.evaluate((window) => {
      const s = document.querySelector(".errand")?.getBoundingClientRect();
      const w = document
        .querySelector(`.surface[data-surface="${window}"]`)
        ?.getBoundingClientRect();
      if (!s || !w) return "missing";
      const x = s.left + s.width / 2;
      const y = s.top + s.height / 2;
      const inX = x >= w.left - 1 && x <= w.right + 1;
      const inY = y >= w.top - 1 && y <= w.bottom + 1;
      const edge = Math.min(...[x - w.left, w.right - x, y - w.top, w.bottom - y].map(Math.abs));
      return inX && inY && edge < 1.5 ? "on its border" : `${x.toFixed(1)},${y.toFixed(1)}`;
    }, id);
  expect(await onBorder()).toBe("on its border");
  // Her thread ends where the spark is, and not one of its dots is drawn over the window.
  const thread = await drawn(page, id);
  const at = await page.locator(".errand").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  expect(Math.hypot((thread?.end.x ?? 0) - at.x, (thread?.end.y ?? 0) - at.y)).toBeLessThan(1.5);
  expect(thread?.outside, "the thread is drawn over the open desk").toBeGreaterThan(0);
  expect(thread?.inside, "and nothing of it over the window").toBe(0);
  await section.evaluate((el) => {
    el.style.translate = "-120px 90px";
  });
  await step(page, 32);
  expect(await onBorder(), "after the window moved").toBe("on its border");
  await section.evaluate((el) => {
    el.style.translate = "";
  });
  await step(page, 32);

  // The app answers: once the spark has stayed its moment, the answer flies back to her in the
  // star's colour.
  await page.evaluate(() => (window as unknown as { __answer?: () => void }).__answer?.());
  await step(page, 32);
  await expect(errand).toHaveAttribute("data-leg", "there");
  await step(page, DWELL);
  await expect(errand).toHaveAttribute("data-leg", "back");
  const spark = await errand
    .locator(".errand-spark")
    .evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(spark, "the answer is drawn in the star's colour").toContain("radial-gradient");
  await step(page, LEG / 2);
  await shot(page, "4-answer-back");

  // Home: she takes it in, the window goes dark, and she says her answer.
  await step(page, LEG / 2 + 32);
  await expect(page.locator(".errand")).toHaveCount(0);
  await step(page, 600);
  expect(await lit(page)).toEqual([]);
  expect(await phases(page), "her thread has run back to her").toEqual([]);
  await expect(section).not.toHaveClass(/is-eris-visiting/);
  expect(await mind(page)).toBeNull();
  await expect(page.locator(".soul-live")).toHaveText("It is tidy now.");
});

test("the window the person is using glows only faintly, and fully once focus leaves it", async ({
  page,
}) => {
  const { id, app } = await windowInUse(page);
  await page.evaluate((provider) => {
    const { bridge } = window.__shell;
    bridge.brain.say = async (_text, onStep) => {
      const call = { callId: "call-1", command: `${provider}.read`, provider, title: "Read" };
      onStep?.({ kind: "tool", ...call });
      await new Promise<void>(() => {});
      return { text: "" };
    };
  }, app);
  await step(page, 16);
  await tell(page, "tidy this window");
  await step(page, FLIGHT + 32);
  await step(page, READ + 32);
  await step(page, LEG + 32);
  await step(page, GLOW_IN + 32);
  const glow = () =>
    page
      .locator(`.surface[data-surface="${id}"]`)
      .evaluate((el) => el.style.getPropertyValue("--eris-glow"));
  expect(await glow()).toBe("0.3");
  // The person turns away from it: she is still at it, and it glows fully.
  await page.evaluate(() => window.__shell.desk.store.set({ focused: null }));
  await step(page, GLOW_IN + 32);
  expect(await glow()).toBe("1");
  expect(await lit(page)).toEqual([id]);
});

test("an app without a window: the spark waits beside her and no window lights", async ({
  page,
}) => {
  await tell(page, "check my mail");
  await step(page, FLIGHT + 32);
  await step(page, READ + 32);
  // Mail has no window here: its spark waits beside her, and no thread crosses the desk.
  const errand = page.locator('.errand[data-provider="endue.mail"]');
  await expect(errand.locator(".errand-label")).toHaveText("MailLatest mail");
  expect(await phases(page)).toEqual([]);
  expect(await lit(page)).toEqual([]);
  // Out, a stay, then home: each leg waits for the one before it, so the clock runs in steps.
  await step(page, LEG + 32);
  await step(page, DWELL + 32);
  await expect(errand).toHaveAttribute("data-leg", "back");
  await step(page, LEG + 64);
  await expect(page.locator(".errand")).toHaveCount(0);
  await step(page, 100);
  // She answered once the spark was home.
  const said = await page.evaluate(() => window.__shell.desk.store.get().eris.saying);
  expect(said).toContain("2 new messages");
});

test("with reduced motion she reads the line at once, nothing flies and no ring closes", async ({
  page,
}) => {
  await openShell(page, "?reduced=1");
  await step(page, 16);
  await tell(page, "check my mail");
  await step(page, 16);
  await expect(page.locator(".errand")).toHaveCount(0);
  // The line fades where it was; then the errand is beside her and home at once.
  await step(page, 240);
  await step(page, 16);
  await expect(page.locator(".errand")).toHaveCount(0);
  await expect(page.locator(".is-eris-visiting")).toHaveCount(0);
  expect(
    await page.locator(".eris .eris-intake").evaluate((el) => (el as SVGElement).style.transform),
  ).toBe("");
  await step(page, 100);
  const said = await page.evaluate(() => window.__shell.desk.store.get().eris.saying);
  expect(said).toContain("2 new messages");
});
