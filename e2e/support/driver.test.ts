import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_VAR, appEnv, appPid, attachedTo, desksAtOnce, keepTry, saveData } from "./driver";

// The spec files load their own copy of driver.ts, apart from the one wdio.conf.ts starts the
// app with: the pid reaches them through the environment, as the app's HOME and log do.
describe("the running app's pid", () => {
  afterEach(() => {
    delete process.env[APP_VAR];
  });

  it("appPid reads the pid startDriver leaves in E2E_APP_PID", () => {
    expect(APP_VAR).toBe("E2E_APP_PID");
    process.env[APP_VAR] = "4242";
    expect(appPid()).toBe(4242);
    for (const value of ["", "none", "0", "-1", "1.5"]) {
      process.env[APP_VAR] = value;
      expect(appPid()).toBeUndefined();
    }
    delete process.env[APP_VAR];
    expect(appPid()).toBeUndefined();
  });
});

describe("how many desks a run has at once", () => {
  it("is one where they show, for each takes the screen and the keys", () => {
    expect(desksAtOnce({})).toBe(1);
  });

  it("is four off screen, and one on a CI runner", () => {
    expect(desksAtOnce({ DESK_COMPOSITOR_HEADLESS: "1" })).toBe(4);
    expect(desksAtOnce({ DESK_COMPOSITOR_HEADLESS: "1", CI: "true" })).toBe(1);
  });

  it("is the number asked for, if it is one", () => {
    expect(desksAtOnce({ DESK_E2E_DESKS: "2" })).toBe(2);
    expect(desksAtOnce({ DESK_E2E_DESKS: "6", CI: "true" })).toBe(6);
    for (const DESK_E2E_DESKS of ["", "0", "-1", "1.5", "many"]) {
      expect(desksAtOnce({ DESK_E2E_DESKS }), DESK_E2E_DESKS).toBe(1);
    }
  });
});

describe("the app's environment", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes nothing of the runner's desk but that it draws off screen", () => {
    vi.stubEnv("DESK_PROFILE", "mine");
    vi.stubEnv("XDG_DATA_HOME", "/mine");
    vi.stubEnv("DESK_COMPOSITOR_HEADLESS", "1");
    const env = appEnv("/repo", "/home", "init.yaml");
    expect(env).toMatchObject({ HOME: "/home", DESK_COMPOSITOR_HEADLESS: "1" });
    expect(env).not.toHaveProperty("DESK_PROFILE");
    expect(env).not.toHaveProperty("XDG_DATA_HOME");
  });

  it("keeps its icon out of the person's menu bar off screen, and has one in sight", () => {
    vi.stubEnv("DESK_NO_TRAY", undefined);
    vi.stubEnv("DESK_COMPOSITOR_HEADLESS", undefined);
    expect(appEnv("/repo", "/home", "init.yaml")).not.toHaveProperty("DESK_NO_TRAY");
    vi.stubEnv("DESK_COMPOSITOR_HEADLESS", "1");
    expect(appEnv("/repo", "/home", "init.yaml")).toMatchObject({ DESK_NO_TRAY: "1" });
  });

  it("has no brain of the computer's own, unless the spec names one", () => {
    const env = appEnv("/repo", "/home", "init.yaml");
    // Left out, the desk looks for each program on PATH, and for Ollama at its own port.
    for (const program of [env.DESK_CODEX_PATH, env.DESK_CLAUDE_PATH]) {
      expect(program).toBeTruthy();
      expect(existsSync(String(program)), program).toBe(false);
    }
    expect(env.DESK_OLLAMA_URL).toBeTruthy();
    expect(env.DESK_OLLAMA_URL).not.toContain(":11434");
    const named = { DESK_OLLAMA_URL: "http://127.0.0.1:1234" };
    expect(appEnv("/repo", "/home", "init.yaml", named)).toMatchObject(named);
  });
});

describe("a relaunch's session", () => {
  it("attaches where the new desk listens, keeping what else was asked", () => {
    const asked = {
      browserName: "chrome",
      "wdio:enforceWebDriverClassic": true,
      "goog:chromeOptions": { debuggerAddress: "127.0.0.1:1000", args: ["--x"] },
    };
    expect(attachedTo(asked, "127.0.0.1:2000")).toEqual({
      ...asked,
      "goog:chromeOptions": { debuggerAddress: "127.0.0.1:2000", args: ["--x"] },
    });
    // The session's own capabilities are left as they were.
    expect(asked["goog:chromeOptions"].debuggerAddress).toBe("127.0.0.1:1000");
  });

  it("attaches in W3C's form too", () => {
    const asked = { alwaysMatch: { browserName: "chrome" }, firstMatch: [{}] };
    expect(attachedTo(asked, "127.0.0.1:2000")).toEqual({
      alwaysMatch: {
        browserName: "chrome",
        "goog:chromeOptions": { debuggerAddress: "127.0.0.1:2000" },
      },
      firstMatch: [{}],
    });
  });
});

describe("a try that failed", () => {
  it("keeps its records, which the next try writes anew", () => {
    const results = mkdtempSync(join(tmpdir(), "endue-tries-"));
    try {
      const write = (name: string, text: string) => writeFileSync(join(results, name), text);
      const read = (name: string) => readFileSync(join(results, name), "utf8");
      write("apps.spec.ts.log", "failed");
      write("apps.spec.ts.frames.jsonl", "its frames");
      write("apps.spec.ts.first-try.log", "of a run before");
      write("a11y.spec.ts.log", "another spec's");
      keepTry(results, "apps.spec.ts");
      expect(readdirSync(results).sort()).toEqual([
        "a11y.spec.ts.log",
        "apps.spec.ts.first-try.frames.jsonl",
        "apps.spec.ts.first-try.log",
      ]);
      expect(read("apps.spec.ts.first-try.log")).toBe("failed");
    } finally {
      rmSync(results, { recursive: true, force: true });
    }
  });
});

describe("native failure data", () => {
  let root: string | undefined;
  function paths() {
    root = mkdtempSync(join(tmpdir(), "endue-test-data-"));
    const source = join(root, "state");
    mkdirSync(source);
    return { source, copy: join(root, "copy") };
  }

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("keeps the app state and omits the browser profile and sockets", () => {
    const { source, copy } = paths();
    mkdirSync(join(source, "cef"));
    writeFileSync(join(source, "cef", "Preferences"), '{"fixture":"endue"}');
    writeFileSync(join(source, "store.json"), '{"fixture":"endue"}');
    writeFileSync(join(source, "endue.sock"), "");
    mkdirSync(join(copy, "cef"), { recursive: true });
    writeFileSync(join(copy, "cef", "Preferences"), "endue");
    saveData(copy, source);
    expect(readFileSync(join(copy, "store.json"), "utf8")).toBe('{"fixture":"endue"}');
    expect(readdirSync(copy)).toEqual(["store.json"]);
  });

  it.skipIf(process.platform === "win32")("omits links from a failed native run", () => {
    const { source, copy } = paths();
    mkdirSync(join(source, "cef"));
    symlinkSync("endue-missing", join(source, "cef", "SingletonLock"));
    symlinkSync("endue-missing", join(source, "apps.json"));
    saveData(copy, source);
    expect(existsSync(copy)).toBe(true);
    expect(readdirSync(copy)).toEqual([]);
  });
});
