// What each of several steps means (ADR 0976), over windows that change while the steps go on: a control
// that comes late or never, one that moved or changed under her hand, a page longer than a look reads, and
// the decision model for what none is called: when it is asked, what it is told and what its answers do.
import { describe, expect, it } from "vitest";
import { type App, button, fakeDesk, field, type Loose, type Thing, window } from "./desk-fake";
import { StubError } from "./harness";

const app = (shown: Thing, more: Partial<App> = {}): App => ({
  pid: 11,
  name: "Shop",
  window: shown,
  ...more,
});
const many = (count: number, title = "상품"): Thing[] =>
  Array.from({ length: count }, (_, i) => button(`${title} ${i + 1}번`, [140, 140, 90, 20]));

describe("a step after another", () => {
  it("waits for what it needs, and goes on as soon as that is there", async () => {
    const pressed: string[] = [];
    const shown = window("Shop", [button("검색")]);
    const desk = fakeDesk([app(shown)]);
    const [search] = shown.of as [Thing];
    search.on = () =>
      desk.in(1500, () => shown.of?.push(button("첫 결과", undefined, () => pressed.push("첫"))));
    const from = desk.clock();
    const answer = await desk.steps([{ press: "검색" }, { press: "첫 결과" }]);
    expect(pressed).toEqual(["첫"]);
    expect(answer.stopped).toBeUndefined();
    const at = (desk.of("ax.perform").at(-1)?.at ?? 0) - from;
    expect(at).toBeGreaterThanOrEqual(1500);
    expect(at).toBeLessThan(1900);
  });

  it("gives up once nothing has moved for a while, and in time where something always does", async () => {
    const shown = window("Shop", [button("검색")]);
    const still = fakeDesk([app(shown)]);
    let from = still.clock();
    expect((await still.steps([{ press: "검색" }, { press: "없는 것" }])).stopped.at).toBe(2);
    // A second for the press that changed nothing, and two and a half for what never came.
    expect(still.clock() - from).toBeGreaterThan(3500);
    expect(still.clock() - from).toBeLessThan(4000);

    const clock: Thing = { role: "StaticText", value: "0" };
    const ticking = window("Shop", [button("검색"), clock]);
    const desk = fakeDesk([app(ticking)]);
    const tick = () => {
      clock.value = `${Number(clock.value) + 1}`;
      desk.in(100, tick);
    };
    desk.in(100, tick);
    from = desk.clock();
    expect((await desk.steps([{ press: "검색" }, { press: "없는 것" }])).stopped.at).toBe(2);
    // Six seconds for the step and two for the look at the end, beside the press.
    expect(desk.clock() - from).toBeLessThan(9000);
  });

  it("does not wait long for the first one: nothing was done that could open it", async () => {
    const desk = fakeDesk([app(window("Shop", [button("검색")]))]);
    const from = desk.clock();
    await desk.steps([{ press: "없는 것" }]);
    expect(desk.clock() - from).toBeLessThan(1100);
  });

  it("finds the next field in what was read, and reads anew once something moved", async () => {
    const shown = window("Form", [field("이름"), field("메일"), button("다음")]);
    const desk = fakeDesk([app(shown)]);
    const whole = () => desk.of("ax.tree").filter(({ params }) => params.nodes !== 1).length;
    await desk.steps([
      { write: "수현", in: "이름" },
      { write: "a@b.c", in: "메일" },
      { press: "다음" },
    ]);
    // Once for the three, and at the end until the window stood still.
    expect(whole()).toBeLessThanOrEqual(1 + 3);
    // What the field shows is told as it is now, not as it was read before.
    const answer = await desk.steps([{ write: "민준", in: "이름" }]);
    expect(answer.elements.join("\n")).toMatch(/filled 2.*이름/);
  });
});

