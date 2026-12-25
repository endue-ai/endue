// An order followed on the phone to its end (ADR 0954): the person's press, the time it arrives, and
// everything that may go otherwise.
import { describe, expect, it } from "vitest";
import { follow, MOST_MS, TIME_MS } from "./follow";
import type { Line } from "./words";

const MIN = 60_000;
const lines = (...texts: string[]): Line[] =>
  texts.map((text, i) => ({ text, frame: { x: 0, y: i * 40, width: 100, height: 18 } }));
const CART = lines("장바구니", "합계 21,000원", "35분 후 도착 예정", "결제하기");
const FACE = lines("내 iPhone에서 얼굴 인식");
const DONE = lines("결제 완료", "주문이 접수됐어요");

/** Follow a phone that shows `screens` one look after another, the last one on. */
async function played(screens: (Line[] | undefined | Error)[], looks = 200) {
  let now = 0;
  let look = 0;
  let next: (() => void) | undefined;
  const placed: { at: number; arrives: number | undefined }[] = [];
  const stop = follow({
    read: async () => {
      const shown = screens[Math.min(look++, screens.length - 1)];
      if (shown instanceof Error) throw shown;
      return shown;
    },
    now: () => now,
    later: (ms, run) => {
      next = () => {
        now += ms;
        run();
      };
      return () => {
        next = undefined;
      };
    },
    placed: (arrives) => placed.push({ at: now, arrives }),
  });
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  await settle();
  const run = async (times = looks) => {
    for (let i = 0; i < times && next; i += 1) {
      const go = next;
      next = undefined;
      go();
      await settle();
    }
  };
  await run();
  return { placed, looks: () => look, now: () => now, going: () => next !== undefined, stop, run };
}

describe("an order followed on the phone", () => {
  it("is told of within a look of the press, with the time the cart said", async () => {
    const { placed, going } = await played([CART, CART, FACE, FACE, DONE]);
    expect(placed).toEqual([{ at: 4000, arrives: 4000 + 35 * MIN }]);
    expect(going()).toBe(false);
  });

  it("takes the time the order's own screen says over the cart's", async () => {
    const { placed } = await played([CART, lines("주문 완료", "도착까지 42분")]);
    expect(placed).toEqual([{ at: 1000, arrives: 1000 + 42 * MIN }]);
  });

  it("waits a little for a time nobody said yet, and tells without one after", async () => {
    const bare = lines("장바구니", "결제하기");
    const soon = await played([bare, DONE, DONE, lines("주문 완료", "30분 후 도착")]);
    expect(soon.placed).toEqual([{ at: 3000, arrives: 3000 + 30 * MIN }]);
    const never = await played([bare, DONE]);
    expect(never.placed).toEqual([{ at: 1000 + TIME_MS, arrives: undefined }]);
    // The window closed right after the press.
    const closed = await played([bare, DONE, undefined]);
    expect(closed.placed).toHaveLength(1);
  });

  it("does not take an order that was there as she stopped for a new one", async () => {
    const { placed } = await played([DONE, DONE, CART, DONE], 60);
    expect(placed).toEqual([]);
  });

  it("ends without a word when nobody pays, or the window goes", async () => {
    const idle = await played([CART], 2000);
    expect(idle.placed).toEqual([]);
    expect(idle.now()).toBeLessThanOrEqual(MOST_MS + 2000);
    expect(idle.going()).toBe(false);
    const gone = await played([CART, undefined]);
    expect(gone.placed).toEqual([]);
    expect(gone.looks()).toBeLessThan(15);
  });

  it("looks again over a reading that failed", async () => {
    const { placed } = await played([new Error("no picture"), CART, undefined, FACE, DONE]);
    expect(placed).toHaveLength(1);
  });

  it("stops at once when she is stopped", async () => {
    const going = await played([CART], 3);
    going.stop();
    const looked = going.looks();
    await going.run();
    expect(going.looks()).toBe(looked);
    expect(going.placed).toEqual([]);
  });
});
