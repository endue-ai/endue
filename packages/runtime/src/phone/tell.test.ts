// Acceptance tests of #1311 (ADR 0646): her line while the person is away goes to the open phone
// pages through phone.tell, and the gate learns whether one took it.
import type { PhoneTellParams } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { mountPhoneTell, phoneOf } from "./tell";

function core(answer: () => Promise<{ delivered: number }>) {
  const asked: { method: string; params: PhoneTellParams }[] = [];
  return {
    asked,
    call: ((method: string, params: PhoneTellParams) => {
      asked.push({ method, params });
      return answer();
    }) as never,
  };
}

describe("her lines to the phone", () => {
  it("are told to the open pages, and the gate hears whether one took it", async () => {
    const key = {};
    let delivered = 2;
    const desk = core(async () => ({ delivered }));
    const off = mountPhoneTell(desk, key);
    const phone = phoneOf(key);
    expect(phone).toBeDefined();
    expect(await phone?.tell("회의가 10분 뒤에 있어요.", "feed")).toBe(true);
    expect(desk.asked).toEqual([
      { method: "phone.tell", params: { text: "회의가 10분 뒤에 있어요.", kind: "feed" } },
    ]);
    delivered = 0;
    expect(await phone?.tell("보고서가 준비됐어요.", "other")).toBe(false);
    off();
    expect(phoneOf(key)).toBeUndefined();
  });

  it("a desk without the phone page took none", async () => {
    const key = {};
    mountPhoneTell(
      core(() => Promise.reject(new Error("unsupported"))),
      key,
    );
    expect(await phoneOf(key)?.tell("보고서가 준비됐어요.", "other")).toBe(false);
  });
});
