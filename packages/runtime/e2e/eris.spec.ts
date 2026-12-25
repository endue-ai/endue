import { expect, type FrameLocator, type Page, test } from "@playwright/test";

test("the state command switches Eris between her six poses", async ({ page }) => {
  await page.goto("/onboarding.html?apps=eris");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const frame = page.frameLocator('[data-surface="endue.eris"] iframe');
  await expect(frame.locator("#pose")).toHaveAttribute("data-state", "idle");
  for (const state of ["listening", "thinking", "done", "heads-up", "oops", "idle"]) {
    await page.evaluate(
      (s) => window.__desk.runtime.apps?.command("endue.eris", "state", s),
      state,
    );
    await expect(frame.locator("#pose")).toHaveAttribute("data-state", state);
    await expect(frame.locator("#pose .glass")).toHaveAttribute("src", "./assets/smoke-glass.svg");
    await expect(frame.locator(".lunar-plane img")).toHaveAttribute(
      "src",
      "./assets/reflector.svg",
    );
    if (state === "thinking")
      await expect(frame.locator(".lunar-plane")).toHaveCSS("animation-name", "portrait-spin");
  }
});

test.describe("talking to Eris", () => {
  // The fixture's brain.say answers like brain-echo on the page clock: started after 50 ms, then one
  // delta per word every 50 ms, then completed (?brain=offline: an offline event instead).
  async function open(page: Page, brain: "echo" | "offline"): Promise<FrameLocator> {
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1000);
    await page.goto(`/onboarding.html?apps=eris&brain=${brain}`);
    await page.waitForFunction(() => window.__desk !== undefined);
    const frame = page.frameLocator('[data-surface="endue.eris"] iframe');
    await expect(frame.locator("#say")).toHaveJSProperty("inert", false);
    await expect(frame.getByLabel("Talk to Eris")).toBeVisible();
    return frame;
  }

  const said = (page: Page) =>
    page.evaluate(
      () => window.__desk.stub.log.filter((entry) => entry.request.method === "brain.say").length,
    );

  /**
   * Type a line and send it, then wait until brain.say reached the stub brain. The app SDK fires
   * the form's submit a timer of 0 ms later (forms.ts: the frame's sandbox has no allow-forms), so a
   * run of 0 ms fires it on the paused clock; the bridge's round trip then takes real time (Eris'
   * frame is on its own origin, in another process on Chromium), and the stub brain's answer runs on
   * the page clock from its arrival: the clock waits for it. Each look runs the 0 ms again, for a run
   * passes over a frame that is not ready for it, and no time goes by.
   */
  async function send(page: Page, frame: FrameLocator, text: string) {
    const before = await said(page);
    const input = frame.getByLabel("Talk to Eris");
    await input.fill(text);
    await input.press("Enter");
    await expect
      .poll(async () => {
        await page.clock.runFor(0);
        return said(page);
      })
      .toBe(before + 1);
  }

  test("the first message can be entered once the composer is listening", async ({ page }) => {
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1000);
    const module = "**/apps/endue.eris/ui/main.js*";
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route(module, async (route) => {
      await paused;
      await route.continue();
    });
    const frame = page.frameLocator('[data-surface="endue.eris"] iframe');
    try {
      await Promise.all([
        page.waitForRequest(module),
        page.goto("/onboarding.html?apps=eris&brain=echo", { waitUntil: "domcontentloaded" }),
      ]);
      const field = frame.locator("#say-text");
      await expect(field).toBeVisible();
      const canFocus = await field.evaluate((input: HTMLInputElement) => {
        input.focus();
        return input.ownerDocument.activeElement === input;
      });
      expect(canFocus).toBe(false);
    } finally {
      resume();
    }
    await expect(frame.locator("#say")).toHaveJSProperty("inert", false);
    await send(page, frame, "endue ready");
    await page.clock.runFor(500);
    await expect(frame.locator("#live p").last()).toHaveText("endue ready");
    expect(await said(page)).toBe(1);
  });

  test("a typed line rises into her centre and the echo streams back as soul text", async ({
    page,
  }) => {
    const frame = await open(page, "echo");
    await send(page, frame, "hello there");
    await expect(frame.locator(".user-rise")).toHaveText("hello there");
    await page.clock.runFor(60);
    await expect(frame.locator("#pose")).toHaveAttribute("data-state", "thinking");
    await page.clock.runFor(60);
    await expect(frame.locator("#answer .word")).toHaveCount(1);
    await page.clock.runFor(400);
    await expect(frame.locator("#answer .word")).toHaveText(["hello", "there"]);
    await expect(frame.locator("#live p").last()).toHaveText("hello there");
    await page.clock.runFor(1500);
    await expect(frame.locator(".user-rise")).toHaveCount(0);
    await expect(frame.locator("#pose")).toHaveAttribute("data-state", "idle");
    const said = await page.evaluate(() =>
      window.__desk.stub.log
        .filter((entry) => entry.request.method === "brain.say")
        .map((entry) => [entry.caller, entry.request.params]),
    );
    expect(said).toEqual([
      ["endue.eris", { text: "hello there", scope: { permission: "brain:converse" } }],
    ]);
  });

  test("an unreachable brain gets the offline line, and the answer follows on reconnection", async ({
    page,
  }) => {
    const frame = await open(page, "offline");
    await send(page, frame, "hello");
    await page.clock.runFor(100);
    await expect(frame.locator("#pose")).toHaveAttribute("data-state", "heads-up");
    await expect(frame.locator("#live p").last()).toHaveText(
      "I can't reach endue right now. Check your connection, and I'll pick up where we left off.",
    );
    // She waits: Stop takes Send's place.
    await expect(frame.getByRole("button", { name: "Stop" })).toBeEnabled();
    await page.evaluate(() => {
      const turn = (kind: "online" | "started" | "delta" | "completed", text?: string) =>
        window.__desk.stub.emit({
          event: "brain.turn",
          data: { turnId: "t1", kind, ...(text === undefined ? {} : { text }) },
        });
      turn("online");
      turn("started");
      turn("delta", "hello");
      turn("completed");
    });
    await page.clock.runFor(1500);
    await expect(frame.locator("#answer .word")).toHaveText(["hello"]);
    await expect(frame.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  test("turns another caller started never reach her", async ({ page }) => {
    const frame = await open(page, "echo");
    await page.evaluate(() => {
      window.__desk.stub.emit({ event: "brain.turn", data: { turnId: "t9", kind: "started" } });
      window.__desk.stub.emit({
        event: "brain.turn",
        data: { turnId: "t9", kind: "delta", text: "not yours" },
      });
    });
    await page.clock.runFor(500);
    await expect(frame.locator("#answer .word")).toHaveCount(0);
    await expect(frame.locator("#pose")).toHaveAttribute("data-state", "idle");
  });

  test("a long answer streams once, into the history, and Stop ends it (#161)", async ({
    page,
  }) => {
    const frame = await open(page, "echo");
    await page.locator('[data-surface="endue.eris"] iframe').evaluate((element) => {
      const iframe = element as HTMLIFrameElement;
      iframe.style.setProperty("width", "900px", "important");
      iframe.style.setProperty("height", "600px", "important");
    });
    const words = Array.from({ length: 60 }, (_, i) => `word${i}`);
    await send(page, frame, words.join(" "));
    // 50 ms to start, then a word every 50 ms: 30 words in, past soul text's length.
    await page.clock.runFor(50 + 30 * 50);
    const history = frame.getByRole("region", { name: "Conversation history" });
    await expect(history.locator("article p").last()).toContainText("word29");
    // The soul text left once the answer outgrew it: the answer shows once.
    await page.clock.runFor(1200);
    await expect(frame.locator("#answer .word")).toHaveCount(0);
    const strip = await frame.locator("#answer").evaluate((el) => ({
      scrolls: el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth,
    }));
    expect(strip).toEqual({ scrolls: false });
    await expect(frame.getByRole("button", { name: "Send" })).toBeHidden();
    await frame.getByRole("button", { name: "Stop" }).click();
    await expect(history.locator("article p").last()).toContainText("Stopped.");
    await expect(frame.getByRole("button", { name: "Send" })).toBeVisible();
    await expect(frame.getByLabel("Talk to Eris")).toBeFocused();
    const kept = await history.locator("article p").last().textContent();
    // The rest of the stopped turn never shows.
    await page.clock.runFor(3000);
    await expect(history.locator("article p").last()).toHaveText(kept ?? "");
    expect(kept).not.toContain("word59");
  });

  test("both exchanges stay readable while the composer keeps keyboard focus", async ({ page }) => {
    const frame = await open(page, "echo");
    for (const question of ["first question", "second question"]) {
      await send(page, frame, question);
      await page.clock.runFor(1600);
    }
    const history = frame.getByRole("region", { name: "Conversation history" });
    await expect(history.locator("article p")).toHaveText([
      "first question",
      "first question",
      "second question",
      "second question",
    ]);
    await expect(frame.getByLabel("Talk to Eris")).toBeFocused();
    await expect(frame.getByRole("button", { name: "Attach files" })).toBeEnabled();
    await page.locator('[data-surface="endue.eris"] iframe').evaluate((element) => {
      const iframe = element as HTMLIFrameElement;
      iframe.style.setProperty("width", "306px", "important");
      iframe.style.setProperty("height", "209px", "important");
    });
    const compact = await frame.locator("html").evaluate((root) => {
      const win = root.ownerDocument.defaultView;
      const send = root.querySelector(".send")?.getBoundingClientRect();
      if (!win || !send) return null;
      return {
        width: win.innerWidth,
        height: win.innerHeight,
        overflow: root.scrollWidth > win.innerWidth,
        sendVisible:
          send.top >= 0 && send.bottom <= win.innerHeight && send.right <= win.innerWidth,
      };
    });
    expect(compact).toEqual({ width: 306, height: 209, overflow: false, sendVisible: true });
  });
});
