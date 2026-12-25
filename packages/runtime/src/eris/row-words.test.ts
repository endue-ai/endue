// How a row of her work says what it did (FT-06): its app named once, in the desk's language, and
// the desk's own errors in the person's words.
import { describe, expect, it } from "vitest";
import { failedSentence, failureOf, failureWords, rowTitle, splitTitle } from "./row-words";
import { TurnModel } from "./turn-model";

describe("a command's title", () => {
  it("splits into its app's name and what it does, in any of the desk's languages", () => {
    expect(splitTitle("Local agents: list the agents")).toEqual({
      app: "Local agents",
      action: "list the agents",
    });
    expect(splitTitle("로컬 에이전트: 에이전트 목록 보기")).toEqual({
      app: "로컬 에이전트",
      action: "에이전트 목록 보기",
    });
    expect(splitTitle("本地智能体：列出智能体")).toEqual({
      app: "本地智能体",
      action: "列出智能体",
    });
    expect(splitTitle("Agents locaux : lister les agents")).toEqual({
      app: "Agents locaux",
      action: "lister les agents",
    });
  });

  it("is all action without a lead, and nothing without a title", () => {
    expect(splitTitle("List endue AI agents")).toEqual({ action: "List endue AI agents" });
    expect(splitTitle("Meet at 10:30 today")).toEqual({ action: "Meet at 10:30 today" });
    expect(splitTitle("A very long sentence that only later has a colon in it: here")).toEqual({
      action: "A very long sentence that only later has a colon in it: here",
    });
    expect(splitTitle(undefined)).toEqual({});
    expect(splitTitle("  ")).toEqual({});
  });

  it("names a row's call without its app, starting as a sentence does", () => {
    expect(rowTitle({ name: "Local agents", title: "Local agents: list the agents" })).toBe(
      "List the agents",
    );
    expect(rowTitle({ name: "사용량", title: "사용량: 남은 한도" })).toBe("남은 한도");
    expect(rowTitle({ name: "Mail" })).toBe("Mail");
    // A title with no lead is left as written, and endue stays lowercase after one.
    expect(rowTitle({ name: "Tool", title: "endue AI 에이전트 목록 보기" })).toBe(
      "endue AI 에이전트 목록 보기",
    );
    expect(rowTitle({ name: "Tool", title: "Cloud: endue AI agents" })).toBe("endue AI agents");
  });
});

describe("a failure", () => {
  it("is read from the desk's own errors, wherever they stand in the line", () => {
    expect(failureOf("endue.local-agents is asleep and its frame cannot load")).toEqual({
      kind: "stopped",
      app: "endue.local-agents",
    });
    expect(failureOf("a.one.hello: a.one is asleep and its frame cannot load")).toEqual({
      kind: "stopped",
      app: "a.one",
    });
    expect(failureOf("endue.usage was unloaded before it answered")?.kind).toBe("left");
    expect(failureOf("endue.usage#2 stopped before it answered")?.app).toBe("endue.usage#2");
    expect(failureOf("endue.notes reloaded before it answered")?.kind).toBe("left");
    expect(failureOf("endue.mail.latest was unregistered before it answered")?.kind).toBe("left");
    expect(failureOf("endue.mail is not running")).toEqual({
      kind: "notRunning",
      app: "endue.mail",
    });
    expect(failureOf("no command endue.old.thing")).toEqual({ kind: "gone" });
  });

  it("keeps an app's own words, and nothing for no message", () => {
    expect(failureOf("Not signed in")).toBeUndefined();
    expect(failureOf("")).toBeUndefined();
    expect(failureOf(undefined)).toBeUndefined();
    expect(failureWords("ko", "Not signed in")).toBe("Not signed in");
    expect(failureWords("ko", "   ")).toBeUndefined();
  });

  it("says what failed and why, in the desk's language", () => {
    const row = {
      name: "로컬 에이전트",
      title: "로컬 에이전트: 에이전트 목록 보기",
      message: "endue.local-agents is asleep and its frame cannot load",
    };
    expect(failedSentence("ko", row)).toBe(
      "에이전트 목록 보기 실패: 앱이 멈춰 있어 답하지 못했어요. 다시 불러온 뒤 한 번 더 물어봐 주세요",
    );
    expect(failedSentence("en", { ...row, title: "Local agents: list the agents" })).toBe(
      "List the agents failed: the app stopped, so it could not answer. Reload it and ask again",
    );
    expect(failedSentence("en", { name: "Mail", title: "Move mail" })).toBe("Move mail failed");
    for (const lang of ["de", "fr", "ja", "zh"] as const)
      expect(failedSentence(lang, row)).not.toContain("asleep");
  });
});

describe("a row of her turn", () => {
  const tool = (callId: string, command: string, provider: string, title?: string) => ({
    kind: "tool" as const,
    callId,
    command,
    provider,
    ...(title ? { title } : {}),
  });
  const result = (callId: string, ok = true, message?: string) => ({
    kind: "tool-result" as const,
    callId,
    command: "",
    provider: "",
    ok,
    ...(message ? { message } : {}),
  });

  it("is named as its app's titles name it, not by its id", () => {
    const t = new TurnModel("CPU", 0);
    t.step(
      tool(
        "c1",
        "endue.local-agents.list",
        "endue.local-agents",
        "로컬 에이전트: 에이전트 목록 보기",
      ),
      0,
    );
    t.step(result("c1", false, "endue.local-agents is asleep and its frame cannot load"), 10);
    t.step(tool("c2", "endue.usage.left", "endue.usage", "사용량: 남은 한도"), 20);
    const [agents, usage] = t.rows();
    expect(agents?.name).toBe("로컬 에이전트");
    expect(agents?.state).toBe("failed");
    expect(usage?.name).toBe("사용량");
  });

  it("keeps its id's name with no lead, and the desk's own tools keep theirs", () => {
    const t = new TurnModel("Mail", 0);
    t.step(tool("c1", "endue.mail.latest", "endue.mail", "Latest mail"), 0);
    t.step(tool("c2", "desk.eris.card", "desk", "Eris: show a card"), 0);
    t.step(tool("c3", "endue.files.read", "endue.files"), 0);
    expect(t.rows().map((r) => r.name)).toEqual(["Mail", "Tool", "Files"]);
  });
});
