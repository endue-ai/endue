import type { LocalAgentSession } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { localAgentsStub } from "../bridge/local-agents";
import { findSessions, rank, within, wordsOf } from "./local-agent-find";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

function session(
  agent: "claude" | "codex",
  n: number,
  title: string,
  hoursAgo: number,
  more: Partial<LocalAgentSession> = {},
): LocalAgentSession {
  return {
    id: `${agent}-${n}`,
    agent,
    title,
    cwd: "/Users/you/work/desk",
    branch: "main",
    startedAt: iso(NOW - (hoursAgo + 1) * HOUR),
    updatedAt: iso(NOW - hoursAgo * HOUR),
    archived: false,
    imported: false,
    size: 1000,
    ...more,
  };
}

function stub(sessions: LocalAgentSession[]) {
  const local = localAgentsStub({ epoch: NOW, stepMs: 0 });
  local.fixture.sessions = sessions;
  return local;
}

describe("the words of a request", () => {
  it("drops particles, filler and the agents' names, and keeps two characters or more", () => {
    expect(wordsOf("어제 하던 알림 묶기를 Claude랑 마무리해 줘")).toEqual(["알림", "묶기"]);
    expect(wordsOf("Finish the flaky upload test with Codex")).toEqual(["flaky", "upload", "test"]);
  });

  it("reads a folder written from home as any home's", () => {
    expect(within("/Users/you/work/desk", "~/work/desk")).toBe(true);
    expect(within("/Users/you/work/desk/packages", "~/work/desk")).toBe(true);
    expect(within("/Users/you/work/desktop", "~/work/desk")).toBe(false);
    expect(within("/Users/you/work/desk", "/Users/you/work")).toBe(true);
    expect(within("/Users/you/work/desk", "~")).toBe(false);
  });
});

describe("ranking one session", () => {
  it("weighs the title's words most, then folder and branch, then how recent", () => {
    const s = session("claude", 1, "알림 묶기: 같은 앱 알림을 한 장으로", 14, {
      branch: "ai/1490-notify-group",
    });
    const fit = rank(
      s,
      { words: "알림 묶기 마무리해 줘", folder: "~/work/desk", branch: "ai/1490-notify-group" },
      NOW,
    );
    expect(fit?.score).toBeGreaterThan(0.9);
    expect(fit?.why).toEqual([
      'its title has "알림", "묶기"',
      "same project",
      "same branch",
      "active 14 h ago",
    ]);
  });

  it("ties nothing to a session that shares no word, folder or branch", () => {
    const s = session("codex", 1, "Speed up the image resizer", 2, {
      cwd: "/Users/you/work/lumen",
    });
    expect(rank(s, { words: "알림 묶기", folder: "~/work/desk" }, NOW)).toBeUndefined();
  });

  it("counts a word the person first asked, at half a title's weight", () => {
    const s = session("codex", 1, "Untitled", 2, { preview: "notify e2e 실패 원인 찾아 줘" });
    const fit = rank(s, { words: "notify 실패" }, NOW);
    expect(fit?.why[0]).toBe('it was asked about "notify", "실패"');
    expect(fit?.score).toBeCloseTo(0.5 * 0.5 + 0.1 * 0.5 ** (2 / 168), 2);
  });
});

describe("finding the sessions that hold the work", () => {
  it("puts each program's best fit first and leaves archived sessions out", async () => {
    const local = stub([
      session("claude", 1, "음성 끼어들기: 아무 두 단어로", 30),
      session("claude", 2, "알림 묶기: 같은 앱 알림을 한 장으로", 14, { branch: "ai/notify" }),
      session("claude", 3, "알림 묶기 첫 시도", 400, { archived: true }),
      session("codex", 1, "notify e2e 알림 묶기 실패 원인", 3, { branch: "ai/notify" }),
      session("codex", 2, "Ports 앱 리뷰", 1, { cwd: "/Users/you/work/ports" }),
    ]);
    const found = await findSessions(
      local,
      {
        words: "어제 하던 알림 묶기 마무리하고 테스트까지",
        folder: "~/work/desk",
        branch: "ai/notify",
        limit: 3,
      },
      NOW,
    );
    expect(found.claude?.map((s) => s.sessionId)).toEqual(["claude-2", "claude-1"]);
    expect(found.codex?.map((s) => s.sessionId)).toEqual(["codex-1"]);
    expect(found.codex?.[0]?.why).toContain("same branch");
  });

  it("narrows to one program, marks a session a run holds, and keeps to the limit", async () => {
    const local = stub([
      session("claude", 1, "upload test", 1),
      session("claude", 2, "upload page", 2),
      session("claude", 3, "upload limits", 3),
      session("codex", 1, "upload test", 1),
    ]);
    const found = await findSessions(
      local,
      { words: "upload", agent: "claude", limit: 2 },
      NOW,
      new Set(["claude-1"]),
    );
    expect(Object.keys(found)).toEqual(["claude"]);
    expect(found.claude?.map((s) => [s.sessionId, s.running])).toEqual([
      ["claude-1", true],
      ["claude-2", undefined],
    ]);
  });

  it("finds nothing for a program the core did not find", async () => {
    const local = stub([session("codex", 1, "upload test", 1)]);
    local.fixture.agents = local.fixture.agents.filter((a) => a.id === "claude");
    expect(await findSessions(local, { words: "upload", limit: 3 }, NOW)).toEqual({ claude: [] });
  });
});
