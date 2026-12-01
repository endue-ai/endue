import { describe, expect, it } from "vitest";
import { sampleSpaces } from "../../bridge/studio-spaces";
import { directoryRows } from "./space-directory";

describe("space directory", () => {
  const rows = sampleSpaces(0).map((r) => r.space);
  const find = (query = "", filter = "all", sort = "activity", pins: string[] = []) =>
    directoryRows(rows, query, filter, sort, pins, "en").map((s) => s.key);
  it("searches the name, description and goal with normalized text", () => {
    expect(find("  FIRST MAIL ")).toEqual(["launch"]);
    expect(find("books")).toEqual(["reading"]);
    const korean = { ...rows[0]!, name: "기획" };
    expect(directoryRows([korean], "기획".normalize("NFD"), "all", "name", [], "ko")).toEqual([korean]);
  });
  it("filters activity and attention, sorts and promotes locally pinned spaces", () => {
    expect(find("", "work")).toEqual(["launch"]);
    expect(find("", "attention")).toEqual(["launch"]);
    expect(find("", "archived")).toEqual([]);
    expect(find("", "all", "created")).toEqual(["launch", "reading"]);
    expect(find("", "all", "name", [rows[1]!.id])).toEqual(["reading","launch"]);
  });
});