/** A window in which `runs` happens every `ms`, by itself, as in a page that plays something. */
const running = (shown: Thing, ms: number, runs: () => void, more = {}) => {
  const desk = fakeDesk([app(shown)], more);
  const again = () => {
    runs();
    desk.in(ms, again);
  };
  desk.in(ms, again);
  return desk;
};

describe("a page on which a clock runs", () => {
  /** A film's page: the time runs on in its slider and beside it, and in no other place. */
  const film = (more = {}, every = 1000) => {
    const slider: Thing = { role: "Slider", title: "탐색 슬라이더", actions: ["AXIncrement"] };
    const clock: Thing = { role: "StaticText" };
    let at = 58;
    const tell = () => {
      at += 1;
      slider.value = `${Math.floor(at / 60)}분 ${at % 60}초/10분 3초`;
      clock.value = `${Math.floor(at / 60)}:${String(at % 60).padStart(2, "0")} / 10:03`;
    };
    tell();
    const shown = window("영상", [button("재생"), button("다음"), slider, clock, ...many(90)]);
    return { shown, desk: running(shown, every, tell, more) };
  };
  const unsure = { choose: () => ({ why: "unsure" }) };

  it("is asked about once, and waited for no longer than one that stands still", async () => {
    const { desk } = film(unsure);
    let from = desk.clock();
    expect((await desk.steps([{ press: "구독해 줘" }])).stopped.at).toBe(1);
    expect(desk.of("choose")).toHaveLength(1);
    expect(desk.clock() - from).toBeLessThan(1800);

    from = desk.clock();
    expect((await desk.steps([{ press: "다음" }, { press: "구독해 줘" }])).stopped.at).toBe(2);
    expect(desk.of("choose")).toHaveLength(2);
    expect(desk.clock() - from).toBeLessThan(4500);
  });

  it("is shown as soon as the steps are done, however fast it runs", async () => {
    const { desk } = film({}, 40);
    const from = desk.clock();
    expect((await desk.steps([{ press: "재생" }])).stopped).toBeUndefined();
    expect(desk.clock() - from).toBeLessThan(1200);
  });

  it("is asked about again once it has something else on it", async () => {
    const pressed: string[] = [];
    const { shown, desk } = film({
      choose: ({ controls }: Loose) => {
        const at = controls.indexOf("Button: 구독");
        return at < 0 ? { why: "unsure" } : { chosen: at };
      },
    });
    desk.in(2500, () => shown.of?.push(button("구독", undefined, () => pressed.push("구독"))));
    const answer = await desk.steps([{ press: "다음" }, { press: "채널 구독해 줘" }]);
    expect(answer.stopped).toBeUndefined();
    expect(pressed).toEqual(["구독"]);
    expect(desk.of("choose")).toHaveLength(2);
  });
});

describe("numbers in a window", () => {
  it("count where the step says one: other days came into the same places", async () => {
    const pressed: string[] = [];
    const days = Array.from({ length: 7 }, (_, i) => button(`${i + 1}일`));
    const shown = window("달력", [button("다음 주"), ...days]);
    (shown.of?.[0] as Thing).on = () => {
      shown.title = "달력, 다음 주";
      desk.in(900, () => {
        for (const [i, day] of days.entries()) {
          day.title = `${i + 8}일`;
          day.on = () => pressed.push(day.title as string);
        }
      });
    };
    const desk = fakeDesk([app(shown)], {
      choose: ({ controls }) => {
        const at = controls.indexOf("Button: 14일");
        return at < 0 ? { why: "unsure" } : { chosen: at };
      },
    });
    const answer = await desk.steps([{ press: "다음 주" }, { press: "14일 월요일" }]);
    expect(answer.stopped).toBeUndefined();
    expect(pressed).toEqual(["14일"]);
    expect(desk.of("choose")).toHaveLength(2);
  });

  it("that say how far something has got are waited for, and not asked about again", async () => {
    for (const shows of [
      (far: number): Thing => ({ role: "StaticText", value: `내보내는 중 ${far}%` }),
      (far: number): Thing => ({ role: "ProgressIndicator", value: `${far / 100}` }),
    ]) {
      const pressed: string[] = [];
      const shown = window("내보내기", [button("내보내기"), shows(0)]);
      let far = 0;
      const desk = running(
        shown,
        200,
        () => {
          far += 10;
          if (far <= 100) (shown.of as Thing[])[1] = shows(far);
          if (far === 100)
            shown.of?.push(button("파일 열기", undefined, () => pressed.push("열기")));
        },
        { choose: () => ({ why: "unsure" }) },
      );
      const answer = await desk.steps([{ press: "내보내기" }, { press: "파일 열기" }]);
      expect(answer.stopped).toBeUndefined();
      expect(pressed).toEqual(["열기"]);
      expect(desk.of("choose").length).toBeLessThanOrEqual(1);
    }
  });
});

