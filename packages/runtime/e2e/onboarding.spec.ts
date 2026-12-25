import { expect, type Page, test } from "@playwright/test";
import {
  answer,
  answerMicrophone,
  everyFrame,
  NOT_NOW,
  open,
  run,
  scene,
  skip,
  stored,
  until,
  untilSaid,
  untilScene,
} from "./first-run";
import { frameTree } from "./frame-tree";

// Scenes 1-4 of the first run and their branches; scene 5, the sign-in, is in
// first-run-sign-in.spec.ts and scenes 6-10 in first-run-tour.spec.ts.

/** Who asked the desk for a permission, in order. */
const micRequests = (page: Page) =>
  page.evaluate(() =>
    window.__desk.stub.log.filter((e) => e.request.method === "perm.request").map((e) => e.caller),
  );

// `run` renders every frame: about 0.4 s of real time per second of first-run time in the e2e
// container. The tests that walk the arrival and the microphone scene, and most of them on into sign-in,
// let 37-60 s of first-run time pass and take 15-21 s, too close to Playwright's 30 s; they get about
// twice that (#569).
const LONG_RUN = 45_000;

test.describe("first run, scenes 1-5", () => {
  test("arrival: the count at 3.0 s", async ({ page }) => {
    const frame = await open(page);
    await run(page, 3000);
    expect(await frameTree(frame)).toMatchSnapshot("first-run-3000ms.json");
  });

  test("arrival: the points of light settle on her shell at 6.8 s", async ({ page }) => {
    const frame = await open(page);
    await run(page, 6800);
    expect(await frameTree(frame)).toMatchSnapshot("first-run-6800ms.json");
  });

  test("first greeting at 13.8 s", async ({ page }) => {
    const frame = await open(page);
    await run(page, 13800);
    expect(await scene(frame)).toBe("greeting");
    expect(await frameTree(frame)).toMatchSnapshot("first-run-13800ms.json");
  });

  test("microphone question at 24.3 s", async ({ page }) => {
    const frame = await open(page);
    await run(page, 24300);
    expect(await frameTree(frame)).toMatchSnapshot("first-run-24300ms.json");
  });

  test("2.4 s after the microphone is answered", async ({ page }) => {
    everyFrame(page);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await run(page, 2400);
    expect(await frameTree(frame)).toMatchSnapshot("microphone-plus-2400ms.json");
  });

  test("Skip intro jumps to sign-in", async ({ page }) => {
    const frame = await open(page);
    await run(page, 1200);
    await frame.getByRole("button", { name: "Skip intro" }).click();
    await run(page, 2000);
    expect(await scene(frame)).toBe("sign-in");
    await expect(frame.locator("#live")).toContainText("Fine. I'll be brief.");
    expect(await frameTree(frame)).toMatchSnapshot("skip-plus-2000ms.json");
  });

  test("reduced motion uses short fades", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const frame = await open(page);
    await run(page, 3200);
    expect(await frameTree(frame)).toMatchSnapshot("reduced-motion-3200ms.json");
  });
});

