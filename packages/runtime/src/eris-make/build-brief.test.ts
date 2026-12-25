// What a coding agent is told (ADR 0952): the four files and nothing else, the limits the desk's
// check holds, the desk object a page has, the rules for commands and permissions, to work only in
// its folder, the seed and the check's reasons when there are some, and the request last.
import { describe, expect, it } from "vitest";
import { agentFor, notReady, readyAgents } from "./build-agent";
import { briefOf, EXAMPLE, TRIAL } from "./build-brief";
import { resultOf, seedOf } from "./build-result";
import { pageRefusals } from "./copy";
import { MARKS } from "./made-permissions";
import { appOf, LIMITS } from "./model";

const read = (
  files: Array<{ path: string; text: string }>,
  skipped: Array<{ path: string; why: string }> = [],
) =>
  ({
    app: "local.weather",
    agent: "codex",
    folder: "/f",
    runId: "run-1",
    state: "done",
    startedAt: "",
    files,
    skipped,
  }) as never;

describe("the brief a coding agent is given", () => {
  it("names the four files, the limits, the desk object and the rules, and ends with the request", () => {
    const brief = briefOf({ name: "Weather", request: "Build a weather app for Seoul.\n" });
    for (const part of ["make.json", "index.html", "style.css", "script.js"])
      expect(brief).toContain(part);
    expect(brief).toContain(`script.js ${LIMITS.js}`);
    expect(brief).toContain(`index.html at most ${LIMITS.html} characters`);
    expect(brief).toContain("Work only in this folder");
    expect(brief).toContain("desk.fetch(url");
    expect(brief).toContain("desk.on(name, async (args) => result)");
    expect(brief).toContain(MARKS);
    expect(brief).toContain(JSON.stringify(EXAMPLE));
    expect(brief).toContain('named "Weather"');
    expect(brief.endsWith("Build a weather app for Seoul.")).toBe(true);
    expect(brief).not.toContain("current/");
    expect(brief).not.toContain("refused");
  });

  it("says how the desk tries the page before the person is offered it (ADR 0958)", () => {
    const brief = briefOf({ name: "Weather", request: "Build it." });
    expect(brief).toContain(TRIAL);
    for (const said of [
      "empty store",
      "every permission denied as a person may deny it",
      "2.5 seconds after it loads",
      "has no desk.on by then",
      "on purpose, rather than swallowing every error",
    ])
      expect(TRIAL).toContain(said);
    expect(brief.indexOf(TRIAL)).toBeLessThan(brief.indexOf("Build it."));
  });

  it("says what the seed is, to go on from the folder, and the check's reasons before the request", () => {
    const brief = briefOf({
      name: "Weather",
      request: "Add a week view.",
      seeded: true,
      again: true,
      fix: ["make.json is not JSON.", "index.html is missing: write the page there."],
    });
    expect(brief).toContain("current/ holds the app as it is now");
    expect(brief).toContain("Go on from it");
    expect(brief).toContain("- make.json is not JSON.\n- index.html is missing");
    expect(brief.indexOf("refused")).toBeLessThan(brief.indexOf("Add a week view."));
    expect(brief.length).toBeLessThan(64 * 1024 - 32_000);
  });
});

