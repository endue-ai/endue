import { beforeEach, describe, expect, it, vi } from "vitest";
import { installOpenedFiles } from "./open-files";

// The shell's commands and events (host.ts), as the queue sees them.
const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("./host", () => ({ invoke: native.invoke, listen: native.listen }));
let signal: () => void;
const off = vi.fn();
const deferred = <T>() => {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const host = () => ({
  ready: Promise.resolve(),
  commands: { run: vi.fn(async () => {}) },
  report: vi.fn(),
});

beforeEach(() => {
  vi.resetAllMocks();
  native.invoke.mockResolvedValue([]);
  native.listen.mockImplementation(async (_event, next) => {
    signal = next;
    return off;
  });
});

describe("OS file delivery", () => {
  it("attaches its listener before the first drain and waits for runtime readiness", async () => {
    const ready = deferred<void>();
    const registered = deferred<() => void>();
    native.listen.mockImplementation((_event, next) => {
      signal = next;
      return registered.promise;
    });
    native.invoke.mockResolvedValueOnce(["/cold/한 글.pdf"]);
    const h = { ...host(), ready: ready.promise };
    const dispose = installOpenedFiles(h);
    expect(native.listen).toHaveBeenCalledWith("desk://open-files", expect.any(Function));
    signal();
    ready.resolve();
    await Promise.resolve();
    expect(native.invoke).not.toHaveBeenCalled();
    registered.resolve(off);
    await vi.waitFor(() => expect(h.commands.run).toHaveBeenCalledOnce());
    expect(native.invoke).toHaveBeenCalledWith("take_open_files");
    expect(h.commands.run).toHaveBeenCalledWith("desk.files.open", { path: "/cold/한 글.pdf" });
    dispose();
  });

  it("drains arrivals during a pending read and during a file open once, in order", async () => {
    const first = deferred<string[]>();
    const opening = deferred<void>();
    const h = host();
    h.commands.run.mockImplementationOnce(() => opening.promise);
    native.invoke
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(["C:/Docs/two words.png"])
      .mockResolvedValueOnce([]);
    const dispose = installOpenedFiles(h);
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledOnce());
    signal();
    signal();
    first.resolve(["/one.pdf"]);
    await vi.waitFor(() => expect(h.commands.run).toHaveBeenCalledOnce());
    signal();
    opening.resolve();
    await vi.waitFor(() => expect(h.commands.run).toHaveBeenCalledTimes(2));
    expect(h.commands.run.mock.calls).toEqual([
      ["desk.files.open", { path: "/one.pdf" }],
      ["desk.files.open", { path: "C:/Docs/two words.png" }],
    ]);
    expect(native.invoke).toHaveBeenCalledTimes(2);
    dispose();
  });

  it("reports one failed file and continues with the rest without retrying it", async () => {
    const h = host();
    h.commands.run.mockRejectedValueOnce(new Error("Permission denied"));
    native.invoke.mockResolvedValueOnce(["/denied.pdf", "/next.png"]);
    const dispose = installOpenedFiles(h);
    await vi.waitFor(() => expect(h.commands.run).toHaveBeenCalledTimes(2));
    expect(h.report).toHaveBeenCalledOnce();
    expect(h.commands.run.mock.calls[1]).toEqual(["desk.files.open", { path: "/next.png" }]);
    dispose();
  });

  it("stops delivery after disposal and cleans up a listener registered late", async () => {
    const registered = deferred<() => void>();
    native.listen.mockReturnValueOnce(registered.promise);
    const h = host();
    const dispose = installOpenedFiles(h);
    dispose();
    registered.resolve(off);
    await vi.waitFor(() => expect(off).toHaveBeenCalledOnce());
    expect(native.invoke).not.toHaveBeenCalled();
    expect(h.commands.run).not.toHaveBeenCalled();
  });

  it("does not deliver later paths from an already drained batch after disposal", async () => {
    const opening = deferred<void>();
    const h = host();
    h.commands.run.mockReturnValueOnce(opening.promise);
    native.invoke.mockResolvedValueOnce(["/first.png", "/later.pdf"]);
    const dispose = installOpenedFiles(h);
    await vi.waitFor(() => expect(h.commands.run).toHaveBeenCalledOnce());
    dispose();
    signal();
    opening.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.commands.run).toHaveBeenCalledOnce();
    expect(off).toHaveBeenCalledOnce();
  });

  it("reports a drain failure and can handle a later notification", async () => {
    native.invoke
      .mockRejectedValueOnce(new Error("IPC unavailable"))
      .mockResolvedValueOnce(["/later.pdf"]);
    const h = host();
    const dispose = installOpenedFiles(h);
    await vi.waitFor(() => expect(h.report).toHaveBeenCalledOnce());
    signal();
    await vi.waitFor(() => expect(h.commands.run).toHaveBeenCalledOnce());
    dispose();
  });

  it("hands endue:// links to the link opener in their place among the files (#310)", async () => {
    native.invoke.mockResolvedValueOnce(["/a.md", "endue://v1/app/endue.notes", "/b.md"]);
    const order: string[] = [];
    const run = vi.fn(async (_id: string, args: { path: string }) => void order.push(args.path));
    const link = vi.fn(async (entry: string) => void order.push(entry));
    const h = { ...host(), commands: { run }, link };
    const dispose = installOpenedFiles(h);
    await vi.waitFor(() => expect(order).toHaveLength(3));
    expect(order).toEqual(["/a.md", "endue://v1/app/endue.notes", "/b.md"]);
    expect(h.commands.run).toHaveBeenCalledTimes(2);
    dispose();
  });

  it("handles a link handed over before the page is ready once it is (#310)", async () => {
    const ready = deferred<void>();
    native.invoke.mockResolvedValueOnce(["endue://v1/command/endue.notes.new"]);
    const link = vi.fn(async (_entry: string) => {});
    const h = { ...host(), ready: ready.promise, link };
    const dispose = installOpenedFiles(h);
    signal();
    await Promise.resolve();
    expect(native.invoke).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
    ready.resolve();
    await vi.waitFor(() => expect(link).toHaveBeenCalledOnce());
    expect(link).toHaveBeenCalledWith("endue://v1/command/endue.notes.new");
    dispose();
  });
});