describe("a control that is not where it was", () => {
  it("is looked for again, once, when the core finds another in its place", async () => {
    const pressed: string[] = [];
    const save = button("저장", undefined, () => pressed.push("저장"));
    const shown = window("Doc", [save]);
    let refused = 0;
    const desk = fakeDesk([app(shown)], {
      refuse: () => {
        if (refused++) return undefined;
        shown.of = [button("새 이름"), save];
        return new StubError("not_found", "another control is there now");
      },
    });
    const answer = await desk.steps([{ press: "저장" }]);
    expect(pressed).toEqual(["저장"]);
    expect(answer.stopped).toBeUndefined();

    const always = fakeDesk([app(window("Doc", [button("저장")]))], {
      refuse: () => new StubError("not_found", "another control is there now"),
    });
    await expect(always.steps([{ press: "저장" }])).rejects.toThrow(/another control/);
    expect(always.acts()).toHaveLength(2);
  });

  it("is found past what a look reads", async () => {
    const pressed: string[] = [];
    const far = button("맨 끝", [140, 640, 90, 20], () => pressed.push("끝"));
    const desk = fakeDesk([app(window("Long", [...many(400), far]))]);
    const answer = await desk.steps([{ press: "맨 끝" }]);
    expect(pressed).toEqual(["끝"]);
    expect(desk.of("ax.tree").map(({ params }) => params.nodes)).toContain(1500);
    // What is answered is what a look tells, and no longer.
    expect(answer.truncated).toBe(true);
    expect(answer.elements.length).toBeLessThanOrEqual(300);
  });
});

