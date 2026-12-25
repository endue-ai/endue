// Which thing of a window a step's words call (ADR 0976), over windows as real ones are: names in six
// languages with and without what kind of thing they are, rows and nameless buttons that go by the words
// in them, fields by the words beside them, several of one name, a sheet over the rest, and the lines the
// decision model picks from, which never hold what a field does.
import { describe, expect, it } from "vitest";
import { apart, aroundOf, called, linesOf, oneOf, plain, thingsIn } from "../ui/called.js";
import { button, field, nodesOf, type Thing, window, words } from "./desk-fake";

const row = (texts: string[], more: Partial<Thing> = {}): Thing => ({
  role: "Row",
  of: [{ role: "Cell", of: texts.map((text) => words(text)) }],
  ...more,
});

/** What `said` calls among `things`, by its role and what a person reads on it. */
function call(things: Thing[], said: string) {
  const nodes = nodesOf(window("Window", things));
  const found = oneOf(called(thingsIn(nodes), said), nodes);
  return found.map(({ e, label }) => `${e.role.replace(/^AX/, "")} ${label}`);
}
const lines = (things: Thing[]) => {
  const nodes = nodesOf(window("Window", things));
  return linesOf(
    thingsIn(nodes).filter((thing) => thing.control || thing.row),
    nodes,
  );
};

describe("a name", () => {
  it("is the same in any case, spacing, quotes and form, and without the dots at its end", () => {
    for (const [a, b] of [
      ["Save As…", "save as"],
      ["Save As...", "SAVE AS"],
      ["이름 바꾸기…", "이름  바꾸기"],
      ["받는 사람:", "받는 사람"],
      ["“초안” 삭제", "초안 삭제"],
      ["l’image", "L'image"],
      ["가".normalize("NFD"), "가"],
      ["찾기\u200b", "찾기"],
      ["Line\none", "line one"],
    ] as const)
      expect(plain(a), a).toBe(plain(b));
    for (const nothing of [undefined, null, "", "  ", "…"]) expect(plain(nothing)).toBe("");
  });

  it("is found whole, never as a part of another", () => {
    const things = [button("저장 안 함"), button("모두 삭제"), button("Delete All")];
    for (const said of ["저장", "삭제", "Delete", "함", ""]) expect(call(things, said)).toEqual([]);
    expect(call(things, "모두 삭제")).toEqual(["Button 모두 삭제"]);
  });

  it("may come with the kind of thing it is, in the languages the desk speaks", () => {
    const things = [
      button("보내기"),
      { role: "Link", title: "자세히" },
      { role: "CheckBox", title: "Wi-Fi", checked: "off" as const },
      { role: "RadioButton", title: "일반" },
      button("Send"),
      button("Envoyer"),
      button("送信"),
      button("发送"),
      button("Senden"),
    ];
    for (const [said, is] of [
      ["보내기 버튼", "Button 보내기"],
      ["보내기 단추", "Button 보내기"],
      ["보내기버튼", "Button 보내기"],
      ["자세히 링크", "Link 자세히"],
      ["Wi-Fi 스위치", "CheckBox Wi-Fi"],
      ["일반 탭", "RadioButton 일반"],
      ["the Send button", "Button Send"],
      ["Send Button", "Button Send"],
      ["le bouton Envoyer", "Button Envoyer"],
      ["送信ボタン", "Button 送信"],
      ["发送按钮", "Button 发送"],
      ["die Senden Schaltfläche", "Button Senden"],
    ] as const)
      expect(call(things, said), said).toEqual([is]);
  });

  it("may come with what Korean puts after it, where nothing is called just that", () => {
    const things = [button("저장"), button("보내기"), field("검색")];
    expect(call(things, "보내기를")).toEqual(["Button 보내기"]);
    expect(call(things, "저장 버튼을")).toEqual(["Button 저장"]);
    expect(call(things, "검색창을")).toEqual(["TextField 검색"]);
    expect(call(things, "버튼을")).toEqual([]);
    for (const said of ["Send를", "“Send”를", "Send 버튼을"])
      expect(call([button("Send")], said), said).toEqual(["Button Send"]);
    // A name's own last syllable stays its own.
    expect(call([button("마을"), button("마")], "마을")).toEqual(["Button 마을"]);
    expect(call(things, "을")).toEqual([]);
  });

  it("is a control's own when it ends in such a word, or in a count nobody says", () => {
    const things = [button("새 탭"), button("새"), button("장바구니 2"), button("Downloads (3)")];
    expect(call(things, "새 탭")).toEqual(["Button 새 탭"]);
    expect(call(things, "장바구니")).toEqual(["Button 장바구니 2"]);
    expect(call(things, "downloads")).toEqual(["Button Downloads (3)"]);
    expect(call([button("Track 1"), button("Track 2")], "Track 2")).toEqual(["Button Track 2"]);
  });

  it("may be only the kind, where there is one of it", () => {
    expect(call([field("Subject"), button("Send")], "the text field")).toEqual([
      "TextField Subject",
    ]);
    expect(call([field("제목"), field("받는 사람")], "입력란")).toEqual([]);
  });

  it("is its description, its hint or its tooltip where it has no title", () => {
    const things = [
      { role: "Button", description: "새 메시지" },
      { role: "TextField", placeholder: "검색", value: "" },
      { role: "Button", help: "사이드바 가리기" },
    ];
    expect(call(things, "새 메시지")).toEqual(["Button 새 메시지"]);
    expect(call(things, "검색")).toEqual(["TextField 검색"]);
    expect(call(things, "사이드바 가리기")).toEqual(["Button 사이드바 가리기"]);
  });
});