describe("the brief and the check agree", () => {
  const usual = { width: 480, height: 560, icon: "sparkle" };
  /** What the build does with a folder: read it as make's arguments, then the same check. */
  const check = (make: Record<string, unknown>) => {
    const page = "<main>Count</main>";
    const script = "desk.on('add-one', async () => 1);";
    const result = resultOf(
      read([
        { path: "make.json", text: JSON.stringify(make) },
        { path: "index.html", text: page },
        { path: "script.js", text: script },
      ]),
      "Counter",
      "A counter.",
    );
    if ("reasons" in result) return result.reasons.join(" ");
    try {
      appOf(result.made, "local.counter", "en", usual, [], [], pageRefusals("en"));
      return "accepted";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  it("passes the brief's example command as it stands, in an app that reaches nothing", () => {
    expect(check({ commands: [EXAMPLE] })).toBe("accepted");
  });

  it("refuses a mark on an app that reaches nothing in the brief's own words, and takes it on one that does", () => {
    const marked = { ...EXAMPLE, readOnly: true };
    const refused = check({ commands: [marked] });
    expect(refused).toContain(MARKS);
    expect(check({ commands: [marked], permissions: { hosts: ["api.example.com"] } })).toBe(
      "accepted",
    );
    expect(check({ commands: [EXAMPLE], permissions: { hosts: ["api.example.com"] } })).toMatch(
      /mark each command readOnly/,
    );
  });

  it("no longer offers the marks in the shape of every command", () => {
    const brief = briefOf({ name: "Counter", request: "A counter." });
    expect(brief).toContain('commands: [{"name", "title", "description", "args"}]');
  });
});

describe("which agent builds", () => {
  const codex = { id: "codex", name: "Codex", program: "/bin/codex", home: "/h/.codex" } as never;
  const claude = {
    id: "claude",
    name: "Claude Code",
    program: "/bin/claude",
    home: "/h/.claude",
  } as never;
  const unsigned = { id: "codex", name: "Codex", program: "/bin/codex" } as never;

  it("takes one installed and signed in, the one she names or Codex first", () => {
    expect(readyAgents([claude, codex])).toEqual(["codex", "claude"]);
    expect(agentFor(undefined, [claude, codex])).toBe("codex");
    expect(agentFor("claude", [claude, codex])).toBe("claude");
    expect(agentFor(undefined, [unsigned, claude])).toBe("claude");
    expect(agentFor("codex", [unsigned, claude])).toBeUndefined();
    expect(agentFor("gemini", [claude])).toBe("claude");
    expect(agentFor(undefined, [])).toBeUndefined();
    expect(notReady(undefined, [])).toMatch(/^Neither Codex nor Claude Code is installed/);
    expect(notReady("claude", [])).toMatch(
      /^Claude Code is not installed and signed in on this computer, so no build starts\. Tell/,
    );
  });
});

describe("what a build's folder holds", () => {
  it("is make's arguments under the approved name, the summary when make.json says no description", () => {
    const result = resultOf(
      read([
        { path: "make.json", text: JSON.stringify({ name: "Other", icon: "star", width: 900 }) },
        { path: "index.html", text: "<main></main>" },
        { path: "style.css", text: "main{}" },
      ]),
      "Weather",
      "A weather app.",
    );
    expect(result).toMatchObject({
      made: {
        name: "Weather",
        description: "A weather app.",
        icon: "star",
        width: 900,
        css: "main{}",
      },
      bytes: 19,
    });
  });

  it("is refused with each reason: a part not read, make.json not an object or saying more, no page", () => {
    const refused = resultOf(
      read(
        [{ path: "make.json", text: JSON.stringify({ template: "notes", data: {} }) }],
        [{ path: "script.js", why: "it is a link, which the desk does not follow" }],
      ),
      "Weather",
      "s",
    );
    expect(refused).toEqual({
      reasons: [
        "script.js was not read: it is a link, which the desk does not follow.",
        "make.json says template, which the desk does not take.",
        "make.json says data, which the desk does not take.",
        "index.html is missing: write the page there.",
      ],
    });
    expect(
      resultOf(
        read([
          { path: "make.json", text: "[]" },
          { path: "index.html", text: "x" },
        ]),
        "W",
        "s",
      ),
    ).toEqual({
      reasons: ["make.json is not a JSON object."],
    });
    const long = resultOf(
      read([{ path: "index.html", text: "x".repeat(LIMITS.html + 1) }]),
      "W",
      "s",
    );
    expect(long).toEqual({ reasons: [`html is longer than ${LIMITS.html} characters.`] });
  });

  it("gives an app as it is with what it declares first", () => {
    const seed = seedOf({ id: "local.w", name: "W", version: "0.1.0" } as never, [
      { path: "index.html", text: "<p>" },
    ]);
    expect(seed.map((f) => f.path)).toEqual(["app.json", "index.html"]);
  });
});
