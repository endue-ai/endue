// What a program may put on the clipboard: never more than 1 MiB of base64 at once, and nothing
// when a kept screen is shown again after a reload.
import { describe, expect, it } from "vitest";
import { copied, withoutCopies } from "../ui/clipboard.js";
import { replayed } from "../ui/restore.js";

describe("a program's copy", () => {
  it("is refused past 1 MiB of base64", () => {
    expect(copied(`c;${btoa("hello")}`)).toBe("hello");
    expect(copied(`c;${"QUFB".repeat(300 * 1024)}`)).toBeNull();
  });

  it("is never made again when a kept screen is replayed", () => {
    const copy = `\u001b]52;c;${btoa("secret")}\u0007`;
    expect(withoutCopies(`before${copy}after\u001b]52;c;${btoa("x")}\u001b\\end`)).toBe(
      "beforeafterend",
    );
    const half = Math.floor(copy.length / 2);
    const tail = [
      { data: `ls${copy.slice(0, half)}`, encoding: "utf8" as const },
      { data: btoa(`${copy.slice(half)}done`), encoding: "base64" as const },
    ];
    expect(replayed(tail)).toBe("lsdone");
  });
});
