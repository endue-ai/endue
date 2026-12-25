// The made-up machine behind LK-07's look spec (look-lk07.spec.ts): git in a seeded repository,
// Docker Studio's fake engine, a folder for API Studio, a Mac's processes for Ports and Traffic,
// adb for the Android emulator and the inspector's recorded answers.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { docker } from "../../../apps/docker-studio/dev/fake/cli.mjs";
import { createWorld, seedEvents } from "../../../apps/docker-studio/dev/fake/world.mjs";
import { macos as owners } from "../../../apps/owners/tests/fixtures";
import { full, inUse } from "../../../apps/traffic/tests/places-fixtures";

const repo = join(import.meta.dirname, "../../..");
const read = (path: string) => fs.readFileSync(join(repo, path), "utf8");

export type Call = (method: string, params: Record<string, unknown>) => unknown;
/** A program's run as the page hears it: what it printed and how it ended (null: still running). */
export type Run = { out?: string; err?: string; code: number | null; encoding?: string };
/** git, run in the made-up repository at `root()`. */
export const gitIn =
  (root: () => string): Call =>
  (method, params) => {
    if (method !== "proc.spawn") return undefined;
    const {
      command,
      args = [],
      cwd,
    } = params as { command: string; args?: string[]; cwd?: string };
    if (!/(^|\/)git$/.test(command)) return { err: `${command}: not found\n`, code: 127 };
    const done = spawnSync("git", args, { cwd: cwd || root(), encoding: "utf8" });
    return { out: done.stdout, err: done.stderr, code: done.status } satisfies Run;
  };

/** docker, answered by Docker Studio's seeded engine; a stream stops after a beat. */
export const engine = (): Call => {
  const world = createWorld(Date.parse("2026-12-14T09:00:00Z"));
  seedEvents(world);
  return (method, params) => {
    if (method !== "proc.spawn") return undefined;
    return new Promise<Run>((done) => {
      const run: Run = { out: "", err: "", code: null };
      const io = { onKill() {}, onInput() {} };
      docker(world, (params.args ?? []) as string[], {
        ...io,
        out: (text: string) => {
          run.out += text;
        },
        err: (text: string) => {
          run.err += text;
        },
        exit: (code: number) => done(Object.assign(run, { code })),
      });
      setTimeout(() => done(run), 300);
    });
  };
};

/** fs.* over a folder here, `~` its root: API Studio's collections. */
export const disk =
  (root: () => string): Call =>
  (method, params) => {
    const at = (path: unknown) => join(root(), `${path}`.replace(/^~\/?/, ""));
    const stat = (path: string) => {
      const s = fs.statSync(path);
      return { kind: s.isDirectory() ? "dir" : "file", size: s.size, modified: s.mtimeMs };
    };
    const path = at(params.path);
    if (method === "fs.read") return { content: fs.readFileSync(path, "utf8"), encoding: "utf8" };
    if (method === "fs.stat") return stat(path);
    if (method === "fs.watch") return { watchId: `w-${params.path}` };
    if (method === "fs.mkdir") fs.mkdirSync(path, { recursive: true });
    if (method === "fs.write") fs.writeFileSync(path, `${params.content}`);
    if (method === "fs.mkdir" || method === "fs.write") return {};
    if (method !== "fs.list") return undefined;
    const names = fs.readdirSync(path);
    return { entries: names.map((name) => ({ name, ...stat(join(path, name)) })) };
  };
export const FS = [
  "fs.read",
  "fs.stat",
  "fs.watch",
  "fs.unwatch",
  "fs.mkdir",
  "fs.write",
  "fs.list",
];

/** A file's bytes in the ranges an app reads them, base64. */
export const bytes = (file: Uint8Array, params: Record<string, unknown>) => {
  const from = Number(params.offset ?? 0);
  const to = params.length === undefined ? file.length : from + Number(params.length);
  const content = Buffer.from(file.subarray(from, to)).toString("base64");
  return { content, encoding: "base64", size: file.length };
};
/** The data app's disk: one JSON file. */
export const JSON_FILE = new TextEncoder().encode(read("apps/docker-studio/app.json"));

/** A Mac's processes and listeners, as Ports and Traffic read them. */
export const mac = (page: Page) =>
  Promise.all([
    page.clock.setFixedTime(new Date("2026-11-29T09:00:00")),
    page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
      Object.defineProperty(navigator, "gpu", { value: undefined });
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind, ...more) {
        return kind === "2d" ? context.call(this, kind, ...more) : null;
      } as typeof context;
    }),
  ]);
export const FEEDS: Record<string, unknown> = {
  "cmd:desk.agents.runs": { runs: owners.feeds.runs },
  "cmd:endue.terminal.sessions": owners.feeds.terminals,
  "cmd:endue.docker-studio.containers": owners.feeds.containers,
};

/** The traffic app's made-up database of places, in its folder and in use. */
const placeBytes = new Map<string, Uint8Array>();
export const places = inUse({ bytes: placeBytes }, full());
export const [[placesPath, placesFile]] = [...placeBytes] as [[string, Uint8Array]];

/** adb and the emulator, as the Android emulator's fixture answers them. */
export const PNG = fs
  .readFileSync(join(repo, "apps/images/tests/fixtures/exif.png"))
  .toString("base64");
export const ADB: Array<[RegExp, string]> = [
  [/-list-avds$/, "Pixel_Test\nTablet\n"],
  [/ devices -l$/, "List of devices attached\nemulator-5554\tdevice transport_id:12\n"],
  [/emu avd name$/, "Pixel_Test\r\nOK\r\n"],
  [/sys.boot_completed$/, "1\n"],
  [/pm list packages -3$/, "package:demo.notes\n"],
  [/logcat -d/, "I TestApp: Started\nW ActivityManager: Resumed\n"],
];
export const inspected = JSON.parse(read("apps/inspector/tests/golden/answers.json"));
export const visit = (page: Page, path: string) =>
  page.evaluate(
    (path) =>
      (
        window as unknown as { __lkHost: { command(n: string, a: unknown): Promise<unknown> } }
      ).__lkHost.command("desk.files.visit", { buffer: `file:${path}`, path }),
    path,
  );
