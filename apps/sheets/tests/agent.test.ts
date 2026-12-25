// What Eris reads through Sheets (ADR 0088): a range of the spreadsheet on screen as cell text, the
// sheets it holds, its formulas when asked, and a sentence when there is none to read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { rangeOf } from "../ui/agent.js";
import { disk, file, mount } from "./harness";

const A = file("~/Documents/cities.csv");
const csv = new TextEncoder().encode("city,people\nSeoul,9.4\nBusan,3.3\nDaegu,2.4\n");

describe("endue.sheets.read", () => {
  it("reads the filled part, a range, and says when the sheet goes on", async () => {
    const { host } = await mount({ handlers: disk({ [A.path]: csv }) });
    await expect(host.command("endue.sheets.read")).rejects.toThrow(/No spreadsheet is open/);
    await host.command("desk.files.visit", A);
    const all = (await host.command("endue.sheets.read")) as Record<string, unknown>;
    expect(all).toMatchObject({
      path: A.path,
      range: "A1:B4",
      values: [
        ["city", "people"],
        ["Seoul", "9.4"],
        ["Busan", "3.3"],
        ["Daegu", "2.4"],
      ],
      more: false,
      unsaved: false,
    });
    expect(all.sheets).toEqual([{ name: expect.any(String), rows: 4, cols: 2 }]);
    const part = await host.command("endue.sheets.read", { range: "A2:A3" });
    expect(part).toMatchObject({ range: "A2:A3", values: [["Seoul"], ["Busan"]], more: false });
    const past = await host.command("endue.sheets.read", { range: "B3:F9" });
    expect(past).toMatchObject({ range: "B3:B4", values: [["3.3"], ["2.4"]], more: false });
    await expect(host.command("endue.sheets.read", { sheet: "Nope" })).rejects.toThrow(
      /Nope is not a sheet/,
    );
  });

  it("reads A1 ranges, either way round, and refuses what is not one", () => {
    expect(rangeOf("B2:A1")).toEqual({ r0: 0, c0: 0, r1: 1, c1: 1 });
    expect(rangeOf("AA10")).toEqual({ r0: 9, c0: 26, r1: 9, c1: 26 });
    expect(() => rangeOf("row 3")).toThrow(/not a range/);
  });

  it("applies a complete range edit in the buffer and refuses an invalid range atomically", async () => {
    const { host, params } = await mount({ handlers: disk({ [A.path]: csv }) });
    await host.command("desk.files.visit", A);
    await expect(
      host.command("endue.sheets.edit", { range: "A2:C2", values: [["One", "2", "unsupported"]] }),
    ).rejects.toThrow(/cell|range|format/i);
    expect(await host.command("endue.sheets.read", { range: "A2:B2" })).toMatchObject({
      values: [["Seoul", "9.4"]],
      unsaved: false,
    });
    await host.command("endue.sheets.edit", { range: "A2:B2", values: [["Example, City", "20"]] });
    expect(await host.command("endue.sheets.read", { range: "A2:B2" })).toMatchObject({
      values: [["Example, City", "20"]],
      unsaved: true,
    });
    expect(params("fs.write")).toEqual([]);
  });

  it("fills a sheet that began blank, only while its file is the one on screen (ADR 0951)", async () => {
    const B = file("~/.desk/drafts/quote.csv");
    const blank = new TextEncoder().encode(`\uFEFF항목,수량,금액\r\n${",,\r\n".repeat(5)}`);
    const { host } = await mount({ handlers: disk({ [A.path]: csv, [B.path]: blank }) });
    await host.command("desk.files.visit", B);
    const set = (range: string, text: string) =>
      host.command("endue.sheets.edit", { path: B.path, range, values: [[text]] });
    await set("A2", "기본 요금제");
    await set("C3", "15,120,000");
    expect(await host.command("endue.sheets.read", { path: B.path })).toMatchObject({
      values: [
        ["항목", "수량", "금액"],
        ["기본 요금제", "", ""],
        ["", "", "15,120,000"],
        ...Array(3).fill(["", "", ""]),
      ],
      more: false,
      unsaved: true,
    });
    await host.command("desk.files.visit", A);
    await expect(set("A3", "합계")).rejects.toThrow(/not the file on screen/);
    expect(await host.command("endue.sheets.read", { range: "A1:B4" })).toMatchObject({
      path: A.path,
      unsaved: false,
    });
  });

  it("is offered to agents as a read", () => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, "../app.json"), "utf8"),
    ) as AppManifest;
    const read = manifest.contributes?.commands?.find((c) => c.id === "endue.sheets.read");
    expect(read).toMatchObject({
      agent: true,
      readOnly: true,
      args: { additionalProperties: false },
    });
  });
});
