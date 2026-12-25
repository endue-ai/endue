// @vitest-environment jsdom
// How agents' acts went in each app, on the Computer page (ADR 0900): the share that changed
// something among those that could be told, what became of the rest and how often the person was
// asked, in the desk's language; nothing at all before the first act.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";
import { share, tallyRows } from "../ui/tally.js";
import { createView } from "../ui/view.js";
import { mount } from "./harness";
import { say, sayIn } from "./say";

const none = { sent: 0, changed: 0, same: 0, keptBack: 0, failed: 0, asked: 0, allowed: 0 };
const row = (more: object, app = "KakaoTalk") =>
  tallyRows([{ app, ...none, ...more }], say, "en")[0];

describe("how acts went", () => {
  it("is told as a share, and in words only where there is something to tell", () => {
    expect(row({ sent: 10, changed: 10 })).toEqual({
      name: "KakaoTalk",
      count: "10 times",
      detail: "100% worked",
    });
    const mixed = { sent: 14, changed: 10, same: 1, keptBack: 4, failed: 1, asked: 1, allowed: 1 };
    expect(row(mixed)?.detail).toBe(
      "62% worked · 1 changed nothing · 3 could not be told · " +
        "4 held back, the screen had changed · 1 failed · asked you 1 time, 1 allowed",
    );
    // What nothing tells is neither a success nor a failure.
    expect(row({ sent: 1 })).toMatchObject({ count: "1 time", detail: "1 could not be told" });
    // Asked, and told no: nothing went out.
    expect(row({ asked: 2 })).toMatchObject({
      count: "0 times",
      detail: "asked you 2 times, 0 allowed",
    });
  });

  it("never says all worked while one did not", () => {
    expect(share(199, 200, "en")).toBe("99%");
    expect(share(29, 50, "en")).toBe("58%");
    expect(share(0, 3, "en")).toBe("0%");
    expect(share(3, 3, "de").replace(/\s/g, " ")).toBe("100 %");
  });

  it("is said whole in every language", () => {
    const acts = { sent: 5, changed: 2, same: 1, keptBack: 1, failed: 1, asked: 3, allowed: 2 };
    for (const language of LANGUAGES) {
      const [told] = tallyRows([{ app: "카카오톡", ...acts }], sayIn(language), language);
      const parts = told?.detail.split(" · ") ?? [];
      expect(new Set(parts).size, `${language}: ${told?.detail}`).toBe(6);
      expect(told?.detail, language).not.toMatch(/[{}]|tally\./);
    }
    const [ko] = tallyRows([{ app: "카카오톡", ...acts }], sayIn("ko"), "ko");
    expect(ko?.detail).toBe(
      "성공 40% · 변화 없음 1번 · 알 수 없음 2번 · 화면이 바뀌어 멈춤 1번 · 실패 1번 · 물어봄 3번(허용 2번)",
    );
  });
});

async function shown() {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  const { last } = await mount();
  return { last, view: createView(document, {} as never, say, () => "en") };
}

it("begins a row of the times with the name of the act", async () => {
  const { last, view } = await shown();
  const took = { count: 2, middle: 140, slow: 2300 };
  const times = [
    { method: "computer.input.click", ...took },
    { method: "computer.windows.act", ...took },
  ];
  view.show({ ...last(), times });
  const rows = [...document.querySelectorAll("#times li")].map((row) => row.textContent);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatch(/^Click/);
  expect(rows[1]).toMatch(/^Move or change a window/);
});

it("shows a row for each app once there is one, however long its name", async () => {
  const { last, view } = await shown();
  const section = document.getElementById("tallying") as HTMLElement;
  view.show(last());
  expect(section.hidden).toBe(true);
  const long = "가계부 ".repeat(60);
  const tally = [
    { app: long, ...none, sent: 1, changed: 1 },
    { app: "<b>Mail</b>", ...none, sent: 2, changed: 1, same: 1 },
  ];
  view.show({ ...last(), tally });
  expect(section.hidden).toBe(false);
  const titles = [...section.querySelectorAll(".desk-list-title")].map((el) => el.textContent);
  expect(titles).toEqual([long, "<b>Mail</b>"]);
  expect(section.querySelectorAll("li")).toHaveLength(2);
  view.show({ ...last(), state: "failed", tally });
  expect(section.hidden).toBe(true);
});