test.describe("branches", () => {
  test("Skip intro appears after 1 s", async ({ page }) => {
    const frame = await open(page);
    const skip = frame.getByRole("button", { name: "Skip intro" });
    await expect(skip).toBeHidden();
    await run(page, 1100);
    await expect(skip).toBeVisible();
  });

  test("a refused microphone switches to typing", async ({ page }) => {
    const frame = await open(page, "?mic=deny");
    await answerMicrophone(page, frame);
    await expect(frame.locator("html")).toHaveAttribute("data-microphone", "off");
    await untilScene(page, frame, "sign-in");
    await expect(frame.locator("#live")).toContainText("That's fine. Type to me instead.");
    expect(await micRequests(page)).toEqual(["endue.onboarding"]);
  });

  // #161 finding 9: the desk's grant of a built-in's manifest permission is nobody's yes.
  test("the microphone: nothing says she listens until the person answers", async ({ page }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page);
    await untilScene(page, frame, "microphone");
    await until(page, frame.getByRole("button", { name: NOT_NOW }));
    await skip(page, 10_000);
    expect(await scene(frame)).toBe("microphone");
    await expect(frame.locator("html")).toHaveAttribute("data-microphone", "asking");
    await expect(frame.locator("#live")).not.toContainText("listening");
    expect(await micRequests(page)).toEqual([]);
    await frame.getByRole("button", { name: NOT_NOW }).click();
    await untilScene(page, frame, "sign-in");
    await expect(frame.locator("#live")).toContainText("That's fine. Type to me instead.");
    expect(await micRequests(page)).toEqual([]);
  });

  test("the microphone: while the desk asks in turn, she waits for that approval", async ({
    page,
  }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page, "?mic=ask");
    await untilScene(page, frame, "microphone");
    const yes = frame.getByRole("button", { name: "Use my microphone" });
    await until(page, yes);
    await yes.click();
    await expect.poll(() => micRequests(page)).toEqual(["endue.onboarding"]);
    await run(page, 1000);
    await expect(frame.getByText("Waiting for your approval")).toBeVisible();
    await expect(frame.locator("#live")).not.toContainText("listening");
    await page.evaluate(() => window.__deskMic?.(true));
    await expect(frame.locator("html")).toHaveAttribute("data-microphone", "on");
    await untilSaid(page, frame, "Thanks. I'm listening.");
    await expect(frame.getByText("Waiting for your approval")).toHaveCount(0);
  });

  // ADR 0997: endue ID gives the person's name once they sign in, so the first run asks none.
  test("the person's name is never asked: the sign-in comes after the microphone", async ({
    page,
  }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await untilScene(page, frame, "sign-in");
    await expect(frame.locator("#live")).not.toContainText("What should I call you?");
    await expect(frame.locator("#live")).toContainText("Let's make this desk yours.");
    // Nothing to type into stands before the desk's frame does.
    await expect(frame.getByRole("textbox")).toHaveCount(0);
    expect(await stored(page, "first-run")).not.toHaveProperty("name");
  });

  test("a first run an older desk quit at its name question goes on without asking it", async ({
    page,
  }) => {
    const frame = await open(page, "?resume=name&name=Ada");
    await untilSaid(page, frame, "Where were we? Right, your desk.");
    await untilScene(page, frame, "sign-in");
    await expect(frame.locator("#live")).not.toContainText("What should I call you?");
    await expect(frame.getByRole("textbox")).toHaveCount(0);
    // What that run had kept stays: the shell still names the person by it.
    await expect
      .poll(() => stored(page, "first-run"))
      .toMatchObject({ scene: "sign-in", name: "Ada" });
  });

  test("8 s of silence bring one nudge to type, and the question again", async ({ page }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page, "?resume=task&listening=1");
    await untilScene(page, frame, "task");
    const line = frame.getByRole("textbox", { name: "Type a task" });
    await until(page, line);
    await run(page, 8500);
    await expect(frame.locator("#live")).toContainText("Still there? You can type, too.");
    await expect(line).toBeFocused();
    // #161 finding 19: the question was gone for good after the nudge.
    const asked = frame.locator("#live p", { hasText: "Now give me something to do. Anything." });
    for (let i = 0; i < 40 && (await asked.count()) < 2; i++) await run(page, 256);
    await expect(asked).toHaveCount(2);
    await run(page, 2500);
    // Soul text is a span per letter, with no spaces between the words.
    await expect(frame.locator("#cap")).toHaveText("Nowgivemesomethingtodo.Anything.");
    await expect(frame.locator("#cap .wrap")).toHaveCount(1);
  });

  test("the second run only greets, by the hour", async ({ page }) => {
    const frame = await open(page, "?name=Ada");
    await run(page, 2000);
    expect(await scene(frame)).toBe("welcome-back");
    const hour = await frame.evaluate(() => new Date().getHours());
    const part =
      hour >= 5 && hour < 12 ? "Morning" : hour >= 12 && hour < 18 ? "Afternoon" : "Evening";
    await expect(frame.locator("#live")).toHaveText(`${part}, Ada.`);
    await expect(frame.locator("#live")).not.toContainText("Hello.");
  });

  // ADR 0997: the first run asks no name, so a finished one greets by the endue ID's.
  test("the second run greets a signed-in person by their endue ID's name", async ({ page }) => {
    const frame = await open(page, "?done=1&account=signed-in");
    expect(await scene(frame)).toBe("welcome-back");
    const hour = await frame.evaluate(() => new Date().getHours());
    const part =
      hour >= 5 && hour < 12 ? "Morning" : hour >= 12 && hour < 18 ? "Afternoon" : "Evening";
    await untilSaid(page, frame, `${part}, Ada Lovelace.`);
  });

  test("the second run of a person not signed in greets by the hour alone", async ({ page }) => {
    for (const account of ["signed-out", "none"]) {
      const frame = await open(page, `?done=1&account=${account}`);
      expect(await scene(frame)).toBe("welcome-back");
      const hour = await frame.evaluate(() => new Date().getHours());
      const part =
        hour >= 5 && hour < 12 ? "Morning" : hour >= 12 && hour < 18 ? "Afternoon" : "Evening";
      await untilSaid(page, frame, `${part}.`);
      await expect(frame.locator("#live")).toHaveText(`${part}.`);
    }
  });

  test("Skip works from the keyboard", async ({ page }) => {
    const frame = await open(page);
    await run(page, 1200);
    await frame.locator("body").press("Tab");
    await expect(frame.getByRole("button", { name: "Skip intro" })).toBeFocused();
    await frame.getByRole("button", { name: "Skip intro" }).press("Enter");
    await run(page, 500);
    expect(await scene(frame)).toBe("sign-in");
  });

  test("screen readers get whole sentences, politely", async ({ page }) => {
    const frame = await open(page);
    await run(page, 15000);
    const live = frame.locator("#live");
    await expect(live).toHaveAttribute("aria-live", "polite");
    await expect(live).toContainText("Endue's Ridiculously Impressive Secretary.");
  });
});

