// Whether what several steps did stands as it is (ADR 0991), which the desk goes by to say the words she
// gave with them: what a window asks, what it tells of trouble or of something still going on in each
// language, what was there before, and the shapes of windows and outcomes that leave it in doubt.
import { describe, expect, it } from "vitest";
import { troubled, watching } from "../ui/settled.js";
import {
  type App,
  button,
  fakeDesk,
  field,
  type Loose,
  nodesOf,
  type Thing,
  window,
  words,
} from "./desk-fake";
import { StubError } from "./harness";

describe("words that tell of trouble", () => {
  it("are known in each of the desk's languages", () => {
    for (const text of [
      "Error: the file couldn’t be saved.",
      "Your password is incorrect.",
      "FAILED TO SEND",
      "This page isn’t available",
      "Card declined. Please try another one.",
      "Title is required",
      "No results for “aerloop”",
      "Uploading 3 of 12…",
      "비밀번호가 맞지 않습니다.",
      "저장하지 못했어요",
      "파일을 찾을 수 없습니다",
      "제목을 입력해 주세요",
      "필수 항목이에요",
      "보내는 중…",
      "변경 사항이 저장되지 않음",
      "パスワードが正しくありません",
      "接続できませんでした",
      "もう一度お試しください",
      "アップロード中",
      "密码错误",
      "找不到该页面",
      "請重試",
      "正在上传",
      "Le mot de passe n’est pas valide",
      "Une erreur s’est produite",
      "Veuillez réessayer",
      "Die Datei konnte nicht gespeichert werden",
      "Ungültige Adresse",
      "Wird gesendet…",
      "정말 삭제하시겠습니까?",
      "削除しますか？",
      "Delete “Notes”?",
      "로그인이 필요한 서비스입니다.",
    ])
      expect(troubled(text), text).toBe(true);
  });

  it("are no part of plain ones, nor of a word that only begins so", () => {
    for (const text of [
      "",
      "  … — 12:30",
      "Sent",
      "Saved just now",
      "Notes",
      "3 notifications",
      "You can take a break",
      "Notre équipe",
      "Passwort",
      "Message envoyé",
      "Gespeichert",
      "보냈어요",
      "저장됨",
      "읽지 않은 메일 12개",
      "안녕하세요",
      "유효기간 2027. 3. 1.",
      "괜찮아요",
      "保存しました",
      "已发送",
      "👍",
    ])
      expect(troubled(text), text).toBe(false);
  });

  it("are found however their letters are put together", () => {
    // A name of a file comes from a Mac in parts of letters.
    expect(troubled("저장 실패".normalize("NFD"))).toBe(true);
    expect(troubled("ÉCHEC DE L’ENVOI".normalize("NFD"))).toBe(true);
  });
});

/** Whether what steps did stands that turned a window with `before` in it into one with `after`. */
function stands(before: Thing[] | undefined, after: Thing[], title = "문서") {
  const watch = watching();
  if (before) watch.saw(nodesOf(window(title, before)), false);
  const left = nodesOf(window(title, after));
  watch.saw(left, true);
  return watch.settled(left);
}
const SAVE = button("저장");

describe("a window that was left", () => {
  it("stands where it says nothing of trouble", () => {
    expect(stands([SAVE], [SAVE])).toBe(true);
    expect(stands([SAVE], [SAVE, words("저장됨")])).toBe(true);
    expect(stands(undefined, [SAVE])).toBe(true);
  });

  it("does not where it asks something, whatever it was before", () => {
    const sheet: Thing = { role: "Sheet", of: [button("덮어쓰기"), button("취소")] };
    const onPage = (subrole: string): Thing => ({ role: "Group", subrole, of: [button("확인")] });
    for (const asks of [sheet, onPage("ApplicationDialog"), onPage("ApplicationAlert")]) {
      expect(stands([SAVE], [SAVE, asks]), asks.subrole).toBe(false);
      expect(stands([SAVE, asks], [SAVE, asks]), asks.subrole).toBe(false);
    }
    const watch = watching();
    const dialog = nodesOf({ ...window("알림", [button("확인")]), subrole: "Dialog" });
    watch.saw(dialog, true);
    expect(watch.settled(dialog)).toBe(false);
  });

  it("does not where a menu, a popover or a bar of progress came, and does where one was there", () => {
    for (const role of ["Popover", "Menu", "ProgressIndicator", "BusyIndicator"]) {
      const open: Thing = { role, of: [button("삭제")] };
      expect(stands([SAVE], [SAVE, open]), role).toBe(false);
      expect(stands([SAVE, open], [SAVE, open]), role).toBe(true);
      expect(stands([SAVE, open], [SAVE]), role).toBe(true);
      // Nothing was read before the first act: it may have opened just now.
      expect(stands(undefined, [SAVE, open]), role).toBe(false);
    }
  });

  it("does not where an act brought a message, seen or gone again", () => {
    const wrong = words("비밀번호가 맞지 않습니다.");
    expect(stands([SAVE], [SAVE, wrong])).toBe(false);
    expect(stands([SAVE, wrong], [SAVE, wrong])).toBe(true);
    const watch = watching();
    const [plain, told] = [nodesOf(window("문서", [SAVE])), nodesOf(window("문서", [SAVE, wrong]))];
    watch.saw(plain, false);
    watch.saw(told, true);
    watch.saw(plain, true);
    expect(watch.settled(plain)).toBe(false);
  });

  it("goes by what the window itself says, not by its buttons, lists and fields", () => {
    const mails: Thing = { role: "Row", of: [words("결제 실패 안내"), words("어제")] };
    const named = [
      button("다시 시도"),
      mails,
      field("오류 번호"),
      { role: "Link", title: "Error" },
    ];
    expect(stands([SAVE], [SAVE, ...named])).toBe(true);
  });

  it("goes by its name alone where it is another page, there to be read", () => {
    const page = (many: number) =>
      Array.from({ length: many }, (_, i) => words(`실패 이야기 ${i}`, [140, 140 + i * 5, 200, 5]));
    expect(stands([SAVE], page(13), "문서")).toBe(true);
    expect(stands([SAVE], page(12), "문서")).toBe(false);
    // One message said at every field is one.
    const all = Array.from({ length: 20 }, () => words("필수 항목"));
    expect(stands([SAVE], [SAVE, ...all])).toBe(false);
    for (const [title, still] of [
      ["페이지를 찾을 수 없음", false],
      ["오늘의 기사", true],
    ] as const) {
      const watch = watching();
      watch.saw(nodesOf(window("홈", [SAVE])), false);
      const left = nodesOf(window(title, page(80)));
      watch.saw(left, true);
      expect(watch.settled(left), title).toBe(still);
    }
  });

  it("does not where nothing of it could be read", () => {
    const watch = watching();
    watch.saw([], true);
    expect(watch.settled([])).toBe(false);
  });
});

