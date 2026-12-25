import { afterEach, describe, expect, it, vi } from "vitest";
import { DOCS, denied, disk, mount, sample } from "./harness";

describe("adding a folder the app may not list", () => {
  it("adds a root chosen once as a writable destination", async () => {
    const path = "/outside/project";
    const { app, params, view } = await mount({
      handlers: {
        ...disk({ ...sample(), [path]: [] }),
        "dialog.open": () => ({ paths: [path], cancelled: false }),
      },
    });
    await expect(app.addFolder(undefined)).resolves.toBe(path);
    expect(params("dialog.open")).toMatchObject([{ kind: "folders", intent: "destination" }]);
    expect(params("perm.request")).toEqual([]);
    expect(view.headers.at(-1)?.folders).toContain(path);
  });

  it("is refused and not kept as a root", async () => {
    const { app, view } = await mount({
      handlers: {
        ...disk(sample()),
        "fs.list": ({ path }) => {
          if (path === "/tmp") throw denied("fs:read over /tmp");
          return { entries: sample()[path] ?? [] };
        },
        "perm.request": () => ({ granted: false }),
      },
    });
    await expect(app.addFolder("/tmp")).rejects.toThrow("Could not list /tmp. Permission");
    expect(view.shown().some((row) => row.includes(":tmp"))).toBe(false);
    expect(view.headers.at(-1)?.folders ?? []).not.toContain("/tmp");
    expect(view.statuses.at(-1)).toMatchObject({
      title: "Could not list /tmp.",
      error: { code: "permission_denied" },
    });
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("copying a folder path", () => {
  it("copies the selected folder and reports its path when clipboard access is unavailable", async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { app, host, view } = await mount({ handlers: disk(sample()) });
    const folder = `${DOCS}/Work`;
    app.select(folder);
    await host.command("endue.explorer.copy-path");
    expect(writeText).toHaveBeenCalledWith(folder);
    expect(view.statuses.at(-1)).toMatch(/copied/i);
    await host.command("endue.explorer.copy-path");
    expect(view.statuses.at(-1)).toBe(folder);
  });
});