describe("what a window has to press", () => {
  it("goes by the words in it where it has no name, one of them or all", () => {
    const things = [
      button("", undefined, undefined, { title: undefined, of: [words("다음"), words("2/5")] }),
      row(["수현 김", "분기 보고서", "오전 9:12"]),
      row(["Ana", "분기 보고서 초안", "어제"]),
    ];
    expect(call(things, "다음")).toEqual(["Button 다음 · 2/5"]);
    expect(call(things, "수현 김")).toEqual(["Row 수현 김 · 분기 보고서 · 오전 9:12"]);
    expect(call(things, "분기 보고서")).toEqual(["Row 수현 김 · 분기 보고서 · 오전 9:12"]);
    expect(call(things, "Ana · 분기 보고서 초안 · 어제")).toEqual([
      "Row Ana · 분기 보고서 초안 · 어제",
    ]);
  });

  it("is a control before the row it is in, and the row before loose words", () => {
    const inRow = row(["초안"], { of: [button("삭제"), words("삭제")] });
    expect(call([inRow, words("삭제")], "삭제")).toEqual(["Button 삭제"]);
    expect(call([row(["받은 편지함"]), words("받은 편지함")], "받은 편지함")).toEqual([
      "Row 받은 편지함",
    ]);
    expect(call([words("더 보기")], "더 보기")).toEqual(["StaticText 더 보기"]);
  });

  it("is a field by the words beside it, on its left before above it", () => {
    const form = [
      words("받는 사람:", [120, 200, 80, 20]),
      field(undefined, [210, 200, 300, 22]),
      words("제목:", [160, 240, 40, 20]),
      field(undefined, [210, 240, 300, 22]),
      words("메모", [210, 280, 40, 16]),
      { role: "TextArea", value: "비밀 이야기", at: [210, 300, 300, 200] as const } as never,
      words("아주 멀리", [600, 700, 80, 20]),
    ];
    expect(call(form, "받는 사람")).toEqual(["TextField 받는 사람:"]);
    expect(call(form, "제목 칸")).toEqual(["TextField 제목:"]);
    expect(call(form, "메모")).toEqual(["TextArea 메모"]);
    // What a field holds is no name of it.
    expect(call(form, "비밀 이야기")).toEqual([]);
  });

  it("leaves out what is greyed out, and what would be clicked outside the window", () => {
    const things = [
      button("보내기", undefined, undefined, { enabled: false }),
      row(["화면 밖"], { at: [140, 4000, 300, 20] }),
      button("스크롤 아래", [140, 4100, 80, 20]),
    ];
    expect(call(things, "보내기")).toEqual([]);
    expect(call(things, "화면 밖")).toEqual([]);
    // One that is pressed as itself need not be in sight.
    expect(call(things, "스크롤 아래")).toEqual(["Button 스크롤 아래"]);
  });

  it("is only the sheet's while one is open", () => {
    const sheet: Thing = {
      role: "Sheet",
      of: [words("저장할까요?"), button("취소"), button("저장")],
    };
    expect(call([button("저장"), button("보내기"), sheet], "저장")).toEqual(["Button 저장"]);
    expect(call([button("저장"), button("보내기"), sheet], "보내기")).toEqual([]);
  });

  it("is the first of links nothing tells apart, and none of several buttons", () => {
    const link = (title: string): Thing => ({ role: "Link", title, actions: ["AXPress"] });
    expect(call([link("홈"), link("홈")], "홈")).toEqual(["Link 홈"]);
    expect(call([button("추가"), button("추가")], "추가")).toHaveLength(2);
    // The inner of two that hold each other is what a press reaches.
    const nested = { role: "Group", of: [{ ...button("열기"), of: [button("열기")] }] };
    expect(call([nested], "열기")).toEqual(["Button 열기"]);
  });
});

