// A conversation with Eris outlives a relaunch, and the person finds it and goes on with it (#1156,
// ADR 0506, ADR 0575). The core keeps each line said on the talk line in `conversations/` in the
// data folder; the Eris app's Conversations tab reads that store, its search finds the
// conversation after `browser.reloadSession()` quits the desk and starts it again, and Continue
// makes it the one her next line goes on in. The specs' desk has no brain: this one starts
// examples/brain-echo on its default port (DESK_ECHO_URL's, 8787) and picks it in the rail.
import { type ChildProcess, spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { $, $$, browser, expect } from "@wdio/globals";
import { dataFile, inFrame, MODE, press, shellReady, waitForData } from "../support/desk";
import { openApps } from "../support/windows";

const ECHO_PORT = 8787;
const SERVER = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../examples/brain-echo/server.mjs",
);
const ERIS = "endue.eris";
const INDEX = "conversations/index.json";
const BUSAN = "plan the trip to Busan";
const JEJU = "remind me about Jeju";

type Entry = { id: string; title: string; lines: number; turns: number };
type Index = { current?: string; entries?: Entry[] };
const entryOf = (index: unknown, title: string) =>
  (index as Index | undefined)?.entries?.find((e) => e.title === title);
const currentOf = (index: unknown) => {
  const kept = index as Index | undefined;
  return kept?.entries?.find((e) => e.id === kept.current);
};

/** Start examples/brain-echo; it says where it listens once it does. */
function startEcho(): Promise<ChildProcess> {
  const server = spawn(process.execPath, [SERVER, "--port", String(ECHO_PORT)], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((listening, failed) => {
    server.once("error", failed);
    server.once("exit", (code) => failed(new Error(`brain-echo ended with ${code}`)));
    server.stdout?.once("data", () => listening(server));
  });
}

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

/** Wait for a line and Eris's answer to it to be kept: `lines` lines in the conversation. */
const kept = (title: string, lines: number) =>
  waitForData(
    INDEX,
    (index) => (entryOf(index, title)?.lines ?? 0) >= lines,
    `${title} (${lines})`,
  );

describe("eris: a conversation outlives a relaunch, and goes on", () => {
  let echo: ChildProcess | undefined;

  before(async () => {
    echo = await startEcho();
    await shellReady();
    // The echo brain, picked in the rail as a person does (`persist.spec.ts`).
    const brains = `${MODE} [data-popover=brain]`;
    if (!(await $(brains).isExisting())) await press(`${MODE} [data-key=rail-brain]`);
    await press(`${brains} [data-key=brain-echo]`);
    type Settings = { desk?: Record<string, unknown> };
    const picked = (value: unknown) =>
      (value as Settings | undefined)?.desk?.["brain.use"] === "echo";
    await waitForData("settings.json", picked, "brain.use: echo under desk");
    if (await $(brains).isExisting()) await press(`${MODE} [data-key=rail-brain]`);
  });

  after(() => {
    echo?.kill();
  });

  it("keeps what was said, and a second conversation started in her window", async () => {
    expect(await tell(BUSAN)).toBe(true);
    await kept(BUSAN, 2);
    await openApps(ERIS);
    await inFrame(ERIS, async () => {
      await press("#tab-conversations");
      await expect($("#list [data-conversation] .desk-list-title")).toHaveText(BUSAN);
      await press("#new");
    });
    expect(await tell(JEJU)).toBe(true);
    await kept(JEJU, 2);
    await waitForData(
      INDEX,
      (index) => currentOf(index)?.title === JEJU,
      "Jeju as the current one",
    );
  });

  it("after a relaunch finds the conversation and goes on with it", async () => {
    await browser.reloadSession();
    await shellReady();
    await openApps(ERIS);
    await inFrame(ERIS, async () => {
      await press("#tab-conversations");
      await $("#find").setValue("Busan");
      await browser.waitUntil(async () => (await $$("#list [data-conversation]").length) === 1, {
        timeoutMsg: "the search never narrowed the list to the Busan conversation",
      });
      await expect($("#list [data-conversation] .desk-list-title")).toHaveText(BUSAN);
      await press("#list [data-conversation] button");
      await expect($("#opened-title")).toHaveText(BUSAN);
      // What was said, and Eris' answer: brain-echo answers a line with the line itself
      // (examples/brain-echo/brain.mjs).
      await expect($("#lines article[data-kind=person] p")).toHaveText(BUSAN);
      await expect($("#lines article[data-kind=eris] p")).toHaveText(BUSAN);
      // The window has no field to talk to Eris in: only its search.
      await expect($$("#conversations input, #conversations textarea")).toBeElementsArrayOfSize(1);
      await press("#resume");
      await expect($("#opened-status")).toHaveText(
        "Eris goes on in this conversation with what you say next.",
      );
    });
    await waitForData(
      INDEX,
      (index) => currentOf(index)?.title === BUSAN,
      "Busan as the current one",
    );

    expect(await tell("and book the KTX train")).toBe(true);
    await kept(BUSAN, 4);
    const index = dataFile(INDEX) as Index;
    expect(index.entries?.map((e) => [e.title, e.turns]).sort()).toEqual([
      [BUSAN, 2],
      [JEJU, 1],
    ]);
  });
});
