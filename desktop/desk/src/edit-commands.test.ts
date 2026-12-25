import { describe, expect, it } from "vitest";
import { EDIT_COMMANDS, installEditCommands } from "./edit-commands";
import type { Lang } from "./words";

/** The commands as a desk that speaks `speaks.lang` has them. */
function desk() {
  const speaks = { lang: "en" as Lang };
  const defined = new Map<string, { title: () => string; run: () => Promise<void> }>();
  const sent: Array<[string, Record<string, unknown>]> = [];
  const off = installEditCommands(
    {
      define: (id, spec) => {
        defined.set(id, spec);
        return () => defined.delete(id);
      },
    },
    async (command, args) => {
      sent.push([command, args]);
    },
    () => speaks.lang,
  );
  const names = () => [...defined.values()].map((spec) => spec.title());
  return { speaks, defined, sent, off, names };
}

describe("desk.edit.*", () => {
  it("defines the Edit menu as desk commands that ask the shell to run them where the keys are", async () => {
    const { defined, sent, off } = desk();
    expect([...defined.keys()]).toEqual(EDIT_COMMANDS.map((c) => `desk.edit.${c.name}`));
    await defined.get("desk.edit.paste")?.run();
    await defined.get("desk.edit.select-all")?.run();
    expect(sent).toEqual([
      ["compositor_edit_command", { command: "paste" }],
      ["compositor_edit_command", { command: "select-all" }],
    ]);
    off();
    expect(defined.size).toBe(0);
  });

  it("names them in the desk's language, a later one too", () => {
    const { speaks, names } = desk();
    expect(names()).toEqual([
      "Copy",
      "Cut",
      "Paste",
      "Paste and match style",
      "Select all",
      "Undo typing",
      "Redo typing",
    ]);
    speaks.lang = "ko";
    expect(names()).toEqual([
      "복사하기",
      "오려두기",
      "붙여넣기",
      "붙여넣고 스타일 일치",
      "전체 선택",
      "입력 실행 취소",
      "입력 실행 복귀",
    ]);
  });
});
