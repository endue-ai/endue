// What a number of the last look stands for while the steps of one call change the window (ADR 0976): the
// thing it was given to, by its name and the words round it, and never what a deleted row left in its place.
import { describe, expect, it } from "vitest";
import { button, fakeDesk, type Loose, type Thing, window, words } from "./desk-fake";

/** A list whose rows each have a button that takes the row out, and the numbers a look gives them. */
function list(names: string[], label: string | undefined) {
  const gone: string[] = [];
  const row = (name: string): Thing => {
    const at = { title: label } as Partial<Thing>;
    const its: Thing = { role: "Group", of: [words(name)] };
    its.of?.push(
      button("", undefined, undefined, {
        ...at,
        on: () => {
          gone.push(name);
          shown.of = shown.of?.filter((other) => other !== its);
        },
      }),
    );
    return its;
  };
  const shown = window("초안", names.map(row));
  // Rows below move up, as in any list.
  const laid = () =>
    shown.of?.forEach((its, i) => {
      its.at = [140, 140 + i * 30, 300, 24];
      for (const [at, thing] of (its.of ?? []).entries())
        thing.at = [140 + at * 200, 140 + i * 30, 90, 20];
    });
  const desk = fakeDesk([{ pid: 11, name: "Mail", window: shown }], { laid });
  const numbers = async (): Promise<number[]> =>
    (await desk.tool("look", {})).elements
      .map((line: string) => Number(/^(\d+) Button/.exec(line)?.[1]))
      .filter(Boolean);
  return { desk, shown, gone, numbers, row };
}

describe("a number of the last look", () => {
  it("stands for the row it was given to, after a step before took another row out", async () => {
    // The buttons of a list say the same, or nothing at all.
    for (const label of ["삭제", undefined]) {
      const { desk, gone, numbers } = list(["하나", "둘", "셋", "넷"], label);
      const [, second, third] = await numbers();
      const answer = await desk.steps([{ n: second }, { n: third }]);
      expect(gone, `${label}`).toEqual(["둘", "셋"]);
      expect(answer.stopped).toBeUndefined();
    }
  });

  it("goes by the words round it when the list moved by itself since", async () => {
    const { desk, shown, gone, numbers, row } = list(["하나", "둘"], "삭제");
    const [first] = await numbers();
    shown.of?.unshift(row("새 편지"));
    await desk.steps([{ n: first }]);
    expect(gone).toEqual(["하나"]);
  });

  it("is no other thing's once its own is gone, and nothing is sent", async () => {
    const { desk, shown, gone, numbers } = list(["하나", "둘"], "삭제");
    const [first] = await numbers();
    shown.of?.shift();
    const answer = await desk.steps([{ n: first }]);
    expect(gone).toEqual([]);
    expect(answer.stopped).toEqual({
      at: 1,
      why: "What that number stood for, “삭제”, cannot be told here any more.",
    });
    // The new numbers come with the answer, and the old ones lead nowhere.
    expect(answer.elements.join("\n")).toMatch(/\d+ Button/);
    await expect(desk.steps([{ n: first }])).rejects.toThrow(/Look again/);
  });

  it("is not guessed where nothing tells several apart once something moved", async () => {
    const hits: string[] = [];
    const add = (name: string) => button("추가", undefined, () => hits.push(name));
    const shown = window("Tools", [
      add("a"),
      add("b"),
      button("접기", undefined, () => {
        shown.title = "접힘";
      }),
    ]);
    const desk = fakeDesk([{ pid: 11, name: "Tools", window: shown }]);
    const looked: Loose = await desk.tool("look", {});
    const [, second] = looked.elements
      .map((line: string) => Number(/^(\d+) /.exec(line)?.[1]))
      .filter(Boolean);
    // Where nothing was done yet its place tells it.
    const answer = await desk.steps([{ n: second }, { press: "접기" }, { n: second }]);
    expect(hits).toEqual(["b"]);
    expect(answer.stopped).toEqual({
      at: 3,
      why: "2 things here are called “추가”: say which by its number n.",
    });
  });

  it("goes by its name alone where nothing else had it", async () => {
    const hits: string[] = [];
    const save = button("저장", undefined, () => hits.push("저장"));
    const shown = window("Doc", [button("닫기"), save]);
    const desk = fakeDesk([{ pid: 11, name: "Doc", window: shown }]);
    const looked: Loose = await desk.tool("look", {});
    const n = Number(/^(\d+) Button.*저장$/m.exec(looked.elements.join("\n"))?.[1]);
    shown.of = [words("알림"), button("새 창"), button("닫기"), save];
    await desk.steps([{ n }]);
    expect(hits).toEqual(["저장"]);
  });

  it("is of the app she looked at, behind the person's or not", async () => {
    const hits: string[] = [];
    const desk = fakeDesk([
      { pid: 22, name: "Notes", window: window("메모", [button("공유")]) },
      {
        pid: 11,
        name: "Mail",
        window: window("Mail", [button("답장", undefined, () => hits.push("답장"))]),
      },
    ]);
    const looked: Loose = await desk.tool("look", { app: "Mail" });
    const n = Number(/^(\d+) Button/m.exec(looked.elements.join("\n"))?.[1]);
    const answer = await desk.steps([{ n }]);
    expect(hits).toEqual(["답장"]);
    expect(answer.app).toMatchObject({ name: "Mail" });
    // In another app it stands for nothing.
    const again: Loose = await desk.tool("look", { app: "Mail" });
    const other = Number(/^(\d+) Button/m.exec(again.elements.join("\n"))?.[1]);
    expect((await desk.steps([{ n: other }], "Notes")).stopped.why).toMatch(/cannot be told/);
  });
});
