import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { type CefDesk, freePort, launchCef } from "./cef";

// A stand-in for the desk: it leaves a program behind in its process group (as a desk's `log
// stream` or a desk it started again did, #1586), answers DevTools' target list on its port, and
// says it is ready unless told not to. Told to hang, it takes the connection and never answers, as
// a desk does whose main thread waits for the system.
const FAKE = `#!${process.execPath}
if (process.env.ONLY_CHECKED) process.exit(0);
const { spawn } = require("node:child_process");
const http = require("node:http");
const left = spawn("/bin/sleep", ["300"], { stdio: "ignore" });
console.log("left " + left.pid);
const port = Number(process.env.DESK_REMOTE_DEBUGGING_PORT);
const pages = JSON.stringify([{ type: "page", url: "desk-app://app/index.html" }]);
const answer = (_, res) => process.env.HANGS || res.end(pages);
http.createServer(answer).listen(port, "127.0.0.1", () => {
  if (!process.env.NEVER_READY) console.log("endue ready");
});
process.on("SIGTERM", () => process.exit(0));
`;

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Whether the program at `pid` has ended. One that was just killed is there a moment longer, until the
 * system lets go of it, and on a busy computer the question comes before that.
 */
async function ended(pid: number): Promise<boolean> {
  for (let i = 0; i < 100 && alive(pid); i++) await delay(50);
  return !alive(pid);
}

/** The pid of the program the stand-in left, once its log says so. */
async function leftBehind(log: string): Promise<number> {
  for (let i = 0; i < 100; i++) {
    const pid = Number(/^left (\d+)$/m.exec(readFileSync(log, "utf8"))?.[1]);
    if (pid > 0) return pid;
    await delay(50);
  }
  throw new Error("the stand-in never started");
}

describe.skipIf(process.platform === "win32")("a desk's stop", () => {
  let dir: string | undefined;
  const fake = (env: NodeJS.ProcessEnv = {}) => {
    dir = mkdtempSync(join(tmpdir(), "endue-cef-"));
    const binary = join(dir, "desk.cjs");
    writeFileSync(binary, FAKE);
    chmodSync(binary, 0o755);
    // macOS checks a script before its first start, for seconds while the Mac is busy: let that be
    // over before a start is timed.
    spawnSync(binary, { env: { ...process.env, ONLY_CHECKED: "1" } });
    const log = join(dir, "desk.log");
    writeFileSync(log, "");
    return { binary, log, home: dir, env: { ...process.env, ...env } };
  };

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("ends what the desk left behind in its process group", async () => {
    const options = fake();
    const desk = await launchCef({ ...options, port: await freePort(), timeoutMs: 15_000 });
    const left = await leftBehind(options.log);
    expect(alive(left)).toBe(true);
    await desk.stop();
    expect(await ended(left)).toBe(true);
  }, 30_000);

  it("is told the desk while it starts, and a start that never got ready leaves nothing", async () => {
    const options = fake({ NEVER_READY: "1" });
    let told: CefDesk | undefined;
    const started = launchCef({
      ...options,
      port: await freePort(),
      timeoutMs: 2_000,
      spawned: (desk) => {
        told = desk;
      },
    });
    expect(told?.pid).toBeGreaterThan(0);
    const left = await leftBehind(options.log);
    await expect(started).rejects.toThrow(/not ready within 2 s/);
    expect(await ended(left)).toBe(true);
  }, 30_000);

  it("a desk that hangs as it starts is given up in time, and ended", async () => {
    const options = fake({ HANGS: "1" });
    const port = await freePort();
    const started = launchCef({ ...options, port, timeoutMs: 1_000, answerMs: 300 });
    const left = await leftBehind(options.log);
    await expect(started).rejects.toThrow(/not ready within 1 s/);
    expect(await ended(left)).toBe(true);
  }, 15_000);
});
