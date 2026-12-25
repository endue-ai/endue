// The folder Eris works in as the desk keeps it (ADR 0892): in step with the core, whatever order
// its answers come in, and honest when a folder could not be given.
import {
  BridgeClient,
  type BridgeEvent,
  browserStub,
  StubError,
  type StubHandlers,
  type WorkRun,
} from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import { Work, workFor } from "./state";
import { workFake } from "./testing";

const settled = () => new Promise((done) => setTimeout(done));

/** Work that follows a core with `kind`'s folders; `more` answers in place of its own. */
async function follows(kind: string, more: StubHandlers = {}) {
  const fake = workFake((event) => stub.emit(event), kind);
  const stub = browserStub({ ...fake.handlers, ...more });
  const work = new Work();
  const heard = vi.fn();
  work.watch(heard);
  const off = work.follow(new BridgeClient(stub));
  await settled();
  const asked = (method: string) =>
    stub.calls.filter((call) => call.method === method).map((call) => call.params);
  return { fake, stub, work, heard, off, asked };
}

const run = (runId: string, command = "npm test"): WorkRun => ({
  runId,
  command,
  folder: "~/code/desk",
  startedAt: "2026-12-22T00:00:00Z",
});
const ran = (data: object): BridgeEvent => ({ event: "work.run", data }) as BridgeEvent;

describe("following the core", () => {
  it("knows nothing until the core has answered, then what it says", async () => {
    expect(new Work().now()).toMatchObject({ known: false, folder: null, recent: [] });
    const { work, asked, heard } = await follows("folder");
    expect(asked("work.get")).toEqual([{ scope: { permission: "brain:converse" } }]);
    expect(work.now()).toMatchObject({ known: true, confined: true, access: "edit" });
    expect(work.now().folder?.name).toBe("desk");
    expect(work.now().recent).toHaveLength(3);
    expect(heard).toHaveBeenCalled();
  });

  it("stays unknown on a core that has no work in a folder", async () => {
    const stub = browserStub({});
    const work = new Work();
    work.follow(new BridgeClient(stub));
    await settled();
    expect(work.now().known).toBe(false);
  });

  it("takes a folder given elsewhere at once, and its end", async () => {
    const { work, stub } = await follows("1");
    const folder = { path: "~/x", name: "x", access: "read" } as const;
    stub.emit({ event: "work.changed", data: { folder } } as BridgeEvent);
    expect(work.now()).toMatchObject({ folder, access: "read" });
    stub.emit({ event: "work.changed", data: {} } as BridgeEvent);
    expect(work.now().folder).toBeNull();
    // What the next folder allows stays as it was chosen last.
    expect(work.now().access).toBe("read");
  });

  it("lists the programs that run, each once, and not what they print", async () => {
    const { work, stub, heard } = await follows("folder");
    stub.emit(ran({ runId: "r1", kind: "started", run: run("r1") }));
    stub.emit(ran({ runId: "r1", kind: "started", run: run("r1") }));
    stub.emit(ran({ runId: "r2", kind: "started", run: run("r2") }));
    expect(work.now().runs.map((one) => one.runId)).toEqual(["r1", "r2"]);
    heard.mockClear();
    stub.emit(ran({ runId: "r1", kind: "output", text: "ok\n" }));
    expect(heard).not.toHaveBeenCalled();
    stub.emit(ran({ runId: "r1", kind: "ended", code: 0 }));
    expect(work.now().runs.map((one) => one.runId)).toEqual(["r2"]);
  });

  it("drops an answer that comes after a newer one was asked for", async () => {
    const answers: ((value: unknown) => void)[] = [];
    const { work } = await follows("1", {
      "work.get": () => new Promise((done) => answers.push(done as never)) as never,
    });
    void work.refresh();
    await settled();
    const folder = (name: string) => ({ path: `~/${name}`, name, access: "edit" });
    answers[1]?.({ folder: folder("new"), recent: [], confined: true, runs: [] });
    answers[0]?.({ folder: folder("old"), recent: [], confined: true, runs: [] });
    await settled();
    expect(work.now().folder?.name).toBe("new");
  });

  it("hears nothing once it no longer follows", async () => {
    const { work, stub, off, asked } = await follows("1");
    off();
    stub.emit({ event: "work.changed", data: { folder: run("x") } } as unknown as BridgeEvent);
    expect(work.now().folder).toBeNull();
    expect(await work.give("~/code/desk")).toBe(false);
    await work.end();
    expect(asked("work.set")).toEqual([]);
    expect(asked("work.clear")).toEqual([]);
  });
});

