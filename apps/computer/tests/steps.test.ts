// endue.computer.steps (ADR 0976): several steps in one app in one call, over a mail app and a note app
// that answer as the core does. What each kind of step sends, what a field that is typed in needs, the
// app the person had in front, the end at the first step that cannot be done, and what is answered.
import { describe, expect, it } from "vitest";
import {
  type App,
  bundleOf,
  button,
  fakeDesk,
  field,
  type Loose,
  type Thing,
  window,
  words,
} from "./desk-fake";
import { StubError } from "./harness";

/** A mail app: "새 메시지" opens a message to write, "보내기" sends it once it is to somebody. */
function mail(): App & { to: Thing; subject: Thing; body: Thing; sent: string[] } {
  const sent: string[] = [];
  const to = field("받는 사람");
  const subject = field("제목");
  const body: Thing = { role: "TextArea", title: "본문", value: "" };
  const shown = window("받은 편지함", [
    button("새 메시지", undefined, () => {
      shown.title = "새 메시지";
      shown.of = [to, subject, body, button("보내기", undefined, () => sent.push(`${to.value}`))];
    }),
    button("답장"),
    { role: "Row", of: [words("수현 김"), words("분기 보고서")], on: () => sent.push("opened") },
  ]);
  return { pid: 11, name: "Mail", window: shown, to, subject, body, sent };
}
const notes = (): App => ({ pid: 22, name: "Notes", window: window("메모", [button("새 메모")]) });

const did = (acts: Loose[]) => acts.map(([method]) => method);