test.describe("in the desk's language", () => {
  /** The recordings the page asks for from now on: one WAV per line, by file name. */
  const clips = (page: Page) => {
    const asked: string[] = [];
    page.on("request", (request) => {
      const file = request.url().split("/recordings/")[1]?.split("?")[0];
      if (file?.endsWith(".wav")) asked.push(decodeURIComponent(file));
    });
    return asked;
  };

  test("a Korean desk meets Eris in Korean, from her first word to the microphone", async ({
    page,
  }) => {
    const asked = clips(page);
    const frame = await open(page, "?lang=ko");
    await expect(frame.locator("html")).toHaveAttribute("lang", "ko");
    await expect(frame.locator("#skip button")).toHaveText("소개 건너뛰기");
    await untilScene(page, frame, "microphone");
    await until(page, frame.getByRole("button", { name: "마이크 켜기" }));
    const live = frame.locator("#live");
    await expect(live).toContainText("안녕하세요. 저는 에리스, E. R. I. S.");
    await expect(live).toContainText("타이핑보다 대화가 좋아요. 마이크를 써도 될까요?");
    // The progress rail is in Korean, on its first step.
    await expect(frame.locator("#progress")).toBeVisible();
    await expect(frame.locator('#progress [aria-current="step"] .label')).toHaveText("인사");
    // The rail is the design system's stages: the one in force shows its number.
    await expect(frame.locator("#progress")).toHaveClass(/desk-stages/);
    await expect(frame.locator('#progress [aria-current="step"] .desk-stage-mark')).toHaveAttribute(
      "data-n",
      "1",
    );
    // Her lines play one after another, each when the one before has ended: the first is Korean.
    // Her greeting's caption spells E. R. I. S.; her voice says her name only.
    expect(asked[0]).toBe("ko-greeting-hello-plain.wav");
    expect(asked.some((clip) => clip.startsWith("en-"))).toBe(false);
  });

  test("a layout's name is shown, never said: the recording is the line without it", async ({
    page,
  }) => {
    test.setTimeout(LONG_RUN);
    const asked = clips(page);
    const frame = await open(page, "?lang=ko&resume=task");
    await answer(page, frame, "할 일 입력", "이번 주 계획 세워 줘");
    await answer(page, frame, "창 배치 이름", "아침 회의");
    await untilSaid(page, frame, "저장했어요. 다시 열고 싶으면 “아침 회의” 하고 말해 주세요.");
    await run(page, 500);
    expect(asked).toContain("ko-say-saved-plain.wav");
    expect(asked.every((clip) => !clip.includes("아침"))).toBe(true);
  });

  test("the second run greets by name in the caption and without it in the voice", async ({
    page,
  }) => {
    const asked = clips(page);
    const frame = await open(page, "?lang=ko&name=지우");
    await run(page, 2000);
    await expect(frame.locator("#live")).toContainText("지우 님");
    expect(asked.some((clip) => /^ko-say-welcome-[a-z]+-plain\.wav$/.test(clip))).toBe(true);
  });

  test("an English desk keeps English, and the rail marks where the first run is", async ({
    page,
  }) => {
    const asked = clips(page);
    const frame = await open(page);
    await expect(frame.locator("html")).toHaveAttribute("lang", "en");
    await answerMicrophone(page, frame);
    await untilScene(page, frame, "sign-in");
    await expect(frame.locator('#progress [aria-current="step"] .label')).toHaveText("Account");
    await expect(frame.locator("#progress [data-done] .label")).toHaveText(["Meet"]);
    await expect(frame.locator("#progress .is-done desk-icon")).toHaveCount(1);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((clip) => clip.startsWith("en-"))).toBe(true);
  });
});