describe("giving her a folder", () => {
  it("asks for what the person chose before, and keeps it only when told", async () => {
    const { work, fake } = await follows("1");
    await work.allow("read");
    expect(fake.given).toEqual([]);
    expect(await work.give("~/code/api")).toBe(true);
    expect(await work.give("~/code/api", { keep: true })).toBe(true);
    expect(work.now().folder).toMatchObject({ name: "api", access: "read", kept: true });
    expect(await work.give("~/code/api", { keep: false })).toBe(true);
    expect(work.now().folder?.kept).toBeUndefined();
    expect(fake.given).toEqual([
      { path: "~/code/api", access: "read" },
      { path: "~/code/api", access: "read", keep: true },
      { path: "~/code/api", access: "read", keep: false },
    ]);
  });

  it("changes what she may do in the folder she has, once", async () => {
    const { work, fake } = await follows("folder");
    await work.allow("edit");
    expect(fake.given).toEqual([]);
    await work.allow("read");
    expect(fake.given).toEqual([{ path: "~/code/desk", access: "read" }]);
    expect(work.now()).toMatchObject({ access: "read", folder: { access: "read" } });
  });

  it.each([
    ["~", "tooWide"],
    ["~/code/gone", "missing"],
  ])("says why %s was not taken, and stays in the folder it had", async (path, trouble) => {
    const { work } = await follows("folder");
    expect(await work.give(path, { access: "read" })).toBe(false);
    expect(work.now()).toMatchObject({ trouble, access: "edit", folder: { name: "desk" } });
    expect(await work.give("~/code/api")).toBe(true);
    expect(work.now().trouble).toBeNull();
  });

  it("has one word for any other failure", async () => {
    const { work } = await follows("1", {
      "work.set": () => {
        throw new StubError("permission_denied", "no");
      },
    });
    expect(await work.give("~/code/desk")).toBe(false);
    expect(work.now()).toMatchObject({ trouble: "failed", folder: null, access: "edit" });
  });

  it("gives what is picked in the system's window, and nothing when it is closed", async () => {
    const { work, fake, asked } = await follows("1");
    expect(await work.choose()).toBe(true);
    expect(asked("dialog.open")).toEqual([{ kind: "folders" }]);
    expect(work.now().folder?.path).toBe("~/code/api");
    fake.picked = null;
    expect(await work.choose()).toBe(false);
    expect(work.now()).toMatchObject({ trouble: null, folder: { path: "~/code/api" } });
  });

  it("says so when the system's window does not open", async () => {
    const { work } = await follows("1", {
      "dialog.open": () => {
        throw new StubError("internal", "no portal");
      },
    });
    expect(await work.choose()).toBe(false);
    expect(work.now().trouble).toBe("failed");
  });
});

it("ends the work, and stops one program of it", async () => {
  const { work, fake, asked } = await follows("folder");
  fake.runs = [run("r1"), run("r2")];
  await work.refresh();
  await work.stop("r1");
  expect(asked("work.stop")).toEqual([{ runId: "r1", scope: { permission: "brain:converse" } }]);
  expect(work.now().runs.map((one) => one.runId)).toEqual(["r2"]);
  await work.end();
  expect(work.now()).toMatchObject({ folder: null, runs: [] });
});

it("is one for a desk", () => {
  const store = new Store(emptyState("en"));
  expect(workFor(store)).toBe(workFor(store));
  expect(workFor(new Store(emptyState("en")))).not.toBe(workFor(store));
});
