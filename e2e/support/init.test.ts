import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// The init.yaml a spec's desk starts with (wdio.conf.ts, perf/wdio.conf.ts). By default five places
// stay on the desk's edges and Eris holds the rest (ADR 0841), while the specs press the rail, the
// bell and the profile chip: every fixture but the template names each thing in one place (ADR
// 0816), the desk those specs were written against. The template stays specs/init/v0's, so the
// launch spec and the install smoke test run on the desk a person first sees; the rest's frame times
// do too, but for the questions of its start.
const fixtures = join(import.meta.dirname, "../fixtures");
const TEMPLATE = "init.yaml";
const REST = "init-rest.yaml";
const EDGES = "desk.shell.edges";

const settingsOf = (file: string): Record<string, unknown> =>
  (parse(readFileSync(join(fixtures, file), "utf8")) as { settings?: Record<string, unknown> })
    .settings ?? {};

describe("the init.yaml fixtures", () => {
  const files = readdirSync(fixtures)
    .filter((name) => /^init.*\.yaml$/.test(name))
    .sort();

  it("are the template and the six the specs start with", () => {
    expect(files).toEqual([
      "init-bad-values.yaml",
      "init-browser.yaml",
      "init-feed-asks.yaml",
      "init-no-first-run.yaml",
      "init-resident.yaml",
      REST,
      TEMPLATE,
    ]);
  });

  it("name each thing in one place, all but the first sight of the desk, which leaves the edges to the default", () => {
    for (const file of files)
      expect(settingsOf(file)[EDGES], file).toBe(
        [TEMPLATE, REST].includes(file) ? undefined : "one",
      );
  });

  it("ask for the calendar and the mail on the feed-question spec's desk and the template's alone", () => {
    const asks = [TEMPLATE, "init-feed-asks.yaml"];
    for (const file of files)
      for (const key of ["desk.eris.feed.calendar", "desk.eris.feed.mail"])
        expect(settingsOf(file)[key], file).toBe(asks.includes(file) ? undefined : false);
  });

  it("give no briefing, whose questions come by the time of day, but on the template's desk", () => {
    for (const file of files)
      for (const key of ["desk.eris.briefing.morning", "desk.eris.briefing.evening"])
        expect(settingsOf(file)[key], file).toBe(file === TEMPLATE ? undefined : false);
  });

  it("keep the two bad values on the lines the settings spec names", () => {
    const lines = readFileSync(join(fixtures, "init-bad-values.yaml"), "utf8").split("\n");
    expect(lines[11]).toContain("desk.theme.scheme: purple");
    expect(lines[12]).toContain('desk.notify.dnd: "yes"');
  });
});
