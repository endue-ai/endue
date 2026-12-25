// @vitest-environment jsdom
// How a failure is said (ui/answer.js) and shown (the view's status line): a sentence of the app's
// stays whole over the footer until it is put away or something else is said, the desk's code is
// never read out, and what the app refuses to run is a warning.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import type { Status } from "../../../packages/ui/src/index";
import { answerer, failed, guarded } from "../ui/answer.js";
import { Refusal } from "../ui/execute.js";
import { AgentRefusal } from "../ui/features/audit/gate.js";
import { RunError } from "../ui/run.js";
import { createView } from "../ui/view.js";

const html = readFileSync("apps/database/ui/index.html", "utf8");
const LOCKED = "Could not open the database: SSL connection refused, permission denied";

describe("what a failure is said as", () => {
  it("keeps the app's own sentence, also one that quotes a server", () => {
    expect(failed(new Error(LOCKED))).toEqual({ text: LOCKED });
    expect(failed(new RunError("sqlite3 is not installed.", "missing"))).toEqual({
      text: "sqlite3 is not installed.",
    });
  });

  it("warns of what the app does not run or send", () => {
    for (const refusal of [new Refusal("Nothing to run."), new AgentRefusal("Not on this one.")])
      expect(failed(refusal)).toEqual({ text: refusal.message, tone: "warning" });
  });

  it("leaves an error of the desk's or of the page's code to its kind", () => {
    const denied = new StubError("permission_denied", "fs:read ~/a.sql");
    const broken = new TypeError("Cannot read properties of undefined (reading 'id')");
    expect(failed(denied)).toEqual({ error: denied });
    expect(failed(broken)).toEqual({ error: broken });
    expect(failed("gone")).toEqual({ error: "gone" });
  });

  it("says a command's failure and passes it on, and says nothing of a cancel", async () => {
    const said: Status[] = [];
    const handlers = new Map<string, (args: unknown) => unknown>();
    const on = answerer(
      { on: (name, handler) => void handlers.set(name, handler) },
      { say: (status) => void said.push(status) },
    );
    on("a", () => Promise.reject(new Refusal("Nothing to run.")));
    on("b", () => Promise.reject(new StubError("cancelled", "stopped")));
    await expect(handlers.get("a")?.({})).rejects.toThrow("Nothing to run.");
    await expect(handlers.get("b")?.({})).rejects.toThrow("stopped");
    expect(said).toEqual([{ text: "Nothing to run.", tone: "warning" }]);
    expect(() => on("a", () => 1)).toThrow();
  });
});

describe("where it stands", () => {
  const $ = (id: string) => document.getElementById(id) as HTMLElement;
  const mount = () => createView(document, vi.fn());

  beforeEach(() => {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/gu, "");
  });

  it("puts a failure whole over the footer and a sentence in it", async () => {
    const view = mount();
    const long = `Could not connect to ${"billing-".repeat(40)}: password authentication failed`;
    await guarded(view)(() => Promise.reject(new Error(long)))();
    expect($("status").textContent).toBe("");
    expect($("notice").textContent).toMatch(/password authentication failed/iu);
    expect($("notice").querySelector("[role=alert]")).not.toBeNull();
    view.say("Copied as CSV.");
    expect($("status").textContent).toBe("Copied as CSV.");
    expect($("notice").childElementCount).toBe(0);
  });

  it("is put away by its close button", () => {
    const view = mount();
    view.say({ text: "The connection is gone." });
    $("notice").querySelector<HTMLButtonElement>(".desk-error-close")?.click();
    expect($("notice").childElementCount).toBe(0);
  });
});
