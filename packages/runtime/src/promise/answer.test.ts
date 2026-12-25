// Acceptance tests of #1315 (JV-18): a typed or spoken promise line is answered on the desk.
import { describe, expect, it } from "vitest";
import { offersFor } from "../eris/offer";
import { emptyState, Store } from "../shell/state";
import { answerHere } from "./answer";
import { Book } from "./book";
import { hubFor } from "./hub";
import { FRESH_MS, Keeper } from "./keeper";
import { MINUTE } from "./types";

const T0 = new Date(2026, 11, 14, 14, 0).getTime();

function desk() {
  const store = new Store(emptyState("ko"));
  let wall = T0;
  const book = new Book();
  const keeper = new Keeper({
    book,
    now: () => wall,
    lang: () => "ko",
    times: () => ({ morning: "07:00", evening: "18:00" }),
    todo: async () => false,
  });
  hubFor(store).keeper = keeper;
  const ctx = { store, wall: () => wall };
  return {
    ctx,
    book,
    say: (line: string) => answerHere(ctx, line),
    later: (ms: number) => {
      wall += ms;
    },
  };
}

describe("a promise line answered here", () => {
  it("a typed or spoken promise line is answered here without the brain; any other line goes on", async () => {
    const d = desk();
    expect(await d.say("5분 타이머")).toBe("5분 타이머 시작할게요.");
    expect(await d.say("얼마 남았어?")).toBe("5분 타이머 5분 남았어요.");
    d.later(MINUTE + 20_000);
    expect(await d.say("얼마 남았어?")).toBe("5분 타이머 3분 40초 남았어요.");
    expect(await d.say("10분 미뤄")).toBe("10분 미뤘어요. 오후 2:15에 다시 알려드릴게요.");
    expect(await d.say("타이머 취소해")).toBe("15분 타이머 취소했어요.");
    expect(await d.say("3시에 전화하라고 해줘")).toBe("오후 3:00에 알려드릴게요.");
    expect(await d.say("회의 끝나면 말해줘")).toBe("회의 끝나면 말씀드릴게요.");
    expect(await d.say("약속 뭐 있어?")).toBe(
      "2개 있어요: ‘전화하라고’ 알림 (오후 3:00), 회의 끝나면 (회의 끝나면).",
    );
    // Lines about other things go on to Eris.
    expect(d.say("오늘 날씨 어때")).toBeUndefined();
    expect(d.say("회의 10분 미뤄")).toBeUndefined();
    // A bare "취소해" means the promise just made, only while it is fresh.
    expect(await d.say("취소해")).toBe("회의 끝나면 취소했어요.");
    d.later(FRESH_MS + 1);
    expect(d.say("취소해")).toBeUndefined();
  });

  it("an offer's answer comes first", async () => {
    const d = desk();
    let taken = false;
    offersFor(d.ctx.store).ask({
      id: "x",
      until: T0 + MINUTE,
      yes: () => {
        taken = true;
      },
    });
    expect(await d.say("응")).toBeTruthy();
    expect(taken).toBe(true);
  });

  it("with no keeper on the desk, nothing is answered here", () => {
    const store = new Store(emptyState("ko"));
    expect(answerHere({ store, wall: () => T0 }, "5분 타이머")).toBeUndefined();
  });
});