describe("the decision model", () => {
  const things = () => [
    button("보내기"),
    button("취소"),
    field("제목", undefined, { value: "비밀" }),
  ];

  it("picks the control a step means where none is called that", async () => {
    const pressed: string[] = [];
    const [send, cancel, title] = things() as [Thing, Thing, Thing];
    const shown = window("새 메시지", [send, cancel, title]);
    send.on = () => {
      pressed.push("보내기");
      shown.title = "보냄";
    };
    const desk = fakeDesk([app(shown)], { choose: () => ({ chosen: 0 }) });
    const answer = await desk.steps([{ press: "메일 전송" }, { write: "x", in: "주제" }]);
    expect(pressed).toEqual(["보내기"]);
    expect(answer.stopped).toBeUndefined();
    expect(answer.done[0]).toMatch(/^1 pressed Button “보내기”/);
    expect(title.value).toBe("x");
    const [first, second] = desk.of("choose").map(({ params }) => params);
    expect(first).toMatchObject({
      step: "메일 전송",
      around: "The app in front is Shop, its window “새 메시지”.",
      controls: ["Button: 보내기", "Button: 취소", "TextField: 제목"],
      invocationId: "i1",
    });
    // Only a field is written in, and what one holds is never told.
    expect(second.controls).toEqual(["TextField: 제목"]);
    expect(JSON.stringify(desk.of("choose"))).not.toMatch(/비밀/);
  });

  it("is not asked where a control has just that name, nor for one a number means", async () => {
    let asked = 0;
    const desk = fakeDesk([app(window("새 메시지", things()))], {
      choose: () => {
        asked += 1;
        return { chosen: 1 };
      },
    });
    await desk.steps([{ press: "보내기" }, { press: "취소 버튼" }]);
    const n = Number(/^(\d+) Button/m.exec((await desk.tool("look", {})).elements.join("\n"))?.[1]);
    await desk.steps([{ n }]);
    expect(asked).toBe(0);
  });

  it("is asked once for a window as it is, and again when it changed", async () => {
    const shown = window("새 메시지", things());
    const answers: object[] = [{ why: "unsure" }, { chosen: 3 }];
    const pressed: string[] = [];
    const desk = fakeDesk([app(shown)], { choose: () => answers.shift() ?? { why: "late" } });
    (shown.of?.[1] as Thing).on = () => {
      shown.title = "버릴까요?";
      desk.in(1500, () =>
        shown.of?.push(button("초안 버리기", undefined, () => pressed.push("버리기"))),
      );
    };
    const answer = await desk.steps([{ press: "취소" }, { press: "그냥 지워 줘" }]);
    expect(pressed).toEqual(["버리기"]);
    expect(answer.stopped).toBeUndefined();
    expect(desk.of("choose")).toHaveLength(2);
    expect((await desk.steps([{ press: "아무거나" }])).stopped.why).toMatch(/No control/);
  });

  it("is asked no more once the desk does not ask it, and never breaks a step", async () => {
    const shown = window("새 메시지", things());
    const off = fakeDesk([app(shown)], { choose: () => ({ why: "off" }) });
    off.in(300, () => {
      shown.title = "새 메시지 2";
    });
    await off.steps([{ press: "하나" }]);
    expect(off.of("choose")).toHaveLength(1);
    const failing = fakeDesk([app(window("새 메시지", things()))], {
      choose: () => {
        throw new StubError("permission_denied", "only the computer app asks");
      },
    });
    const answer = await failing.steps([{ press: "하나" }]);
    expect(answer.stopped).toEqual({ at: 1, why: "No control here is called “하나”." });
  });

  it("does not guess right after a step that changed nothing, until something does", async () => {
    const shown = window("새 메시지", things());
    const desk = fakeDesk([app(shown)], { choose: () => ({ chosen: 0 }) });
    // The first press did nothing the desk saw: what follows may be meant for what never came.
    const answer = await desk.steps([{ press: "취소" }, { press: "확인" }]);
    expect(answer.stopped).toEqual({ at: 2, why: "No control here is called “확인”." });
    expect(desk.of("choose")).toHaveLength(0);
    // It came late: the window is another now.
    (shown.of?.[1] as Thing).on = () =>
      desk.in(1600, () => {
        shown.title = "버릴까요?";
      });
    await desk.steps([{ press: "취소" }, { press: "확인" }]);
    expect(desk.of("choose")).toHaveLength(1);
    // A field that had the keys already shows no change either, and is no reason to doubt.
    await desk.steps([{ press: "제목" }, { press: "제목" }, { press: "확인" }]);
    expect(desk.of("choose")).toHaveLength(2);
  });

  it("is told no more than it takes: 480 controls and 200 characters of the step", async () => {
    const asked: Loose[] = [];
    const desk = fakeDesk([app(window("Long", many(700)))], {
      choose: (params) => {
        asked.push(params);
        return { why: "unsure" };
      },
    });
    await desk.steps([{ press: "가".repeat(200) }]);
    expect(asked[0].controls).toHaveLength(480);
    expect([...asked[0].step]).toHaveLength(200);
    // Nothing to choose from, nobody asked.
    const bare = fakeDesk([app(window("Empty", []))], { choose: () => ({ chosen: 0 }) });
    await bare.steps([{ press: "하나" }]);
    expect(bare.of("choose")).toHaveLength(0);
  });
});
