// A command run for a person's gesture says why it failed (#582): one error notice naming the
// command and the reason, both in the desk's language, and a log line; `cancelled` (the person backed
// out) says nothing.
import {
  BridgeCallError,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  stubCommands,
} from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandError, Commands } from "./commands";
import { runGesture } from "./gesture";
import type { NoticeInput } from "./notify";

/** A real registry on the browser stub, and a notice sink that keeps what it is told. */
async function desk(run: () => unknown) {
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const stub = browserStub({ ...registry.handlers });
  const commands = new Commands(new BridgeClient(stub));
  commands.define("desk.files.save", { title: "Save the file", owner: "desk", run });
  await commands.settled();
  const notices: NoticeInput[] = [];
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  return { commands, notices, log, notify: (input: NoticeInput) => void notices.push(input) };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("runGesture", () => {
  it("a failing command posts one error notice naming the command and the reason, and logs it", async () => {
    const d = await desk(() => {
      throw new Error("disk is full");
    });
    await expect(runGesture(d, "desk.files.save")).resolves.toBe(false);
    expect(d.notices).toEqual([
      { caller: "desk", title: "Save the file failed", body: "disk is full", level: "error" },
    ]);
    expect(d.log).toHaveBeenCalledOnce();
    expect(String(d.log.mock.calls[0]?.[0])).toContain("desk.files.save");
  });

  it("a bridge error's method and code are not in the notice, and stay in the log", async () => {
    const why = "Codex is not installed anywhere the desk looks";
    const d = await desk(() => {
      throw new BridgeCallError("agents.ask", { code: "unsupported", message: why });
    });
    await expect(runGesture(d, "desk.files.save")).resolves.toBe(false);
    expect(d.notices).toEqual([
      { caller: "desk", title: "Save the file failed", body: why, level: "error" },
    ]);
    expect(String(d.log.mock.calls[0]?.[1])).toContain(`agents.ask: unsupported: ${why}`);
  });

  it("says why in the desk's words, never the system's own, whatever the desk's language", async () => {
    const d = await desk(() => {
      throw new BridgeCallError("fs.write", { code: "io_error", message: "ENOSPC: no space left" });
    });
    await runGesture(d, "desk.files.save");
    vi.stubGlobal("document", { documentElement: { lang: "ko" } });
    await runGesture(d, "desk.files.save");
    expect(d.notices).toEqual([
      {
        caller: "desk",
        title: "Save the file failed",
        body: "The disk is full. Free some space, then try again.",
        level: "error",
      },
      {
        caller: "desk",
        title: "Save the file 실패",
        body: expect.stringMatching(/^디스크.*\. .*\.$/u),
        level: "error",
      },
    ]);
  });

  it("a cancelled command posts nothing and logs nothing", async () => {
    const d = await desk(() => {
      throw new CommandError("cancelled", "the person closed the pick");
    });
    await expect(runGesture(d, "desk.files.save")).resolves.toBe(false);
    expect(d.notices).toEqual([]);
    expect(d.log).not.toHaveBeenCalled();
  });

  it("a command that answers posts nothing, and one the registry does not know is named by its id", async () => {
    const d = await desk(() => "saved");
    await expect(runGesture(d, "desk.files.save", { buffer: "b1" })).resolves.toBe(true);
    expect(d.notices).toEqual([]);
    await expect(runGesture(d, "example.nowhere")).resolves.toBe(false);
    expect(d.notices).toHaveLength(1);
    expect(d.notices[0]).toMatchObject({
      caller: "desk",
      title: "example.nowhere failed",
      level: "error",
    });
    expect(d.notices[0]?.body).toBeTruthy();
  });
});
