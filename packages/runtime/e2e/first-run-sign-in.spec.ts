import { expect, test } from "@playwright/test";
import {
  accountCalls,
  accountChanged,
  answerMicrophone,
  approve,
  CODE,
  everyFrame,
  fail,
  open,
  run,
  skip,
  startSignIn,
  stored,
  until,
  untilSaid,
  untilScene,
} from "./first-run";
import { frameTree } from "./frame-tree";

// Scene 5 of the first run: the person signs in with endue ID (ADR 0111) over the fixture's
// account.*, which the tests drive with the account.changed events the core would send. The scenes
// before it are in onboarding.spec.ts, the ones after in first-run-tour.spec.ts.

const ACCOUNT = { permission: "account:manage" };

// `run` renders every frame: the tests that walk the microphone scene on into the sign-in let 37-60 s
// of first-run time pass, too close to Playwright's 30 s; they get about twice that (#569).
const LONG_RUN = 45_000;

test.describe("first run, the sign-in", () => {
  test("sign-in: the entry offers Sign in, Create account and Skip, like endue.ai's", async ({
    page,
  }) => {
    test.setTimeout(LONG_RUN);
    everyFrame(page);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await untilScene(page, frame, "sign-in");
    const entry = frame.getByRole("group", { name: "A little more you. A lot more possible." });
    await until(page, entry);
    await expect(entry).toContainText("Your own AI, a world of possibility");
    await expect(entry).toContainText(
      "Meet your AI. Give it character, connect your tools, and make things happen.",
    );
    await expect(entry).toContainText("Start free. No card required.");
    await expect(entry.getByRole("button")).toHaveText([
      "Sign in with endue ID",
      "Create account",
      "Skip for now",
    ]);
    await run(page, 1000);
    expect(await frameTree(frame)).toMatchSnapshot("sign-in-entry.json");
  });

  for (const [button, screen, line] of [
    ["Sign in with endue ID", "sign-in", "Got it. Welcome in."],
    ["Create account", "sign-up", "A fresh account. Even better."],
  ] as const) {
    test(`sign-in: ${button} waits with the code and switches the desk on`, async ({ page }) => {
      test.setTimeout(LONG_RUN);
      const frame = await open(page);
      await answerMicrophone(page, frame);
      await startSignIn(page, frame, button);
      await expect(frame.getByText("Confirm this code on the endue ID page.")).toBeVisible();
      await expect(frame.getByText("auth.endue.ai/realms/endue/device")).toBeVisible();
      const hint = frame.getByText("New to Endue? Create an account");
      await expect(hint).toHaveCount(screen === "sign-up" ? 1 : 0);
      expect(await accountCalls(page)).toEqual([
        { caller: "endue.onboarding", method: "account.status", params: { scope: ACCOUNT } },
        {
          caller: "endue.onboarding",
          method: "account.signIn",
          params: { scope: ACCOUNT, screen },
        },
      ]);
      await approve(page);
      await untilSaid(page, frame, line);
      await untilScene(page, frame, "desk");
      expect(await stored(page, "first-run")).toMatchObject({
        done: false,
        scene: "desk",
        listening: true,
        local: false,
      });
    });
  }

  test("sign-in: the waiting state opens the browser again and cancels back to the entry", async ({
    page,
  }) => {
    test.setTimeout(LONG_RUN);
    everyFrame(page);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await startSignIn(page, frame);
    // 1.25 s from the press: Eris is up and the entry's line has scattered.
    await run(page, 1250);
    expect(await frameTree(frame)).toMatchSnapshot("sign-in-waiting.json");
    await frame.getByRole("button", { name: "Open browser again" }).click();
    await run(page, 300);
    expect((await accountCalls(page)).map((c) => c.method)).toEqual([
      "account.status",
      "account.signIn",
      "account.signIn",
    ]);
    await expect(frame.getByText(CODE)).toBeVisible();
    await accountChanged(page, {
      state: "signing-in",
      signIn: { userCode: CODE, verificationUri: "https://auth.endue.ai/realms/endue/device" },
      reason: "slow-down",
    });
    await until(page, frame.getByText("endue asked me to check less often. Still waiting."));
    await frame.getByRole("button", { name: "Cancel" }).click();
    await until(page, frame.getByRole("button", { name: "Create account" }));
    expect((await accountCalls(page)).at(-1)?.method).toBe("account.signOut");
  });

  test("sign-in: a failure offers to open it again, and help after the third", async ({ page }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await startSignIn(page, frame);
    await fail(page, "expired");
    await untilSaid(
      page,
      frame,
      "Sign-in didn't go through. The link may have expired. Open it again?",
    );
    const help = frame.getByText("Still stuck? Write to team@endue.ai.");
    for (let failure = 2; failure <= 3; failure++) {
      await expect(help).toBeHidden();
      await until(page, frame.getByRole("button", { name: "Open it again" }));
      await frame.getByRole("button", { name: "Open it again" }).click();
      await until(page, frame.getByText(CODE));
      await fail(page, "denied");
      await run(page, 500);
    }
    await expect(help).toBeVisible();
    await expect(frame.getByRole("button", { name: "Skip for now" })).toBeVisible();
  });

  for (const [reason, line] of [
    ["offline", "I can't reach endue right now. Check your connection"],
    ["unavailable", "endue isn't answering right now. Let's try again in a moment."],
    ["suspended", "That account is suspended. Write to team@endue.ai, or skip for now."],
  ] as const) {
    test(`sign-in: ${reason} is said and can be tried again`, async ({ page }) => {
      test.setTimeout(LONG_RUN);
      const frame = await open(page);
      await answerMicrophone(page, frame);
      await startSignIn(page, frame);
      await fail(page, reason);
      await untilSaid(page, frame, line);
      await until(page, frame.getByRole("button", { name: "Try again" }));
    });
  }

  test("sign-in: Skip for now stays local and the desk goes on without endue's agents", async ({
    page,
  }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await untilScene(page, frame, "sign-in");
    const skip = frame.getByRole("button", { name: "Skip for now" });
    await until(page, skip);
    await skip.click();
    await untilSaid(page, frame, "Your desk still works here, so let's set it up.");
    await untilScene(page, frame, "desk");
    await until(page, frame.getByRole("button", { name: "Later" }));
    await frame.getByRole("button", { name: "Later" }).click();
    await untilScene(page, frame, "task");
    await expect(frame.locator("#live")).not.toContainText("Let me bring in the team.");
    expect(await stored(page, "first-run")).toMatchObject({ scene: "task", local: true });
  });

  test("sign-in: a desk already signed in goes on", async ({ page }) => {
    const frame = await open(page, "?resume=sign-in&name=Ada&account=signed-in");
    await untilSaid(page, frame, "Got it. Welcome in.");
    await untilScene(page, frame, "desk");
  });

  test("sign-in: a desk without endue ID stays local", async ({ page }) => {
    const frame = await open(page, "?resume=sign-in&name=Ada&account=none");
    await untilSaid(page, frame, "Your desk still works here, so let's set it up.");
    await untilScene(page, frame, "desk");
    expect(await stored(page, "first-run")).toMatchObject({ scene: "desk", local: true });
  });

  test("offline at sign-in: Eris says so, and the entry comes back with the connection", async ({
    page,
    context,
  }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await untilScene(page, frame, "sign-in");
    const button = frame.getByRole("button", { name: "Sign in with endue ID" });
    await until(page, button);
    await context.setOffline(true);
    await button.click();
    await run(page, 500);
    await expect(frame.locator("#live")).toContainText(
      "I can't reach endue right now. Check your connection, and I'll pick up where we left off.",
    );
    await expect(frame.getByText(CODE)).toBeHidden();
    await context.setOffline(false);
    await until(page, button);
    await button.click();
    await until(page, frame.getByText(CODE));
  });

  test("Eris waits patiently, once, when the browser takes 20 s", async ({ page }) => {
    test.setTimeout(LONG_RUN);
    const frame = await open(page);
    await answerMicrophone(page, frame);
    await startSignIn(page, frame);
    // 21 s in one jump: the patience cue and the line it says run on that frame, and nothing in
    // between is read.
    await skip(page, 21000);
    await expect(frame.locator("#live")).toContainText("Take your time. I'm very patient. Mostly.");
  });
});
