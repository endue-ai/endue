// @vitest-environment jsdom
// Eris's agents window (helpers-panel.ts): each task she handed on one hairline row. A long
// instruction or reply showed whole, and the rows of a reply's own lists took the window's
// dividers, so one reply filled it. Now a long part shows folded with a button that unfolds it,
// and a reply keeps the prose's look.
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { HELPERS } from "./delegation";
import type { Helper } from "./delegation-tasks";
import { isLong, mountHelpers } from "./helpers-panel";

async function panel(helpers: Helper[]) {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
  }
  const commands = new Map<string, CommandSpec>();
  const store = new Store(emptyState("ko"));
  store.set({ helpers });
  const ctx = {
    store,
    ticker: { now: () => 1_000 },
    bridge: {},
    runtime: {
      commands: {
        run: vi.fn(async () => undefined),
        define: (id: string, spec: CommandSpec) => {
          commands.set(id, spec);
          return () => commands.delete(id);
        },
      },
      notify: vi.fn(),
    },
  } as unknown as ShellCtx;
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const off = mountHelpers(root, ctx);
  await commands.get(HELPERS)?.run({ show: true }, { caller: "palette" });
  const row = (id: string) => root.querySelector<HTMLElement>(`[data-job="${id}"]`);
  return { root, store, off, row };
}

const helper = (
  id: string,
  task: string,
  text: string,
  state: Helper["state"] = "done",
): Helper => ({
  id,
  batch: "b1",
  agent: "ag_x",
  name: "생활의 지혜 봇",
  source: "endue",
  task,
  state,
  text,
});

const longTask = "기존 앱의 소스와 코디 5종을 확인하고, 원본을 보존하면서 ".repeat(6);
const longReply = [
  "## 2026-12-20 서울 일기예보",
  "1. 내일 서울 예보 (확인됨)",
  "- **일교차**는 약 9°C라서 탈착 가능한 레이어링이 핵심입니다.",
  "- **아침 출근 시간대**가 가장 춥습니다.",
  ...Array.from({ length: 12 }, (_, i) => `줄 ${i + 1}: 확인한 내용이에요.`),
].join("\n");

describe("Eris's agents window", () => {
  it("folds a long instruction and a long reply, each unfolded and folded again by its button", async () => {
    const d = await panel([helper("h1", longTask, longReply)]);
    const row = d.row("h1");
    const task = row?.querySelector<HTMLElement>(".eris-helper-task");
    const answer = row?.querySelector<HTMLElement>(".eris-helper-answer");
    expect(task?.hasAttribute("data-folded")).toBe(true);
    expect(answer?.hasAttribute("data-folded")).toBe(true);
    const toggles = [...(row?.querySelectorAll<HTMLElement>(".eris-helper-toggle") ?? [])];
    expect(toggles.map((b) => [b.textContent, b.getAttribute("aria-expanded")])).toEqual([
      ["전체 보기", "false"],
      ["전체 보기", "false"],
    ]);
    toggles[1]?.click();
    const after = d.row("h1");
    expect(after?.querySelector(".eris-helper-answer")?.hasAttribute("data-folded")).toBe(false);
    expect(after?.querySelector(".eris-helper-task")?.hasAttribute("data-folded")).toBe(true);
    // Unfolded, it stays so while the list is drawn again for another change.
    d.store.set({
      helpers: [helper("h1", longTask, longReply), helper("h2", "짧은 일", "끝났어요.")],
    });
    const again = d.row("h1")?.querySelectorAll<HTMLElement>(".eris-helper-toggle");
    expect(again?.[1]?.textContent).toBe("접기");
    again?.[1]?.click();
    expect(d.row("h1")?.querySelector(".eris-helper-answer")?.hasAttribute("data-folded")).toBe(
      true,
    );
    d.off();
  });

  it("shows a short task and reply whole, with no button", async () => {
    const d = await panel([helper("h2", "짧은 일", "끝났어요.")]);
    expect(d.row("h2")?.querySelector("[data-folded]")).toBeNull();
    expect(d.row("h2")?.querySelector(".eris-helper-toggle")).toBeNull();
    expect(d.row("h2")?.querySelector(".eris-helper-meta")?.textContent).toBe("endue AI · 완료");
    d.off();
  });

  it("keeps a reply's own lists inside the prose, apart from the window's rows", async () => {
    const d = await panel([helper("h1", "일", longReply), helper("h2", "짧은 일", "끝났어요.")]);
    // The window's rows are its direct children; the reply's list items are not rows of it.
    const list = d.root.querySelector(".eris-helper-list");
    expect(list?.querySelectorAll(":scope > li")).toHaveLength(2);
    expect(d.row("h1")?.querySelectorAll(".eris-prose li").length).toBeGreaterThan(0);
    expect(d.row("h1")?.dataset.state).toBe("done");
    d.off();
  });

  it("counts a part long by its characters, Korean ones too, or by its lines", () => {
    const long = { chars: 10, lines: 3 };
    expect(isLong("가".repeat(10), long)).toBe(false);
    expect(isLong("가".repeat(11), long)).toBe(true);
    expect(isLong("a\nb\nc", long)).toBe(false);
    expect(isLong("a\nb\nc\nd", long)).toBe(true);
    expect(isLong("", long)).toBe(false);
  });
});
