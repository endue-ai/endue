import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { freePort } from "./cef";
import { takeTurn } from "./turn";

const specs = new URL("../specs/", import.meta.url);
/** The spec files whose text says `what`. */
const saying = (what: RegExp) =>
  readdirSync(specs)
    .filter((file) => what.test(readFileSync(new URL(file, specs), "utf8")))
    .sort();
/** The spec files `wdio.conf.ts` lists in the set `name`: the file itself needs a desk that is built. */
function listed(name: string): string[] {
  const config = readFileSync(new URL("../wdio.conf.ts", import.meta.url), "utf8");
  const [, body = ""] =
    new RegExp(`^const ${name} = new Set\\(\\[([^\\]]*)`, "mu").exec(config) ?? [];
  return [...body.matchAll(/"([^"]+)"/gu)].map(([, file]) => String(file)).sort();
}

describe("what the desks of a run share", () => {
  it("a spec that reads or writes this computer's clipboard takes its turn", () => {
    const files = saying(/"pb(?:copy|paste)"/u);
    expect(files.length).toBeGreaterThan(0);
    expect(listed("CLIPBOARD")).toEqual(files);
  });

  it("a spec that starts an echo brain has a port of its own for it", () => {
    const files = saying(/startEcho\(|echoPort\(/u);
    expect(files.length).toBeGreaterThan(0);
    expect(listed("ECHO")).toEqual(files);
    // And no spec names a port that another desk may be on.
    expect(saying(/127\.0\.0\.1:\d{2,}/u)).toEqual([]);
  });
});

describe("a turn", () => {
  it("is one holder's at a time, in the order it is given back", async () => {
    const port = await freePort();
    const said: string[] = [];
    const first = await takeTurn(port);
    const second = takeTurn(port, { everyMs: 5 }).then((giveBack) => {
      said.push("the second has it");
      return giveBack;
    });
    await new Promise((done) => setTimeout(done, 60));
    said.push("the first gives it back");
    await first();
    await (await second)();
    expect(said).toEqual(["the first gives it back", "the second has it"]);
    // And it can be had again.
    await (await takeTurn(port))();
  });

  it("says when it was not free in time", async () => {
    const port = await freePort();
    const giveBack = await takeTurn(port);
    await expect(takeTurn(port, { timeoutMs: 30, everyMs: 5 })).rejects.toThrow(`${port}`);
    await giveBack();
  });
});
