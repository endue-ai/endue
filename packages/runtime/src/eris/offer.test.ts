// What Eris offers is answered in words, typed or said (ADR 0625, #1273).
import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import { answerOf, answerOffer, OFFER_MS, Offers, offersFor, saysOneOf } from "./offer";

describe("answers to what she offers", () => {
  it("hears yes, no and later in the desk's languages", () => {
    const yes = [
      "응",
      "네",
      "네, 열어줘",
      "응 열어줘",
      "좋아요",
      "yes",
      "Sure!",
      "OK",
      "go ahead",
      "はい",
      "うん、お願い",
      "好的",
      "可以",
      "oui",
      "d’accord",
      "ja",
      "gerne",
    ];
    const no = [
      "아니",
      "아니요 괜찮아요",
      "괜찮아",
      "no",
      "No thanks",
      "nope",
      "never mind",
      "いいえ",
      "大丈夫",
      "不用了",
      "算了",
      "non",
      "nein",
    ];
    const later = [
      "나중에",
      "이따가",
      "조금 있다가",
      "later",
      "not now",
      "後で",
      "等一下",
      "plus tard",
      "später",
      "nicht jetzt",
    ];
    for (const line of yes) expect(answerOf(line), line).toBe("yes");
    for (const line of no) expect(answerOf(line), line).toBe("no");
    for (const line of later) expect(answerOf(line), line).toBe("later");
    // What the person wants said is not an answer.
    for (const line of [
      "어제 메일 보여줘",
      "어디야",
      "열 시에 회의 잡아줘",
      "okay so what is on today",
      "no idea what that was, open the calendar",
      "",
      "好久没有打开日历了吧对吧",
    ])
      expect(answerOf(line), line).toBeUndefined();
  });

  it("an offer lapses", () => {
    const offers = new Offers();
    const yes = vi.fn();
    offers.ask({ id: "a", until: 1000, yes });
    expect(offers.pending(999)?.id).toBe("a");
    expect(offers.take("응", 1000)).toBeUndefined();
    expect(offers.pending(1000)).toBeUndefined();
    // A newer offer takes the place of the one before; dropping one by its id ends it.
    offers.ask({ id: "b", until: 5000, yes });
    offers.ask({ id: "c", until: 5000, yes });
    offers.drop("b");
    expect(offers.pending(0)?.id).toBe("c");
    offers.drop("c");
    expect(offers.pending(0)).toBeUndefined();
  });

  it("a line that is not an answer goes on to Eris", async () => {
    const store = new Store(emptyState("ko"));
    let wall = 0;
    const ctx = { store, wall: () => wall };
    const yes = vi.fn();
    const no = vi.fn();
    const later = vi.fn();
    offersFor(store).ask({ id: "meeting", until: OFFER_MS, yes, no, later });
    expect(await answerOffer(ctx, "오늘 일정 알려줘")).toBeUndefined();
    // The offer still waits for its answer.
    expect(await answerOffer(ctx, "응")).toBe("네, 할게요.");
    expect(yes).toHaveBeenCalledOnce();
    expect(await answerOffer(ctx, "응")).toBeUndefined();
    offersFor(store).ask({ id: "mail", until: OFFER_MS, yes, no, later });
    expect(await answerOffer(ctx, "아니")).toBe("알겠어요, 넘어갈게요.");
    expect(no).toHaveBeenCalledOnce();
    offersFor(store).ask({ id: "disk", until: OFFER_MS, yes, no, later });
    expect(await answerOffer(ctx, "나중에")).toBe("이따 다시 말씀드릴게요.");
    expect(later).toHaveBeenCalledOnce();
    // After it lapses, a yes is just a line.
    offersFor(store).ask({ id: "late", until: OFFER_MS, yes });
    wall = OFFER_MS;
    expect(await answerOffer(ctx, "네")).toBeUndefined();
    // A step that fails still gets her answer; nothing is thrown at the person's line.
    offersFor(store).ask({
      id: "bad",
      until: 2 * OFFER_MS,
      yes: () => Promise.reject(new Error("x")),
    });
    expect(await answerOffer(ctx, "응")).toBe("네, 할게요.");
  });

  it("a line right after an item can be taken before yes or no (ADR 0629)", async () => {
    const store = new Store(emptyState("ko"));
    let wall = 0;
    const ctx = { store, wall: () => wall };
    const offers = offersFor(store);
    const yes = vi.fn();
    offers.ask({ id: "mail:1", until: OFFER_MS, yes });
    offers.follow({
      until: OFFER_MS,
      take: (line) => (line === "이런 건 말하지 마" ? "알겠어요." : undefined),
    });
    expect(await answerOffer(ctx, "이런 건 말하지 마")).toBe("알겠어요.");
    expect(yes).not.toHaveBeenCalled();
    // What it does not take goes on to the offer as before.
    expect(await answerOffer(ctx, "응")).toBe("네, 할게요.");
    expect(yes).toHaveBeenCalledOnce();
    // Once it lapses, the line goes on to Eris.
    offers.follow({ until: 1000, take: () => "x" });
    wall = 2000;
    expect(answerOffer(ctx, "이런 건 말하지 마")).toBeUndefined();
  });
});

describe("an offer's own yes", () => {
  it("hears the words it names, by how a short line starts", async () => {
    const store = new Store(emptyState("ko"));
    const yes = vi.fn();
    offersFor(store).ask({ id: "back", until: 10, words: ["이어서", "계속해"], yes });
    expect(await answerOffer({ store, wall: () => 0 }, "이어서 해 줘")).toBeDefined();
    expect(yes).toHaveBeenCalledTimes(1);
    offersFor(store).ask({ id: "back", until: 10, words: ["이어서"], yes });
    expect(answerOffer({ store, wall: () => 0 }, "어제 하던 거 이어서 보고서까지 다 써 줘")).toBe(
      undefined,
    );
    expect(saysOneOf("Continue!", ["continue"])).toBe(true);
    expect(saysOneOf("continue", [])).toBe(false);
  });
});
