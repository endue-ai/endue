import { describe, expect, it } from "vitest";
import { disk, mount, note } from "./harness";

const A = note("~/Notes/a.md");
const changedOnDisk = (watchId: string) =>
  ({ event: "fs.changed", data: { watchId, path: A.path, change: "modified" } }) as const;

describe("changes on disk", () => {
  it("a change on disk runs desk.files.changed with the path", async () => {
    const answered: unknown[] = [];
    const files = { [A.path]: "# A\n" };
    const { host, ran, settle } = await mount({
      handlers: { ...disk(files), "fs.watch": () => ({ watchId: "w1" }) },
      commands: {
        "desk.files.changed": (args) => {
          answered.push(args);
          return "reloaded";
        },
      },
    });
    await host.command("desk.files.visit", A);
    files[A.path] = "# A, edited in another program\n";
    host.emit(changedOnDisk("w1"));
    await settle();
    expect(host.ran).toEqual([{ name: "desk.files.changed", args: { path: A.path } }]);
    expect(ran("desk.files.changed")).toEqual([{ path: A.path }]);
    expect(answered).toEqual([{ path: A.path }]);
  });

  it("changes for a closed note or an unknown watch run nothing", async () => {
    const files = { [A.path]: "# A\n" };
    const { host, ran, settle } = await mount({
      handlers: { ...disk(files), "fs.watch": () => ({ watchId: "w1" }) },
    });
    await host.command("desk.files.visit", A);
    files[A.path] = "# A, edited elsewhere\n";
    host.emit(changedOnDisk("w9"));
    await settle();
    expect(ran("desk.files.changed")).toEqual([]);

    host.emit(changedOnDisk("w1"));
    await settle();
    expect(ran("desk.files.changed")).toHaveLength(1);

    await host.command("desk.buffers.closed", { buffer: A.buffer });
    host.emit(changedOnDisk("w1"));
    await settle();
    expect(ran("desk.files.changed")).toHaveLength(1);
  });

  it("the change a note's own save makes is no news: nothing reloads or asks (#1691)", async () => {
    // Notes saves by itself once the keys pause; the watch on the file hears that write too.
    const files = { [A.path]: "# A\n" };
    const m = await mount({
      handlers: { ...disk(files), "fs.watch": () => ({ watchId: "w1" }) },
    });
    await m.host.command("desk.files.visit", A);
    m.app.edit("# A\n\nBuy milk");
    await m.app.save(A.buffer, false);
    expect(files[A.path]).toBe("# A\n\nBuy milk");
    m.host.emit(changedOnDisk("w1"));
    await m.settle();
    expect(m.ran("desk.files.changed")).toEqual([]);
    // Another program writes something else: that is news.
    files[A.path] = "# A\n\nBuy milk and bread";
    m.host.emit(changedOnDisk("w1"));
    await m.settle();
    expect(m.ran("desk.files.changed")).toEqual([{ path: A.path }]);
  });

  it("a change heard while the note's own save is still writing is its own too (#1691)", async () => {
    const files = { [A.path]: "# A\n" };
    let emit: (() => void) | undefined;
    const handlers = disk(files);
    const write = handlers["fs.write"];
    if (!write) throw new Error("no fs.write");
    const m = await mount({
      handlers: {
        ...handlers,
        "fs.watch": () => ({ watchId: "w1" }),
        // The watch fires before fs.write is answered, and the person types on meanwhile.
        "fs.write": (params, ...rest) => {
          const done = write(params, ...rest);
          emit?.();
          return done;
        },
      },
    });
    await m.host.command("desk.files.visit", A);
    emit = () => {
      m.host.emit(changedOnDisk("w1"));
      m.app.edit("# A\n\nBuy milk and eggs");
    };
    m.app.edit("# A\n\nBuy milk and");
    await m.app.save(A.buffer, false);
    await m.settle();
    expect(files[A.path]).toBe("# A\n\nBuy milk and");
    expect(m.ran("desk.files.changed")).toEqual([]);
    expect(m.app.current()).toMatchObject({ text: "# A\n\nBuy milk and eggs", modified: true });
  });

  it("a note still opens when fs.watch is refused", async () => {
    const handlers = disk({ [A.path]: "# A\n" });
    delete handlers["fs.watch"];
    const { host, view, params } = await mount({ handlers });
    await expect(host.command("desk.files.visit", A)).resolves.toBeUndefined();
    expect(params("fs.watch")).toHaveLength(1);
    expect(view.notes.at(-1)).toMatchObject({ buffer: A.buffer, text: "# A\n", modified: false });
    expect(view.statuses).toEqual([]);
  });
});
