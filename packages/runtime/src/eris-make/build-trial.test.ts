// @vitest-environment jsdom
// A build's page is opened before the person is offered it (ADR 0958): what passes the files' check
// is tried where the person never sees it, in their language and theme; a page the trial refuses
// goes back to the same agent with the trial's reasons, at most twice, then the person hears why;
// one that passes is offered with Install and the picture of its first screen; and where the desk
// cannot open a page, it is offered as before, saying its page was not opened.
import { describe, expect, it } from "vitest";
import { FIXES } from "./build";
import { ask, builder, PAGE, PASSED, settled } from "./build-fixtures";
import { desk } from "./fixtures";
import { BUILD_INSTALL, BUILD as BUILD_START } from "./specs";
import { type FrameTheme, TRIAL_NOTE, trialScript } from "./trial";

describe("a build's page is tried before the person is offered it", () => {
  it("offers a page that passed with the picture of its first screen", async () => {
    const b = builder();
    const d = desk([], { answer: b.answer });
    await d.run(BUILD_START, ask);
    b.end(d, "local.weather", { state: "done", files: PAGE });
    await settled();
    expect(b.trials).toHaveLength(1);
    const [trial] = b.trials;
    expect(trial).toMatchObject({
      app: "local.weather",
      entry: "index.html",
      width: 480,
      height: 560,
    });
    const files = (trial?.files ?? []) as Array<{ path: string; text: string }>;
    const page = files[0]?.text ?? "";
    // In the person's language and theme.
    const theme = {
      scheme: "dark",
      contrast: "normal",
      reducedMotion: false,
      variables: { "--desk-bg": "#101010" },
      fonts: [],
    } satisfies FrameTheme;
    expect(page).toContain(trialScript({ app: "local.weather", language: "en", theme }));
    const ready = d.notices.at(-1);
    expect(ready).toMatchObject({
      title: "Weather is ready to install",
      picture: {
        src: `data:image/png;base64,${PASSED("local.weather").image}`,
        width: 480,
        height: 560,
        alt: "The first screen of Weather, as the desk opened it before you install it",
      },
      actions: [{ label: "Install", command: BUILD_INSTALL }, {}, {}],
    });
    expect(String(ready?.body)).not.toContain("could not be opened");
    // Install saves what was tried, without the trial's lines.
    await d.press(BUILD_INSTALL, { app: "local.weather" });
    const [save] = d.saves();
    const saved = ((save?.files ?? []) as Array<{ text: string }>)[0]?.text ?? "";
    expect(saved).not.toContain("desk.trial ");
    expect(b.trials).toHaveLength(1);
  });

  it("hands a page the trial refused back with its reasons at most twice, then tells the person", async () => {
    const b = builder();
    b.trial.answer = (app) =>
      Promise.resolve({
        app,
        report: {
          problems: [{ kind: "rejection", message: "You did not allow this app to reach that." }],
          blank: false,
          answers: [],
        },
        width: 480,
        height: 560,
      });
    const d = desk([], { answer: b.answer });
    await d.run(BUILD_START, ask);
    for (let n = 1; n <= FIXES + 1; n += 1) {
      b.end(d, "local.weather", { state: "done", files: PAGE });
      await settled();
    }
    expect(b.trials).toHaveLength(1 + FIXES);
    expect(b.started).toHaveLength(1 + FIXES);
    for (const retry of b.started.slice(1)) {
      const prompt = String(retry.prompt);
      expect(prompt).toContain("A promise was rejected and nothing handled it");
      expect(prompt).toContain(`- ${TRIAL_NOTE}`);
    }
    const told = d.notices.at(-1);
    expect(told?.title).toBe("Weather did not pass the desk's check");
    expect(String(told?.body)).toMatch(/^A promise was rejected and nothing handled it/);
    expect(told?.picture).toBeUndefined();
    expect(d.saves()).toEqual([]);
  });

  it("refuses a command the app declares that its page did not answer", async () => {
    const b = builder();
    b.trial.answer = (app) =>
      Promise.resolve({ ...PASSED(app), report: { problems: [], blank: false, answers: [] } });
    const d = desk([], { answer: b.answer });
    await d.run(BUILD_START, ask);
    const make = { description: "Weather.", commands: [{ name: "today", title: "Today" }] };
    const files = [{ path: "make.json", text: JSON.stringify(make) }, ...PAGE.slice(1)];
    b.end(d, "local.weather", { state: "done", files });
    await settled();
    expect(String(b.started.at(-1)?.prompt)).toContain(
      "The app declares the command local.weather.today, but its page did not answer it with desk.on",
    );
  });

  it("offers it as before where the desk cannot open a page, saying its page was not opened", async () => {
    const b = builder();
    b.trial.answer = () =>
      Promise.reject(Object.assign(new Error("no shell here"), { code: "unsupported" }));
    const d = desk([], { answer: b.answer });
    await d.run(BUILD_START, ask);
    b.end(d, "local.weather", { state: "done", files: PAGE });
    await settled();
    const ready = d.notices.at(-1);
    expect(ready?.title).toBe("Weather is ready to install");
    expect(ready?.picture).toBeUndefined();
    expect(String(ready?.body)).toContain(
      "Its page could not be opened on this desk before now; you see it once it is installed.",
    );
    expect(b.started).toHaveLength(1);
  });

  it("tries nothing the files' check refused", async () => {
    const b = builder();
    const d = desk([], { answer: b.answer });
    await d.run(BUILD_START, ask);
    b.end(d, "local.weather", { state: "done", files: [{ path: "make.json", text: "{" }] });
    await settled();
    expect(b.trials).toEqual([]);
    expect(String(b.started.at(-1)?.prompt)).toContain("make.json is not JSON");
  });
});
