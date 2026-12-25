/** The files of a call's drafts (ADR 0951): their names, a sheet's text and an invitation's. */
import { describe, expect, it } from "vitest";
import { csvOf, draftFiles, fileName } from "./files";
import { type Invite, icsOf } from "./invite";

describe("a draft's file", () => {
  it.each([
    ["40석 견적서", "40석 견적서"],
    ["Q3/Q4: plan?", "Q3 Q4 plan"],
    ["../../etc/passwd", "etc passwd"],
    ["  ", "draft"],
    ["...", "draft"],
    ["줄\n바꿈\t탭", "줄 바꿈 탭"],
  ])("%j is named %j", (text, name) => expect(fileName(text)).toBe(name));

  it("has a name no longer than a mail shows, never cut inside a letter", () => {
    expect([...fileName("가".repeat(200))]).toHaveLength(60);
    expect(fileName("👩‍💻".repeat(100))).not.toContain("\uFFFD");
  });

  it("is kept in the call's own folder, the second of a name with a number", async () => {
    const written: Record<string, unknown>[] = [];
    const core = {
      call: (async (_: string, p: Record<string, unknown>) => written.push(p)) as never,
    };
    const files = draftFiles(core, new Date(2026, 0, 5, 9, 7, 3));
    expect(files.pathOf("견적서", "csv")).toBe("~/.desk/drafts/2026-01-05-090703/견적서.csv");
    expect(files.pathOf("견적서", "csv")).toBe("~/.desk/drafts/2026-01-05-090703/견적서 2.csv");
    expect(files.pathOf("견적서", "ics")).toBe("~/.desk/drafts/2026-01-05-090703/견적서.ics");
    await files.write("~/.desk/drafts/2026-01-05-090703/견적서.csv", "a");
    // The core makes only folders its scope covers, and nothing outside the drafts is in it.
    expect(written[0]).toMatchObject({
      createDirs: true,
      scope: {
        permission: "fs:write",
        paths: [
          "~/.desk/drafts/2026-01-05-090703/견적서.csv",
          "~/.desk/drafts/2026-01-05-090703",
          "~/.desk/drafts",
        ],
      },
    });
  });
});

describe("a sheet's text", () => {
  it("quotes what a CSV needs quoted", () => {
    expect(csvOf([["a", 'say "hi"', "1,400,000", "두\n줄"]])).toBe(
      '\uFEFFa,"say ""hi""","1,400,000","두\n줄"\r\n',
    );
  });

  it("holds no formula: a cell of the call's words runs nowhere", () => {
    expect(csvOf([["=HYPERLINK(1)", "@SUM", "+cmd", "-1,680,000", "+82 2", "-"]])).toBe(
      `\uFEFF'=HYPERLINK(1),'@SUM,'+cmd,"-1,680,000",+82 2,'-\r\n`,
    );
  });
});

describe("an invitation", () => {
  const invite: Invite = {
    uid: "u@endue",
    title: "Northwind 시범 도입 2차, 일정; 확인",
    start: Date.UTC(2026, 11, 29, 1),
    end: Date.UTC(2026, 11, 29, 1, 30),
    place: "본사 3층\n회의실",
    to: [{ name: 'Sarah "S" Kim', email: "sarah@northwind.example" }, { name: "Dev" }],
  };
  const text = icsOf(invite, Date.UTC(2026, 11, 24, 5, 24));
  const whole = text.replace(/\r\n /gu, "");

  it("says when in UTC, escapes its words and names only who has an address", () => {
    expect(whole).toContain("DTSTART:20261229T010000Z\r\nDTEND:20261229T013000Z\r\n");
    expect(whole).toContain("SUMMARY:Northwind 시범 도입 2차\\, 일정\\; 확인\r\n");
    expect(whole).toContain("LOCATION:본사 3층\\n회의실\r\n");
    expect(whole).toContain('ATTENDEE;CN="Sarah S Kim":mailto:sarah@northwind.example\r\n');
    expect(whole.match(/ATTENDEE/gu)).toHaveLength(1);
    // It is no request: that would name an organizer the desk does not know.
    expect(whole).toContain("METHOD:PUBLISH");
    expect(whole).not.toContain("ORGANIZER");
  });

  it("has no line over 75 bytes, and no letter cut in two", () => {
    const long = icsOf({ ...invite, title: "가".repeat(100) }, 0);
    const bytes = new TextEncoder();
    for (const line of long.split("\r\n"))
      expect(bytes.encode(line).length).toBeLessThanOrEqual(75);
    expect(long.replace(/\r\n /gu, "")).toContain("가".repeat(100));
  });
});