/** An app of one button, "저장", that does `on`. */
const app = (on: (shown: Thing) => void, more: Thing[] = []): App => {
  const shown = window("문서", [button("저장", undefined, () => on(shown)), ...more]);
  return { pid: 11, name: "Pages", window: shown };
};
const adds = (thing: Thing) => (shown: Thing) => shown.of?.push(thing);

describe("the answer of several steps", () => {
  it("says that what they did stands, before what the window holds", async () => {
    const answer = await fakeDesk([app(adds(words("저장됨")))]).steps([{ press: "저장" }]);
    expect(answer.settled).toBe(true);
    expect(JSON.stringify(answer)).toMatch(/"outcome":"changed","settled":true,.*"elements"/);
  });

  it("says nothing of it where a step changed nothing or could not be done", async () => {
    const still = await fakeDesk([app(() => {})]).steps([{ press: "저장" }]);
    expect([still.outcome, still.doubted, still.settled]).toEqual(["same", undefined, undefined]);
    // The one after it did change something, and the first is in doubt all the same.
    const title = field("제목");
    const both = [{ press: "저장" }, { write: "회의록", in: "제목" }];
    const later = await fakeDesk([app(() => {}, [title])]).steps(both);
    expect([later.outcome, title.value, later.settled]).toEqual(["changed", "회의록", undefined]);
    expect(later.doubted).toEqual([1]);
    const twice = [{ press: "저장" }, { press: "닫기" }];
    const ended = await fakeDesk([app(adds(words("저장됨")))]).steps(twice);
    expect([ended.stopped.at, ended.settled]).toEqual([2, undefined]);
  });

  it("says nothing of it where the window asks, tells of trouble or is busy", async () => {
    const sheet: Thing = { role: "Sheet", of: [words("바꿀까요?"), button("바꾸기")] };
    for (const thing of [sheet, words("저장하지 못했어요"), words("저장하는 중…")]) {
      const answer = await fakeDesk([app(adds(thing))]).steps([{ press: "저장" }]);
      expect([answer.outcome, answer.settled], thing.value).toEqual(["changed", undefined]);
    }
  });

  it("says nothing of it while the window does not come to rest", async () => {
    const bar = words("0%");
    let done = 0;
    const desk = fakeDesk([app(adds(bar))], {
      laid: () => {
        done += 1;
        bar.value = `${done}%`;
      },
    });
    const answer = await desk.steps([{ press: "저장" }]);
    expect([answer.outcome, answer.settled]).toEqual(["changed", undefined]);
  });

  it("says it of a page that came, and not of one that could not be opened", async () => {
    const browser = (page: Thing): App => ({
      pid: 31,
      name: "Safari",
      window: window("시작 페이지", [button("즐겨찾기")]),
      pages: () => page,
    });
    const open = [{ open: "https://www.korail.com/ticket" }];
    const came = window("승차권 예매", [button("로그인"), words("출발역")]);
    expect((await fakeDesk([browser(came)]).steps(open)).settled).toBe(true);
    const lost = window("www.korail.com", [words("사이트에 연결할 수 없음"), button("새로고침")]);
    expect((await fakeDesk([browser(lost)]).steps(open)).settled).toBeUndefined();
  });

  it("says nothing of it where the window could not be looked at", async () => {
    let reads = 0;
    const desk = fakeDesk([app(adds(words("저장됨")))], {
      laid: () => {
        reads += 1;
        // The press is over by then: only the look after it is left.
        if (desk?.of("ax.perform").length && reads > 6) throw new StubError("internal", "gone");
      },
    });
    const answer: Loose = await desk.steps([{ press: "저장" }]).catch((error) => error);
    expect(answer.settled).toBeUndefined();
  });
});
