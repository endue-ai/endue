// The files an app opened lately, offered in its window with no file (ADR 0809).
import { describe, expect, it } from "vitest";
import { folderOf, RECENT_HERE, recentHere } from "./files-recent";

const recent = [
  { path: "~/Documents/plan.docx", app: "endue.docs" },
  { path: "~/Documents/budget.xlsx", app: "endue.sheets" },
  { path: "/Volumes/USB/notes.odt", app: "endue.docs" },
];

describe("an app's recent files", () => {
  it("are the ones it opened, newest first, with their names and folders", () => {
    expect(recentHere(recent, "endue.docs")).toEqual([
      { path: "~/Documents/plan.docx", name: "plan.docx", folder: "~/Documents" },
      { path: "/Volumes/USB/notes.odt", name: "notes.odt", folder: "/Volumes/USB" },
    ]);
    expect(recentHere(recent, "endue.sheets").map((f) => f.name)).toEqual(["budget.xlsx"]);
  });

  it("are none for an agent, the desk or no caller", () => {
    expect(recentHere(recent, "agent:eris")).toEqual([]);
    expect(recentHere(recent, "desk")).toEqual([]);
    expect(recentHere(recent, undefined)).toEqual([]);
  });

  it("are at most a handful", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      path: `~/f${i}.docx`,
      app: "endue.docs",
    }));
    expect(recentHere(many, "endue.docs")).toHaveLength(RECENT_HERE);
  });

  it("name the folder as written, Windows paths too", () => {
    expect(folderOf("C:\\Users\\me\\a.docx")).toBe("C:\\Users\\me");
    expect(folderOf("a.docx")).toBe("a.docx");
  });
});
