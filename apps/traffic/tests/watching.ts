// What the notice tests share: the window with notices on and some rules, the full test database in
// use, and owners' usual sets written into the app's store as days of baseline. And connections of
// the tests' own, in nettop's words, a program at a time.
import { DAY } from "../ui/baseline.js";
import { HOUR } from "../ui/journal-lines.js";
import { RULES } from "../ui/rules.js";
import { HEAD, macos, PROC, START, TCP } from "./fixtures";
import { computer, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

/** The networks of the test database, by the country each is in. */
export const AS = { nz: "AS64500", jp: "AS64501", de: "AS64502", kr: "AS64503" };
/** The project the tests' runs work in, as its usual set is named. */
export const PROJECT = "project /work/site";

/** The rules' setting with these on, and every other rule off. */
export function rulesWith(on: string[], more: Record<string, Record<string, unknown>> = {}) {
  return Object.fromEntries(RULES.map((rule) => [rule, { ...more[rule], on: on.includes(rule) }]));
}

type Usual = { days: number; networks?: string[]; countries?: string[] };

/** Usual sets as the store keeps them: `days` of baseline, each value last reached an hour ago. */
export function usualOf(owners: Record<string, Usual>, now = START) {
  const seen = (days: number, values: string[]) =>
    Object.fromEntries(values.map((value) => [value, [now - days * DAY, now - HOUR]]));
  return {
    v: 1,
    owners: Object.fromEntries(
      Object.entries(owners).map(([key, { days, networks = [], countries = [] }]) => [
        key,
        {
          since: now - days * DAY,
          networks: seen(days, networks),
          countries: seen(days, countries),
        },
      ]),
    ),
  };
}

/** The fixture's run, with what desk.agents.runs answers of it now: its access, folder and prompt. */
export const runOf = (more: Record<string, unknown> = {}) => ({
  ...{ runId: "run-7", agent: "claude", sessionId: "s-run-7", pid: 601, state: "running" },
  ...{ access: "agent", cwd: "/work/site", prompt: "Fix the login page\nThen run the tests" },
  ...more,
});

/** A program's connections: its name and pid, and each address with the bytes it sent so far. */
export function lines(
  ...programs: Array<[name: string, pid: number, to: Array<[string, number]>]>
) {
  const out = [HEAD];
  const time = () => `09:00:00.000${100 + out.length}`;
  for (const [name, pid, to] of programs) {
    out.push(`${time()},${name}.${pid},,,100,100,${PROC}`);
    to.forEach(([address, sent], nth) => {
      const port = 40_000 + (pid % 1000) * 10 + nth;
      const six = address.includes(":");
      const ends = six
        ? `tcp6 2001:db8:0:1::20.${port}<->${address}.443`
        : `tcp4 10.0.0.20:${port}<->${address}:443`;
      out.push(`${time()},${ends},en0,Established,100,${sent},${TCP}`);
    });
  }
  return `${out.join("\n")}\n`;
}

type Watching = Parameters<typeof mount>[0] & {
  rules?: string[];
  usual?: Record<string, Usual>;
  runs?: unknown[];
  connections?: string;
};

/** The window with notices on, these rules, the full database in use and these usual sets. */
export async function watching(options: Watching = {}) {
  const { rules = [...RULES], usual = {}, runs, connections, ...rest } = options;
  const disk = createDisk();
  const machine = computer(macos, {
    ...(connections ? { connections } : {}),
    ...(runs ? { sources: { "desk.agents.runs": { runs } } } : {}),
  });
  const window = await mount({
    ...{ disk, computer: machine },
    ...rest,
    settings: { notices: true, rules: rulesWith(rules), ...rest.settings },
    store: { places: inUse(disk), usual: usualOf(usual), ...rest.store },
  });
  // The database answers the first look's addresses; the looks after it are judged.
  await window.pass(6_000, 500);
  return window;
}
