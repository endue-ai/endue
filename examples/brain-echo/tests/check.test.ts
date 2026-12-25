import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkCall } from "../check.mjs";

/** The desk's own line that asks for the check (crates/desk-core/src/eris_lines.rs). */
function checkLine() {
  const file = new URL("../../../crates/desk-core/src/eris_lines.rs", import.meta.url);
  const [, line = ""] = /CHECK_LINE: &str = "(.*?)";/s.exec(readFileSync(file, "utf8")) ?? [];
  return line.replaceAll("\\\n", "").replaceAll("\\n", "\n");
}

const LINE = 'tool desk_work_run: {"command":"echo a >> b.txt"}';
const text = (part: string) => ({ type: "text", text: part });
const picture = { type: "image", mediaType: "image/png", data: "iVBORw==" };
const body = (before: object[], tools = ["desk_work_run", "desk_eris_check"]) => ({
  message: { role: "user", content: [...before, text(LINE)] },
  tools: tools.map((name) => ({ name })),
});

describe("brain-echo and the desk's check (Desk ADR 0671)", () => {
  it("checks the whole line as one part when the desk asks, and calls nothing twice", () => {
    expect(checkCall(body([picture, text(checkLine())]), LINE)).toEqual({
      name: "desk_eris_check",
      arguments: { parts: [{ part: LINE, state: "met" }] },
    });
    const long = checkCall(body([text(checkLine())]), "가".repeat(500));
    expect(long?.arguments.parts[0]?.part).toHaveLength(200);
  });

  it("answers any other turn as it does", () => {
    expect(checkCall(body([]), LINE)).toBeNull();
    expect(checkCall(body([text("[The desk: Files, Notes]")]), LINE)).toBeNull();
    expect(checkCall(body([text(checkLine())], ["desk_work_run"]), LINE)).toBeNull();
    // The person's own words ask for nothing of the kind.
    const said = { message: { role: "user", content: [text(checkLine())] }, tools: [] };
    expect(checkCall(said, checkLine())).toBeNull();
  });
});
