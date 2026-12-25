// Eris works in a folder on the real desk (ADR 0892), from her question to a relaunch: she asks for
// the folder, the person's yes on the card gives it, a program runs in it (kept to it on macOS,
// let by the person elsewhere), her card names the file it made, an edit is taken back with the
// card's Undo, and the folder is still the conversation's after the desk was closed. The specs'
// desk has no brain: this one starts examples/brain-echo, which calls the tools a line names.
import type { ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { $, $$, browser, expect } from "@wdio/globals";
import {
  BRAINS,
  brainSays,
  closeBrains,
  inFrame,
  openBrains,
  press,
  shellReady,
  waitForData,
} from "../support/desk";
import { HOME_VAR } from "../support/driver";
import { startEcho } from "../support/echo";
import { run } from "../support/windows";

const FOLDER = "~/Project/greeter";
const GREETING = "Helo, world\n";
/** Whether this computer keeps her programs to the folder; elsewhere each waits for the person. */
const CONFINED = process.platform === "darwin";

const file = (name: string) => join(process.env[HOME_VAR] ?? "", "Project/greeter", name);
const holds = (name: string) => {
  try {
    return readFileSync(file(name), "utf8");
  } catch {
    return undefined;
  }
};

/** Say `text` to Eris on the talk line, as the keys would. */
const tell = (text: string) =>
  browser.execute((text: string) => {
    const input = document.querySelector<HTMLInputElement>("#composer-input");
    if (!input) return false;
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // The last choice says it to Eris.
    for (const key of ["ArrowUp", "Enter"])
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    return true;
  }, text);

/** Have the brain call the folder's tool `name` with `args`. */
const calls = async (name: string, args: object) =>
  expect(await tell(`tool desk_work_${name}: ${JSON.stringify(args)}`)).toBe(true);

/** Wait until her card says each of `words` of her work. */
async function logSays(...words: string[]): Promise<void> {
  const log = () =>
    browser.execute(() =>
      [...document.querySelectorAll(".turn-card .work-log")].map((el) => el.textContent).join("\n"),
    );
  await browser.waitUntil(
    async () => {
      const said = await log();
      return words.every((word) => said.includes(word));
    },
    { timeout: 20_000, timeoutMsg: `her card never said ${words.join(", ")}` },
  );
}

/** Wait until the file `name` of the folder holds `text`. */
const until = (name: string, text: string) =>
  browser.waitUntil(async () => holds(name) === text, {
    timeout: 20_000,
    timeoutMsg: `${name} never held ${JSON.stringify(text)}`,
  });

describe("eris: she works in the folder the person gives her", () => {
  let echo: ChildProcess | undefined;

  before(async () => {
    mkdirSync(dirname(file("greet.txt")), { recursive: true });
    writeFileSync(file("greet.txt"), GREETING);
    writeFileSync(file("AGENTS.md"), "Greet in English.\n");
    echo = await startEcho();
    await shellReady();
    await openBrains();
    await press(`${BRAINS} [data-key=brain-echo]`);
    type Settings = { desk?: Record<string, unknown> };
    const picked = (value: unknown) =>
      (value as Settings | undefined)?.desk?.["brain.use"] === "echo";
    await waitForData("settings.json", picked, "brain.use: echo under desk");
    await browser.waitUntil(async () => !(await brainSays()).includes("not connected"), {
      timeoutMsg: "the echo brain never connected",
    });
    await closeBrains();
  });

  after(() => {
    echo?.kill();
  });

  it("asks for the folder, and the person's yes gives it to the conversation", async () => {
    await calls("open", { folder: FOLDER, access: "edit", why: "to put the greeting right" });
    await inFrame("endue.permissions", async () => {
      await $("#prompt button[data-answer=always]").waitForDisplayed({ timeout: 15_000 });
      await expect($("#prompt")).toHaveText(expect.stringContaining("greeter"));
      // The allowing buttons wait a moment after the question comes (ADR 0438).
      await browser.pause(700);
      await press("#prompt button[data-answer=always]");
    });
    await logSays("greeter");
  });

  it("runs a program there, and her card says what it ran and made", async () => {
    await calls("run", { command: "cat greet.txt && echo built >> out.txt", why: "to see it" });
    if (!CONFINED) {
      await $(".talk-ask").waitForDisplayed({ timeout: 15_000 });
      expect(await tell("yes")).toBe(true);
    }
    await until("out.txt", "built\n");
    await logSays("cat greet.txt", "out.txt");
    // The files are listed once she is done: asked to check the line before that (ADR 0671), she did
    // not run it again.
    await $(".turn-card .work-files").waitForExist({ timeout: 15_000 });
    expect(holds("out.txt")).toBe("built\n");
  });

  it("takes an edit back with her card's Undo", async () => {
    await calls("edit", { path: "greet.txt", edits: [{ old: "Helo", new: "Hello" }] });
    await until("greet.txt", "Hello, world\n");
    await logSays("greet.txt", "+1");
    await $(".turn-card [data-key=work-undo]").waitForExist({ timeout: 15_000 });
    await press(".turn-card [data-key=work-undo]");
    await until("greet.txt", GREETING);
    // What the program made before is not of this request.
    expect(holds("out.txt")).toBe("built\n");
  });

  it("is still in the folder after a relaunch", async () => {
    await browser.reloadSession();
    await shellReady();
    await run("desk.eris.folder");
    await expect($(".work-panel .work-folder strong")).toHaveText("greeter", { wait: 15_000 });
    await expect($$(".work-panel .work-folder")).toBeElementsArrayOfSize(1);
  });
});
