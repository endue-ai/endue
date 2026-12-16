// Eris's delegated work across a relaunch (#1122, #1176; ADR 0507, ADR 0580): she hands three tasks
// to a fake Claude Code, the desk quits and starts again with the same HOME, and the list the core
// keeps shows the task that had finished as it was, the one whose program was still working joined
// (`running`, then `done` with its answer, never started twice) and the one that waited for it
// `interrupted`. The fake program is a shell script in `~/.local/bin`, where the core looks first;
// the desk is relaunched once it is there, so the shell finds Claude Code at its start. The
// spec's desk has no brain: it starts examples/brain-echo, picks it in the rail, and tells Eris a
// line that runs `desk.eris.delegate` through `desk-run`.
import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { browser, expect } from "@wdio/globals";
import {
  BRAINS,
  closeBrains,
  dataFile,
  openBrains,
  press,
  shellReady,
  waitForData,
} from "../support/desk";
import { HOME_VAR } from "../support/driver";

/** Where this spec's echo brain listens: `wdio.conf.ts` points the app's `DESK_ECHO_URL` there. */
const ECHO_PORT = 18789;
const SERVER = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../examples/brain-echo/server.mjs",
);

/** The spec's HOME, where the fake program lives. */
function home(): string {
  const dir = process.env[HOME_VAR];
  if (!dir) throw new Error(`${HOME_VAR} is not set: run the specs through just test-app-e2e`);
  return dir;
}

/**
 * Where its start count and its go file live: Claude Code's own folder, which a confined run of
 * it may write (ADR 0590), where HOME is not.
 */
const notes = () => join(home(), ".claude");

/**
 * A fake Claude Code in stream-json: it notes each start, answers a task that says "quick" at
 * once, and one that says "slow" once `~/.claude/go` is there. The run's PATH is the core's own
 * list, so sleep goes by its path.
 */
function installClaude(): void {
  const bin = join(home(), ".local", "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(notes(), { recursive: true });
  const at = notes();
  const line = (text: string) =>
    JSON.stringify({ type: "result", subtype: "success", result: text, session_id: "e2e" });
  const script = `#!/bin/sh
for prompt; do :; done
case "$prompt" in
  *quick*) echo quick >> '${at}/starts'; echo '${line("Quick answer.")}' ;;
  *slow*) echo slow >> '${at}/starts'
    while [ ! -e '${at}/go' ]; do /bin/sleep 0.1; done
    echo '${line("Slow answer.")}' ;;
  *) echo other >> '${at}/starts'; echo '${line("Other answer.")}' ;;
esac
`;
  const path = join(bin, "claude");
  writeFileSync(path, script);
  chmodSync(path, 0o755);
}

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

/** Say `text` to Eris on the talk line, as the keys would (`eris-glow.spec.ts`). */
const tell = (text: string) =>
  browser.execute((text: string) => {
    const input = document.querySelector<HTMLInputElement>("#composer-input");
    if (!input) return false;
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    for (const key of ["ArrowUp", "Enter"])
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    return true;
  }, text);

/** The echo brain, picked in the avatar's menu as a person does (`persist.spec.ts`). */
async function pickEcho(): Promise<void> {
  await openBrains();
  await press(`${BRAINS} [data-key=brain-echo]`);
  type Settings = { desk?: Record<string, unknown> };
  const picked = (value: unknown) =>
    (value as Settings | undefined)?.desk?.["brain.use"] === "echo";
  await waitForData("settings.json", picked, "brain.use: echo under desk");
  await closeBrains();
}

const TASKS = [
  { source: "local", agent: "claude", task: "quick: say hello" },
  { source: "local", agent: "claude", task: "slow: read the notes" },
  { source: "local", agent: "claude", task: "then sum the notes up", after: [2] },
];

type Kept = { tasks?: { id: string; state: string; text: string }[] };
/** The batch's tasks as the core keeps them (`delegations/batch-1.json`, ADR 0507). */
const BATCH = "delegations/batch-1.json";
const tasksOf = (value: unknown) => (value as Kept | undefined)?.tasks ?? [];
const states = (value: unknown) => tasksOf(value).map((task) => task.state);
const same = (a: string[], b: string[]) => a.join() === b.join();

describe("eris: delegated work across a relaunch", () => {
  let echo: ChildProcess | undefined;

  before(async () => {
    echo = await startEcho();
    installClaude();
    // The shell reads the agents found at its start: once more, now that Claude Code is there.
    await browser.reloadSession();
    await shellReady();
    await pickEcho();
  });

  after(() => {
    echo?.kill();
    writeFileSync(join(notes(), "go"), "");
  });

  it("delegates three tasks: one ends, one works, one waits for it", async () => {
    const line = `tool desk-run: ${JSON.stringify({ command: "desk.eris.delegate", args: { tasks: TASKS } })}`;
    expect(await tell(line)).toBe(true);
    await browser.waitUntil(
      async () => same(states(dataFile(BATCH)), ["done", "running", "queued"]),
      {
        timeout: 30_000,
        timeoutMsg: `${BATCH} never held done, running and queued: ${JSON.stringify(dataFile(BATCH))}`,
      },
    );
    expect(tasksOf(dataFile(BATCH))[0]?.text).toBe("Quick answer.");
  });

  it("after a relaunch lists the finished task, joins the working one and interrupts the waiting one", async () => {
    await browser.reloadSession();
    await shellReady();
    await waitForData(
      BATCH,
      (value) => same(states(value), ["done", "running", "interrupted"]),
      "done, running (joined) and interrupted",
    );
    writeFileSync(join(notes(), "go"), "");
    await waitForData(
      BATCH,
      (value) => same(states(value), ["done", "done", "interrupted"]),
      "the joined task done",
    );
    expect(tasksOf(dataFile(BATCH))[1]?.text).toBe("Slow answer.");
    // Each program ran once: the joined one was never started again, the waiting one not at all.
    // The first two start together (delegation.ts runs up to four at once), in either order.
    const starts = readFileSync(join(notes(), "starts"), "utf8").split("\n").filter(Boolean);
    expect(starts.sort()).toEqual(["quick", "slow"]);
  });
});