describe("several steps in one call", () => {
  it("presses and writes by the names on the screen, one after another", async () => {
    const app = mail();
    const desk = fakeDesk([app, notes()]);
    const answer = await desk.steps([
      { press: "새 메시지" },
      { write: "ana@example.com", in: "받는 사람" },
      { write: "분기 보고서", in: "제목" },
      { write: "비밀 이야기", in: "본문" },
      { press: "보내기 버튼" },
    ]);
    expect(app.sent).toEqual(["ana@example.com"]);
    expect([app.subject.value, app.body.value]).toEqual(["분기 보고서", "비밀 이야기"]);
    expect(did(desk.acts())).toEqual(["ax.perform", "ax.set", "ax.set", "ax.set", "ax.perform"]);
    // Each act serves the call it came in, so the core holds it as hers.
    expect(desk.acts().every(([, params]) => (params as Loose).invocationId === "i1")).toBe(true);
    expect(answer.done).toEqual([
      "1 pressed Button “새 메시지”, changed",
      "2 wrote in TextField “받는 사람”, changed",
      "3 wrote in TextField “제목”, changed",
      "4 wrote in TextArea “본문”, changed",
      "5 pressed Button “보내기”, same",
    ]);
    expect(answer.stopped).toBeUndefined();
    // What came of the last one, for whoever says so to the person.
    expect(answer.outcome).toBe("same");
    // What it answers begins with what was done, which is all that stays once she looked again.
    expect(JSON.stringify(answer)).toMatch(
      /^\{"about":"all steps done: pressed Button “새 메시지”; wrote/,
    );
    expect(answer.app).toMatchObject({ name: "Mail", pid: 11 });
    expect(answer.elements.join("\n")).toMatch(/Button @\d+,\d+: 보내기/);
    // What a field holds is told to nobody.
    expect(JSON.stringify(answer)).not.toMatch(/비밀 이야기|ana@example/);
    expect(answer.elements.join("\n")).toMatch(/filled 6.*본문/);
  });

  it("presses a row where it is, and what has a number of the last look by it", async () => {
    const app = mail();
    const desk = fakeDesk([app]);
    const answer = await desk.steps([{ press: "수현 김" }]);
    expect(desk.acts()).toMatchObject([["input.click", { x: 240, y: 210 }]]);
    expect(app.sent).toEqual(["opened"]);
    expect(answer.done[0]).toMatch(/^1 pressed Row “수현 김 · 분기 보고서”/);

    const looked = await desk.tool("look", {});
    const n = Number(/^(\d+) Button .*답장/m.exec(looked.elements.join("\n"))?.[1]);
    // The inbox got a line on top meanwhile: the button is another place's now.
    app.window.of?.unshift(words("새 편지 1통"));
    await desk.steps([{ n }]);
    expect(desk.acts().at(-1)).toMatchObject([
      "ax.perform",
      { element: { path: [1, 2], role: "AXButton", title: "답장" } },
    ]);
    await expect(desk.steps([{ n: 998 }])).rejects.toThrow(/no 998 in the last look/);
  });

  it("stops at the first it cannot do, says which, and sends nothing more", async () => {
    const app = mail();
    const desk = fakeDesk([app]);
    const answer = await desk.steps([
      { press: "새 메시지" },
      { press: "서명 넣기" },
      { press: "보내기" },
    ]);
    expect(answer.stopped).toEqual({ at: 2, why: "No control here is called “서명 넣기”." });
    expect(answer.about).toMatch(/^1 of 3 steps done: pressed Button “새 메시지”\. /);
    expect(app.sent).toEqual([]);
    // The window comes with it, for the next call to go by.
    expect(answer.elements.join("\n")).toMatch(/보내기/);
    const none = await desk.steps([{ write: "x", in: "숨은 참조" }]);
    expect(none.stopped).toEqual({ at: 1, why: "No field here is called “숨은 참조”." });
    expect([none.done, none.outcome]).toEqual([[], undefined]);
    expect(none.about).toMatch(/^0 of 1 steps done\. /);
  });

  it("says of a greyed out control that it is, and of several of a name what tells them", async () => {
    const product = (name: string): Thing => ({
      role: "Group",
      of: [words(name), button("장바구니 담기")],
    });
    const shop = window("Shop", [
      button("결제", undefined, undefined, { enabled: false }),
      product("에어루프 프로"),
      product("에어루프 미니"),
    ]);
    const desk = fakeDesk([{ pid: 11, name: "Shop", window: shop }]);
    expect((await desk.steps([{ press: "결제" }])).stopped.why).toBe(
      "“결제” is there, and greyed out.",
    );
    expect((await desk.steps([{ press: "장바구니 담기" }])).stopped.why).toBe(
      "2 things here are called “장바구니 담기” (에어루프 프로; 에어루프 미니): say which by its number n.",
    );
    expect(desk.acts()).toEqual([]);
  });

  it("takes one kind a step, at least one, and twenty at most", async () => {
    let pressed = 0;
    const counter = window("Counter", [button("더하기", undefined, () => (pressed += 1))]);
    const desk = fakeDesk([{ pid: 11, name: "Counter", window: counter }]);
    for (const bad of [{}, { press: "" }, { press: "a", keys: ["cmd+a"] }, { in: "제목" }, null])
      await expect(desk.steps([bad as object]), JSON.stringify(bad)).rejects.toThrow(/A step is/);
    await expect(desk.steps([])).rejects.toThrow(/at least one step/);
    await expect(desk.tool("steps", { steps: "더하기" })).rejects.toThrow(/at least one step/);
    expect(desk.acts()).toEqual([]);
    const answer = await desk.steps(Array(25).fill({ press: "더하기" }));
    expect(pressed).toBe(20);
    expect(answer.done).toHaveLength(20);
    // What stays of it is a line, not all twenty.
    expect(answer.about.split(". ")[0].length).toBeLessThanOrEqual(400);
  });
});

describe("writing", () => {
  const form = (things: Thing[], keys = {}): App => ({
    pid: 11,
    name: "Form",
    window: window("Form", things),
    keys,
  });

  it("types where the next step needs the keys, over what the field held", async () => {
    const found: string[] = [];
    const search = field("검색", undefined, { value: "어제 찾은 말" });
    const desk = fakeDesk([form([search], { return: () => found.push(`${search.value}`) })]);
    await desk.steps([{ write: "김치찌개", in: "검색" }, { keys: ["return"] }]);
    expect(did(desk.acts())).toEqual(["ax.perform", "input.keys", "input.type", "input.keys"]);
    expect(desk.of("input.keys")[0]?.params.keys).toEqual(["cmd+a"]);
    expect(found).toEqual(["김치찌개"]);
    // An empty one has nothing to write over, and one with the keys needs no press.
    search.value = "";
    await desk.steps([{ write: "된장찌개\n", in: "검색" }]);
    expect(did(desk.acts()).slice(4)).toEqual(["ax.perform", "input.type"]);
    expect(found).toEqual(["김치찌개", "된장찌개"]);
  });

  it("types where the keyboard is when no field is named", async () => {
    const title = field("제목");
    const desk = fakeDesk([form([title])]);
    await desk.steps([{ press: "제목" }, { write: "회의록" }]);
    expect(did(desk.acts())).toEqual(["ax.perform", "input.type"]);
    expect(title.value).toBe("회의록");
    // The core is told which field the text is meant for.
    expect(desk.of("input.type")[0]?.params.seen).toEqual({ role: "AXTextField", title: "제목" });
  });

  it("adds to a longer text at its caret, and writes into an empty one", async () => {
    const body: Thing = { role: "TextArea", title: "본문", value: "안녕하세요. " };
    const desk = fakeDesk([form([body])]);
    await desk.steps([{ write: "잘 지내시죠?", in: "본문" }]);
    expect(did(desk.acts())).toEqual(["ax.perform", "input.type"]);
    expect(body.value).toBe("안녕하세요. 잘 지내시죠?");
    body.value = "";
    await desk.steps([{ write: "첫 줄\n둘째 줄\n", in: "본문" }]);
    expect(did(desk.acts()).slice(2)).toEqual(["ax.set"]);
    expect(body.value).toBe("첫 줄\n둘째 줄\n");
  });

  it("types into a field that takes no text from outside", async () => {
    for (const closed of [{ closed: true }, { deaf: true }]) {
      const code = field("코드", undefined, { value: "12", ...closed });
      const desk = fakeDesk([form([code])]);
      const answer = await desk.steps([{ write: "40", in: "코드" }]);
      expect(did(desk.acts())).toEqual(["ax.set", "ax.perform", "input.keys", "input.type"]);
      expect(code.value).toBe("40");
      expect(answer.stopped).toBeUndefined();
    }
  });
});

describe("keys, menus and apps", () => {
  it("presses chords, and chooses from the menus of the app the steps are in", async () => {
    const made: string[] = [];
    const app = { ...notes(), keys: { "cmd+n": () => made.push("new") } };
    app.bar = [
      {
        role: "MenuBarItem",
        title: "파일",
        of: [
          {
            role: "Menu",
            of: [
              { role: "MenuItem", title: "PDF로 내보내기…", on: () => made.push("pdf") },
              { role: "MenuItem", title: "공유", enabled: false },
            ],
          },
        ],
      },
    ];
    const desk = fakeDesk([app, mail()]);
    const answer = await desk.steps([{ keys: ["cmd+n"] }, { menu: ["파일", "PDF로 내보내기"] }]);
    expect(made).toEqual(["new", "pdf"]);
    expect(answer.done).toMatchObject([
      "1 pressed cmd+n, same",
      "2 chose 파일 > PDF로 내보내기, same",
    ]);
    const missing = await desk.steps([{ menu: ["파일", "인쇄"] }]);
    expect(missing.stopped.why).toBe(
      "No “인쇄” to choose. 파일 has: PDF로 내보내기…, 공유 (greyed out).",
    );
    expect((await desk.steps([{ menu: ["파일", "공유"] }])).stopped.why).toBe(
      "“공유”: It is greyed out now.",
    );
    expect((await desk.steps([{ menu: ["파일"] }])).stopped.why).toMatch(
      /^파일 is a menu\. 파일 has/,
    );
    expect(made).toHaveLength(2);
  });

  it("works in an app behind the person's without bringing it forward", async () => {
    const app = mail();
    const desk = fakeDesk([notes(), app]);
    const answer = await desk.steps([{ press: "새 메시지" }, { write: "a", in: "제목" }], "Mail");
    expect(app.subject.value).toBe("a");
    expect(desk.front()).toBe("Notes");
    expect(answer).toMatchObject({ app: { name: "Mail" }, behind: true });
    expect(answer.personApp).toBeUndefined();
    // It is read from its window, so its menus take none of what is read.
    expect(desk.of("ax.tree").at(-1)?.params.root).toEqual({ pid: 11, path: [1] });
  });

  it("brings it forward for the keyboard, and says whose place it took", async () => {
    const desk = fakeDesk([notes(), mail()]);
    const answer = await desk.steps([{ keys: ["cmd+n"] }], "Mail");
    expect(did(desk.acts())).toEqual(["apps.activate", "input.keys"]);
    expect(desk.front()).toBe("Mail");
    expect(answer.personApp).toMatchObject({ name: "Notes", pid: 22 });
    expect(answer.hint).toMatch(/switch back to Notes/);
    await expect(desk.steps([{ press: "x" }], "Pages")).rejects.toThrow(/Pages is not running/);
  });

  it("opens an app and goes on in it once its window is there", async () => {
    const app = { ...mail(), running: false };
    const desk = fakeDesk([notes(), app]);
    const from = desk.clock();
    const answer = await desk.steps([{ open: "Mail" }, { press: "새 메시지" }]);
    expect(did(desk.acts())).toEqual(["apps.launch", "ax.perform"]);
    expect(answer.app).toMatchObject({ name: "Mail" });
    expect(answer.done[0]).toMatch(/^1 opened Mail/);
    // It took 0.9 s to start: the rest was not waited for.
    expect(desk.clock() - from).toBeLessThan(2500);
    // She asked for that app to be in front: nobody's place was taken by the way.
    expect(answer.personApp).toBeUndefined();
  });
});

/** A browser; every page it shows has a button to sign in. */
function browser(name: string, pid: number, more: Partial<App> = {}) {
  const pressed: string[] = [];
  const page = (of: string) => window(of, [button("로그인", undefined, () => pressed.push(of))]);
  const pages = (url: string) => page(new URL(url).host);
  return { pid, name, window: page("Old page"), pages, pressed, ...more };
}

describe("a web page among the steps", () => {
  const PAGE = "https://www.korail.com/ticket";

  it("opens in the browser they are in, and the next waits for it past the page before", async () => {
    const [safari, chrome] = [browser("Safari", 31), browser("Chrome", 32)];
    const desk = fakeDesk([notes(), safari, chrome]);
    const answer = await desk.steps([{ open: PAGE }, { press: "로그인" }], "Chrome");
    expect(did(desk.acts())).toEqual(["pages.open", "ax.perform"]);
    expect(desk.of("pages.open")[0]?.params).toMatchObject({ url: PAGE, app: bundleOf(chrome) });
    // The page before it has a button of that name too.
    expect([safari.pressed, chrome.pressed]).toEqual([[], ["www.korail.com"]]);
    expect(answer.done[0]).toBe("1 opened www.korail.com");
    // She asked for that page to be in front: nobody's place was taken by the way.
    expect(answer.personApp).toBeUndefined();
  });

  it("starts a closed browser, and is the default one's from an app that opens no pages", async () => {
    const chrome = browser("Chrome", 32, { running: false });
    const desk = fakeDesk([notes(), chrome]);
    const steps = [{ keys: "cmd+c" }, { open: PAGE }, { press: "로그인" }];
    const answer = await desk.steps(steps, "Notes");
    const asked = desk.of("pages.open").map(({ params }) => params.app);
    expect(asked).toEqual(["com.example.Notes", undefined]);
    expect(chrome.pressed).toEqual(["www.korail.com"]);
    expect(answer.app).toMatchObject({ name: "Chrome" });
  });

  it("is shown as it came where it is the last one", async () => {
    const chrome = browser("Chrome", 32);
    const answer = await fakeDesk([chrome]).steps([{ open: PAGE }]);
    expect(answer.about).toMatch(/^all steps done: opened www\.korail\.com\. .*"www\.korail\.com"/);
    expect(answer.elements.join("\n")).toContain("로그인");
  });

  it("is not waited for without end where its window keeps its name", async () => {
    const chrome = browser("Chrome", 32);
    chrome.window.title = "www.korail.com";
    const desk = fakeDesk([chrome]);
    const from = desk.clock();
    await desk.steps([{ open: PAGE }, { press: "로그인" }]);
    expect(chrome.pressed).toEqual(["www.korail.com"]);
    expect(desk.clock() - from).toBeLessThan(4500);
  });
});

describe("a step the person or the core refuses", () => {
  const refusing = (code: "permission_denied" | "cancelled", why: string, at: number) => {
    let sent = 0;
    const app = mail();
    const desk = fakeDesk([app], {
      refuse: () => (++sent === at ? new StubError(code, why) : undefined),
    });
    return { app, desk };
  };

  it("ends the steps with no further look, and is an error when it is the first", async () => {
    const no = "the person did not approve it";
    const { app, desk } = refusing("permission_denied", no, 2);
    const answer = await desk.steps([
      { press: "새 메시지" },
      { press: "보내기" },
      { press: "보내기" },
    ]);
    expect(answer.stopped).toEqual({
      at: 2,
      why: "The person did not approve this. Ask them what to do instead.",
    });
    expect(app.sent).toEqual([]);
    expect(answer.elements).toBeUndefined();
    const { desk: first } = refusing("permission_denied", no, 1);
    await expect(first.steps([{ press: "새 메시지" }])).rejects.toThrow(/did not approve/);
    const { desk: halted } = refusing("cancelled", "computer use is stopped", 2);
    const over = await halted.steps([{ press: "새 메시지" }, { press: "보내기" }]);
    expect(over.stopped.why).toMatch(/stopped computer use/);
    expect(over.elements).toBeUndefined();
  });

  it("tells what she says a step costs with the act, and nothing where she says none", async () => {
    const desk = fakeDesk([mail()]);
    await desk.steps([{ press: "답장", costs: "send" }, { press: "답장" }]);
    expect(desk.of("ax.perform").map(({ params }) => params.costs)).toEqual(["send", undefined]);
  });
});
