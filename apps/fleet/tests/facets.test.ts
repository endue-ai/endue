// @vitest-environment jsdom
// Each card says what its run holds (ADR 0544): tokens, the tightest limit, ports, destinations,
// changed files, and after the end what it left running; each read from its app's own command,
// drawn only while that app answers, and opened in that app at the run.
import { afterEach, describe, expect, it } from "vitest";
import { ago, mount, pass, run } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

const RUNNING = run("r-1", "running", {
  title: "Build the site",
  session: "s-1",
  cwd: "/work/site",
  activeAt: ago(1),
});
const ENDED = run("d-1", "done", { title: "Serve the docs", endedAt: ago(5), updatedAt: ago(5) });

/** Each source's answer, shaped as its contract states it. */
const SOURCES = {
  "desk.agents.usage": () => ({
    rows: [
      { agent: "claude", session: "s-1", input: 1000, output: 200, cacheRead: 30, cacheWrite: 4 },
      { agent: "claude", session: "s-9", input: 5, output: 5, cacheRead: 0, cacheWrite: 0 },
    ],
    complete: true,
  }),
  "endue.usage.left": () => ({
    accounts: [
      { agent: "claude", account: "a", windows: [{ id: "5h", label: "5 hours", usedPercent: 40 }] },
      { agent: "claude", account: "b", windows: [{ id: "7d", label: "7 days", usedPercent: 72 }] },
    ],
    room: [],
  }),
  "endue.ports.list": (args: Record<string, unknown>) => ({
    at: ago(0),
    listeners:
      args.run === "r-1"
        ? [
            { port: 3000, process: "node", pid: 10, started: ago(9) },
            { port: 5173, process: "vite", pid: 11, started: ago(8) },
          ]
        : [],
  }),
  "endue.ports.left": (args: Record<string, unknown>) => ({
    at: ago(0),
    left:
      args.run === "d-1"
        ? [
            { pid: 20, process: "node", started: ago(40), ports: [3000] },
            { pid: 21, process: "vite", started: ago(39), ports: [5173] },
          ]
        : [],
  }),
  "endue.traffic.destinations": () => ({
    destinations: [
      { address: "api.example.com", ports: [443], verdict: "usual" },
      { address: "cdn.example.com", ports: [443], verdict: "usual" },
      { address: "203.0.113.7", ports: [8443], verdict: "new" },
    ],
  }),
  "endue.git.state": () => ({ files: ["a.ts", "b.ts", "c.ts", "d.ts"], added: 17, removed: 4 }),
};
const OPENS = {
  "endue.usage.open": () => ({}),
  "endue.ports.open": () => ({}),
  "endue.traffic.show": () => ({}),
  "endue.git-studio.open": () => ({}),
  "endue.ports.stop": () => ({ stopped: true }),
};

async function page(answers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const shown = await mount({ runs: [RUNNING, ENDED], answers: { ...answers, ...OPENS } });
  close = shown.close;
  await pass();
  const chips = (id: string) =>
    Object.fromEntries(
      [...(shown.card(id)?.querySelectorAll(".entry-facet") ?? [])].map((chip) => [
        chip.getAttribute("data-facet"),
        chip.querySelector(".entry-facet-text")?.textContent,
      ]),
    );
  const chip = (id: string, facet: string) =>
    shown.card(id)?.querySelector<HTMLElement>(`.entry-facet[data-facet="${facet}"]`);
  const detail = () => document.getElementById("detail") as HTMLElement;
  return { ...shown, chips, chip, detail };
}

describe("what a run holds", () => {
  it("a running run's card shows what it holds", async () => {
    const p = await page(SOURCES);
    expect(p.chips("r-1")).toEqual({
      tokens: "1,234 tokens",
      limit: "72% of the tightest limit",
      ports: "Listening on 3000 and 5173",
      destinations: "3 destinations",
      new: "1 new",
      changes: "4 files changed, +17 −4",
    });
    // The tightest window as a thin bar.
    expect(p.chip("r-1", "limit")?.querySelector(".entry-facet-bar")).not.toBeNull();
    // Each source asked with the run's own fields.
    const asked = (id: string) => p.calls.filter((call) => call.id === id).at(-1)?.args;
    expect(asked("desk.agents.usage")).toMatchObject({ groupBy: "session", agent: "claude" });
    expect(asked("endue.usage.left")).toEqual({ agent: "claude" });
    expect(asked("endue.ports.list")).toEqual({ run: "r-1" });
    expect(asked("endue.traffic.destinations")).toEqual({ run: "r-1" });
    expect(asked("endue.git.state")).toEqual({ path: "/work/site" });
    // An ended run holds no ports and has no limit to watch.
    expect(p.chips("d-1")).not.toHaveProperty("ports");
    expect(p.chips("d-1")).not.toHaveProperty("limit");
  });

  it("a source that is off leaves its facet out", async () => {
    const { "endue.ports.list": _list, "endue.ports.left": _left, ...rest } = SOURCES;
    const p = await page(rest);
    for (const id of ["r-1", "d-1"]) {
      expect(p.chips(id)).not.toHaveProperty("ports");
      expect(p.chips(id)).not.toHaveProperty("left");
    }
    // No empty box, zero or error where it would be.
    expect(p.root().querySelectorAll(".entry-facet-text")).not.toHaveLength(0);
    for (const text of p.root().querySelectorAll(".entry-facet-text"))
      expect(text.textContent).not.toMatch(/Ports|error|^0/u);
    await p.host.command("desk.fleet.details", { run: "r-1" });
    await pass();
    const off = [...p.detail().querySelectorAll(".detail-facet-off")].map((el) => el.textContent);
    expect(off).toEqual(["Not shown while off: Ports"]);
  });

  it("an ended run says what it left behind", async () => {
    const p = await page(SOURCES);
    expect(p.chips("d-1").left).toBe("Left 2 processes holding ports 3000 and 5173");
    await p.host.command("desk.fleet.details", { run: "d-1" });
    await pass();
    const rows = [...p.detail().querySelectorAll('.detail-facet[data-facet="left"] li')];
    expect(rows.map((row) => row.querySelector(".detail-facet-name")?.textContent)).toEqual([
      "node",
      "vite",
    ]);
    for (const row of rows)
      row.querySelector<HTMLElement>('[data-command="endue.ports.stop"]')?.click();
    await pass();
    expect(p.calls.filter((call) => call.id === "endue.ports.stop").map((c) => c.args)).toEqual([
      { pid: 20, started: ago(40) },
      { pid: 21, started: ago(39) },
    ]);
    // Ports reviews and stops; Fleet signals nothing itself.
    expect(p.host.calls.filter((call) => call.method === "proc.spawn")).toEqual([]);
  });

  it("opening a facet opens its plugin at the run", async () => {
    const p = await page(SOURCES);
    for (const facet of ["tokens", "ports", "destinations", "changes"])
      p.chip("r-1", facet)?.click();
    await pass();
    const opened = p.calls
      .filter((call) => /\.(open|show)$/u.test(call.id) && !call.id.startsWith("desk."))
      .map((call) => [call.id, call.args]);
    expect(opened).toEqual([
      ["endue.usage.open", { session: "s-1" }],
      ["endue.ports.open", { run: "r-1" }],
      ["endue.traffic.show", { run: "r-1" }],
      ["endue.git-studio.open", { path: "/work/site" }],
    ]);
  });
});
