// What a phone's screen says of an order (ADR 0954): placed, and how long until it arrives, however
// the recognition cut its lines, in the desk's six languages.
import { describe, expect, it } from "vitest";
import { arrivesIn, type Line, ordered, textsOf } from "./words";

const MIN = 60_000;
const NOW = new Date(2026, 11, 24, 18, 50).getTime();

/** Lines one under the other; an array stands in one row. */
const screen = (...rows: (string | string[])[]): Line[] =>
  rows.flatMap((row, i) =>
    [row].flat().map((text, j) => ({
      text,
      frame: { x: 20 + j * 120, y: 40 + i * 40 + j * 3, width: 100, height: 18 },
    })),
  );
const placed = (text: string) => ordered(screen(text), new Set());

describe("an order was placed", () => {
  it("in each of the languages", () => {
    for (const text of [
      "주문 완료",
      "주문이 접수되었습니다",
      "결제가 완료됐어요",
      "주문됐어요",
      "Order placed!",
      "Your order has been confirmed",
      "Thank you for your order",
      "注文が完了しました",
      "ご注文ありがとうございます",
      "支付成功",
      "订单已提交",
      "Commande confirmée",
      "Bestellung eingegangen",
    ])
      expect(placed(text), text).toBe(true);
  });

  it("not by a button, a rule, or an order of another day", () => {
    for (const text of [
      "결제하기",
      "주문 완료하기",
      "주문 완료 후 취소할 수 없어요",
      "결제가 완료되면 알려 드려요",
      "배달 완료",
      "12월 11일 주문 완료",
      "Place order",
      "Order again",
      `주문이 접수${"되면 가게 사정에 따라 시간이 바뀔 수 있어요 ".repeat(3)}`,
      "",
    ])
      expect(placed(text), text).toBe(false);
  });

  it("not by what stood there before the press", () => {
    const before = textsOf(screen("주문 완료", "장바구니"));
    expect(ordered(screen("주문  완료"), before)).toBe(false);
    expect(ordered(screen("주문 완료", "주문이 접수됐어요"), before)).toBe(true);
  });
});

describe("how long until it arrives", () => {
  const wait = (...rows: (string | string[])[]) => arrivesIn(screen(...rows), NOW);

  it("is the wait beside words of arriving, in the line or the row", () => {
    expect(wait("35분 후 도착 예정")).toBe(35 * MIN);
    expect(wait(["예상 시간", "35분"])).toBe(35 * MIN);
    expect(wait("배달 30~40분")).toBe(30 * MIN);
    expect(wait("Arriving in 25 min")).toBe(25 * MIN);
    expect(wait("25〜35分でお届け")).toBe(25 * MIN);
    expect(wait("预计 40 分钟送达")).toBe(40 * MIN);
    expect(wait("Livraison dans 20 minutes")).toBe(20 * MIN);
    expect(wait("Lieferung in 45 Minuten")).toBe(45 * MIN);
    expect(wait("35분")).toBe(35 * MIN);
    expect(wait("도착까지 1시간 20분")).toBe(80 * MIN);
    expect(wait("Arriving in 1 hour")).toBe(60 * MIN);
  });

  it("is the way to a time of day, this evening's without a half of the day", () => {
    expect(wait("오후 7:25 도착 예정")).toBe(35 * MIN);
    expect(wait("19:25 도착")).toBe(35 * MIN);
    expect(wait("7시 25분 도착")).toBe(35 * MIN);
    expect(wait("Arrives 7:25 PM")).toBe(35 * MIN);
    // Past midnight it is tomorrow's.
    const late = new Date(2026, 11, 24, 23, 50).getTime();
    expect(arrivesIn(screen("오전 12:20 도착"), late)).toBe(30 * MIN);
  });

  it("is not another number of minutes, the clock, or a time too far to wait for", () => {
    expect(wait("5분 전 주문")).toBeUndefined();
    expect(wait("5분 이내 취소 가능")).toBeUndefined();
    expect(wait("걸어서 12분 거리의 가게")).toBeUndefined();
    expect(wait("6:50")).toBeUndefined();
    expect(wait("김치찌개 2인분")).toBeUndefined();
    expect(wait("도착까지 400분")).toBeUndefined();
    expect(wait("도착까지 0분")).toBeUndefined();
    expect(wait("오전 9:00 도착 예정")).toBeUndefined();
    expect(wait("29:70 도착")).toBeUndefined();
    expect(wait()).toBeUndefined();
  });

  it("takes the words beside it over a number alone, and a wait over a time of day", () => {
    expect(wait("10분", "배달", "도착 예정 35분")).toBe(35 * MIN);
    expect(wait("19:40 도착", "약 35분 남음")).toBe(35 * MIN);
  });
});
