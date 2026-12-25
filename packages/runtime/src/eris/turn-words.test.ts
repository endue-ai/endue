// @vitest-environment jsdom
// What each call of her turn answered, as her card says it (FT-06, ADR 0760): an app named once in
// the desk's language, the line a call found under its row, a failure in the person's words with
// the fix the desk has for it, and an agent's reply with its shape kept.

import type { Language } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import type { Helper } from "./delegation";
import { mountTurnCard } from "./turn-card";

const acted: string[] = [];

function card(lang: Language = "en") {
  acted.length = 0;
  const c = mountTurnCard(
    document,
    () => lang,
    () => 0,
    {
      stop: () => undefined,
      press: () => undefined,
      review: () => undefined,
      stopRun: () => undefined,
      conversation: () => undefined,
      openConversation: () => undefined,
      reload: (app) => acted.push(`reload:${app}`),
    },
  );
  document.body.append(c.el);
  const rows = () =>
    [...c.el.querySelectorAll<HTMLElement>(".turn-row")].map((r) => ({
      name: r.querySelector(".turn-name")?.firstChild?.textContent,
      say: r.querySelector(".turn-say")?.textContent,
      why: r.querySelector(".turn-why")?.textContent,
      detail: r.querySelector(".turn-why")?.getAttribute("title") ?? undefined,
      label: r.querySelector(".turn-row-main")?.getAttribute("aria-label"),
      gist: r.querySelector(".turn-gist")?.textContent,
      act: r.querySelector<HTMLButtonElement>(".turn-row-act"),
    }));
  return { c, rows };
}

const tool = (callId: string, command: string, provider: string, title: string): BrainStep => ({
  kind: "tool",
  callId,
  command,
  provider,
  title,
});
const answer = (s: BrainStep, more: Partial<BrainStep> = {}): BrainStep => ({
  ...s,
  kind: "tool-result",
  ok: true,
  ...more,
});

afterEach(() => document.body.replaceChildren());

describe("her card's rows", () => {
  it("name an app once, in the desk's language, and say why a call failed in words", () => {
    const { c, rows } = card("ko");
    c.begin("현재 CPU 사용량을 실시간 그래프로 그려줘");
    const list = tool(
      "c1",
      "endue.local-agents.list",
      "endue.local-agents",
      "로컬 에이전트: 에이전트 목록 보기",
    );
    const left = tool("c2", "endue.usage.left", "endue.usage", "사용량: 남은 한도");
    c.step(list);
    c.step(left);
    const asleep = (app: string) => `${app} is asleep and its frame cannot load`;
    c.step(answer(list, { ok: false, message: asleep("endue.local-agents") }));
    c.step(answer(left, { ok: false, message: asleep("endue.usage") }));
    const [agents, usage] = rows();
    expect(agents?.name).toBe("로컬 에이전트");
    expect(agents?.say).toBe("에이전트 목록 보기 실패");
    expect(agents?.why).toBe(
      "앱이 멈춰 있어 답하지 못했어요. 다시 불러온 뒤 한 번 더 물어봐 주세요",
    );
    expect(agents?.label).toBe(
      "로컬 에이전트: 에이전트 목록 보기 실패: 앱이 멈춰 있어 답하지 못했어요. 다시 불러온 뒤 한 번 더 물어봐 주세요",
    );
    // The desk's own words stay for whoever looks closer.
    expect(agents?.detail).toBe(asleep("endue.local-agents"));
    expect(usage?.name).toBe("사용량");
    expect(usage?.say).toBe("남은 한도 실패");
    expect(c.el.textContent).not.toContain("is asleep");
    // The fix is a press away: the app's window loads again.
    expect(agents?.act?.textContent).toBe("다시 불러오기");
    agents?.act?.click();
    usage?.act?.click();
    expect(acted).toEqual(["reload:endue.local-agents", "reload:endue.usage"]);
  });

  it("keep an app's own failure words, with no button the desk cannot back", () => {
    const { c, rows } = card();
    c.begin("Move my mail");
    const move = tool("c1", "endue.mail.move", "endue.mail", "Mail: move a message");
    c.step(move);
    c.step(answer(move, { ok: false, message: "Not signed in" }));
    expect(rows()[0]).toMatchObject({
      name: "Mail",
      say: "Move a message failed",
      why: "Not signed in",
    });
    expect(rows()[0]?.act).toBeNull();
  });

  it("show what a call that answered found, under its sentence, and not while it works", () => {
    const { c, rows } = card();
    c.begin("Who can help?");
    const agents = tool("c1", "desk.endue.agents", "desk", "List endue AI agents");
    c.step(agents);
    expect(rows()[0]?.gist).toBeUndefined();
    c.step(answer(agents, { gist: "3 agents: Hardware, Hacker, Writer" }));
    expect(rows()[0]).toMatchObject({
      name: "Tool",
      say: "List endue AI agents",
      gist: "3 agents: Hardware, Hacker, Writer",
    });
    const main = c.el.querySelector(".turn-row-main");
    expect(main?.getAttribute("aria-label")).toBe(
      "Tool: List endue AI agents. 3 agents: Hardware, Hacker, Writer",
    );
  });

  it("show a failed call's own words only, never a gist", () => {
    const { c, rows } = card();
    c.begin("Read it");
    const read = tool("c1", "endue.files.read", "endue.files", "Files: read a file");
    c.step(read);
    c.step(answer(read, { ok: false, message: "no such file: report.md", gist: "ignored" }));
    expect(rows()[0]).toMatchObject({ say: "Read a file failed", why: "no such file: report.md" });
    expect(rows()[0]?.gist).toBeUndefined();
  });
});

describe("an agent's reply in her card", () => {
  const job = (text: string, state: Helper["state"] = "done"): Helper => ({
    id: "batch-1-hw",
    batch: "batch-1",
    source: "local",
    agent: "codex",
    task: "CPU graph",
    name: "Codex",
    state,
    text,
  });

  it("keeps its lists, code and tables", () => {
    const { c } = card("ko");
    c.begin("CPU 그래프");
    c.work([
      job(
        "## 결과\n- `cpu.ts` 추가\n- 테스트 3개\n\n| 코어 | 사용률 |\n|---|---:|\n| 0 | 12% |\n\n```sh\npnpm test\n```",
      ),
    ]);
    const note = c.el.querySelector(".turn-helper-note");
    expect(note?.classList.contains("eris-prose")).toBe(true);
    expect([...(note?.children ?? [])].map((b) => b.tagName)).toEqual(["P", "UL", "TABLE", "PRE"]);
    expect(note?.querySelector("li code")?.textContent).toBe("cpu.ts");
    expect(note?.querySelector("td[data-align='end']")?.textContent).toBe("12%");
  });

  it("is cut at a line's end when it runs long, and the desk's own words stay a line", () => {
    const { c } = card();
    c.begin("Long");
    const long = Array.from({ length: 80 }, (_, i) => `- line ${i} of the reply`).join("\n");
    c.work([job(long)]);
    const items = [...c.el.querySelectorAll(".turn-helper-note li")].map((li) => li.textContent);
    expect(items.length).toBeLessThan(80);
    expect(items.at(-1)?.endsWith("of the reply…")).toBe(true);
    c.work([{ ...job("", "failed"), source: "endue" }]);
    const said = c.el.querySelector(".turn-helper-note");
    expect(said?.tagName).toBe("P");
    expect(said?.textContent).not.toBe("");
  });
});
