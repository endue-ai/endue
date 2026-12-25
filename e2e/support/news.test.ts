import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newsTold } from "./news";

describe("newsTold", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "news-"));
    writeFileSync(join(folder, "a.txt"), "a");
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("ends once this computer has told of its own file, and leaves the folder as it was", async () => {
    await newsTold(folder);
    expect(readdirSync(folder)).toEqual(["a.txt"]);
  });

  it("news of what was done before is not enough", async () => {
    let tell = (_: string | null) => {};
    let ended = false;
    const waiting = newsTold(folder, {
      on: (_, listener) => {
        tell = (name) => listener("rename", name);
        return { close: () => {} };
      },
    }).then(() => {
      ended = true;
    });
    tell("a.txt");
    tell(".told-by-an-earlier-one");
    tell(null);
    await new Promise((done) => setTimeout(done, 150));
    expect(ended).toBe(false);
    tell(readdirSync(folder).find((name) => name.startsWith(".told-")) ?? null);
    await waiting;
  });

  it("without any news it says which folder it waited for, and stops its watch", async () => {
    let closed = false;
    const on = () => ({
      close: () => {
        closed = true;
      },
    });
    await expect(newsTold(folder, { timeoutMs: 100, on })).rejects.toThrow(folder);
    expect(closed).toBe(true);
    expect(readdirSync(folder)).toEqual(["a.txt"]);
  });
});