describe("several of one name", () => {
  const product = (name: string, more: Thing[] = []): Thing => ({
    role: "Group",
    of: [words(name), words("12,000원"), button("장바구니 담기"), ...more],
  });

  it("are told apart by the nearest words round each that are round no other", () => {
    const nodes = nodesOf(window("Shop", [product("에어루프 프로"), product("에어루프 미니")]));
    const found = called(thingsIn(nodes), "장바구니 담기");
    expect(found.map((thing) => apart(thing, found, nodes))).toEqual([
      "에어루프 프로",
      "에어루프 미니",
    ]);
    const same = nodesOf(window("Shop", [button("추가"), button("추가")]));
    const both = called(thingsIn(same), "추가");
    expect(both.map((thing) => apart(thing, both, same))).toEqual([undefined, undefined]);
  });
});

describe("the lines the decision model picks from", () => {
  it("say a control's role, state and name, what it is set to, and never what a field holds", () => {
    expect(
      lines([
        button("보내기"),
        { role: "CheckBox", title: "완료 표시", checked: "on", value: "1" },
        { role: "CheckBox", title: "알림", checked: "off", value: "0" },
        { role: "RadioButton", title: "일반", checked: "on" },
        { role: "TextField", subrole: "SearchField", placeholder: "검색", value: "어제 찾은 말" },
        field("비밀번호", undefined, { value: "hunter2" }),
        { role: "PopUpButton", title: "정렬", value: "추천순" },
        { role: "PopUpButton", value: "서울" },
        row(["수현 김", "분기 보고서"], { selected: true }),
      ]),
    ).toEqual([
      "Button: 보내기",
      "CheckBox checked: 완료 표시",
      "CheckBox unchecked: 알림",
      "RadioButton selected: 일반",
      "SearchField: 검색",
      "TextField: 비밀번호",
      "PopUpButton: 정렬: 추천순",
      "PopUpButton: 서울",
      "Row selected: 수현 김 · 분기 보고서",
    ]);
  });

  it("tell two of a name apart by what stands round them, else by which one it is", () => {
    const product = (name: string): Thing => ({
      role: "Group",
      of: [words(name), button("장바구니 담기")],
    });
    expect(lines([product("에어루프 프로"), product("에어루프 미니")])).toEqual([
      "Button: 장바구니 담기 (에어루프 프로)",
      "Button: 장바구니 담기 (에어루프 미니)",
    ]);
    expect(lines([button("추가"), button("추가")])).toEqual([
      "Button: 추가 (1)",
      "Button: 추가 (2)",
    ]);
  });

  it("are one line each, 200 characters at most, whatever a page calls its button", () => {
    const [long] = lines([button("여러\n줄 ".repeat(100))]);
    expect([...(long ?? "")].length).toBeLessThanOrEqual(200);
    expect(long).not.toMatch(/\n/);
  });

  it("go with the app, its window and what an open sheet asks", () => {
    const mail = window("받은 편지함 — 28개", [button("답장")]);
    expect(aroundOf({ name: "Mail" }, nodesOf(mail))).toBe(
      "The app in front is Mail, its window “받은 편지함 — 28개”.",
    );
    const sheet: Thing = { role: "Sheet", of: [words("초안을 저장할까요?"), button("저장")] };
    expect(aroundOf({ name: "Mail" }, nodesOf(window("새 메시지", [sheet])))).toBe(
      "The app in front is Mail, a sheet over its window “새 메시지” asks: 초안을 저장할까요?",
    );
    expect(aroundOf(undefined, [])).toBe("The app in front is unknown, its window.");
    const talks = nodesOf(window("A".repeat(3000), []));
    expect([...aroundOf({ name: "Mail" }, talks)].length).toBeLessThanOrEqual(1000);
  });
});
