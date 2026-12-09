import type { LocalAgentRun, StudioAgent } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { type DeskState, emptyState } from "../shell/state";
import type { Helper } from "./delegation";
import { subAgents, workingIds } from "./fleet";
import { workingMoons } from "./satellites";

const START = "2026-12-09T10:00:00.000Z";
const PNG = "data:image/png;base64,iVBORw0KGgo=";

const run = (runId: string, patch: Partial<LocalAgentRun> = {}): LocalAgentRun => ({
  runId,
  agent: "claude",
  caller: "agent:eris",
  prompt: "Read the notes",
  cwd: "/work",
  access: "read-only",
  state: "running",
  startedAt: START,
  text: "",
  tools: 0,
  ...patch,
});

const helper = (id: string, patch: Partial<Helper> = {}): Helper => ({
  id,
  batch: "batch-1",
  source: "endue",
  agent: "ag_mina",
  task: "Summarize today's agenda",
  name: "Mina",
  state: "running",
  text: "",
  ...patch,
});

const state = (patch: Partial<DeskState>): DeskState => ({ ...emptyState("en"), ...patch });

describe("Eris's sub-agents", () => {
  it("are her own running local runs, named and marked by their program", () => {
    const s = state({
      localRuns: [
        run("r1"),
        run("r2", { agent: "codex", caller: "desk", prompt: "Review the diff" }),
        run("mine", { caller: "desk" }),
        run("old", { state: "done" }),
      ],
      erisRuns: ["r2"],
    });
    expect(subAgents(s)).toEqual([
      {
        id: "r1",
        source: "local",
        agent: "claude",
        name: "Claude Code",
        task: "Read the notes",
        state: "running",
        since: Date.parse(START),
        face: "claude",
      },
      expect.objectContaining({ id: "r2", name: "Codex", task: "Review the diff", face: "codex" }),
    ]);
    expect(workingIds(s)).toEqual(["r1", "r2"]);
  });

  it("are her helpers: an endue agent shows its picture, else its initial; queued ones wait", () => {
    const agents = [{ id: "ag_mina", name: "Mina", slug: "mina" }] as StudioAgent[];
    const endue = { ...emptyState("en").endue, agents, pictures: { ag_mina: PNG } };
    const s = state({
      endue,
      helpers: [
        helper("batch-1-1"),
        helper("batch-1-2", { agent: "ag_jun", name: "Jun", task: "Draft the reply" }),
        helper("batch-1-3", { state: "queued" }),
        helper("batch-1-4", { state: "done" }),
        helper("batch-1-5", { source: "local", agent: "gemini", name: "gemini" }),
      ],
    });
    const subs = subAgents(s);
    expect(subs.map((sub) => [sub.id, sub.name, sub.face, sub.state])).toEqual([
      ["batch-1-1", "Mina", "picture", "running"],
      ["batch-1-2", "Jun", "initial", "running"],
      ["batch-1-3", "Mina", "picture", "queued"],
      ["batch-1-5", "gemini", "initial", "running"],
    ]);
    expect(subs[1]).toMatchObject({ source: "endue", task: "Draft the reply" });
    expect(subs[1]?.since).toBeUndefined();
    expect(workingIds(s)).toEqual(["batch-1-1", "batch-1-2", "batch-1-5"]);
    // Her moons are the same ones.
    expect(workingMoons(s)).toEqual(workingIds(s));
  });

  it("count a local helper's own run once, under the helper, with the run's start", () => {
    const task = "Read the notes";
    const s = state({
      helpers: [helper("batch-2-1", { source: "local", agent: "codex", name: "Codex", task })],
      localRuns: [
        run("other", { agent: "codex", prompt: "Something else" }),
        run("its-run", {
          agent: "codex",
          prompt: `${task}\n\nPrerequisite replies (source material):\n[]`,
          startedAt: "2026-12-09T10:05:00.000Z",
        }),
      ],
      erisRuns: ["other", "its-run"],
    });
    const subs = subAgents(s);
    expect(subs.map((sub) => sub.id)).toEqual(["other", "batch-2-1"]);
    expect(subs[1]).toMatchObject({
      face: "codex",
      task,
      since: Date.parse("2026-12-09T10:05:00.000Z"),
    });
  });
});
