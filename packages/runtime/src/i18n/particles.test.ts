import { describe, expect, it } from "vitest";
import { being, chosen, closed, subject, together, topic } from "./particles";

describe("Korean's particles", () => {
  it("go by the last sound", () => {
    expect(together("ko", "지민")).toBe("지민과");
    expect(together("ko", "하나")).toBe("하나와");
    expect(subject("ko", "화 · 수 · 목")).toBe("화 · 수 · 목이");
    expect(topic("ko", "화")).toBe("화는");
    expect(being("ko", "성수")).toBe("성수예요");
    expect(being("ko", "강남역")).toBe("강남역이에요");
  });

  it("know that 로 stays after a ㄹ", () => {
    expect(chosen("ko", "성수")).toBe("성수로");
    expect(chosen("ko", "강남역")).toBe("강남역으로");
    expect(chosen("ko", "잠실")).toBe("잠실로");
    expect(chosen("ko", "7시 30분")).toBe("7시 30분으로");
  });

  it("read a digit, a letter and a mark at the end", () => {
    expect(["Q1", "3", "team M", "성수역!", "SEL"].every(closed)).toBe(true);
    expect(["Q2", "Eris", "", "(카페)", "9"].some(closed)).toBe(false);
  });

  it("are Korean's alone", () => {
    expect(together("en", "Jimin")).toBe("Jimin");
    expect(chosen("ja", "渋谷")).toBe("渋谷");
  });
});
