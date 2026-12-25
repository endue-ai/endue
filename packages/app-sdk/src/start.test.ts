// @vitest-environment jsdom
// A window with no file open offers the files its app opened lately (ADR 0809).
import { describe, expect, it } from "vitest";
import { filesHere, offerStart, startHere } from "./start";

const files = [
  { path: "~/Documents/plan.docx", name: "plan.docx", folder: "~/Documents" },
  { path: "~/Desktop/notes.odt", name: "notes.odt", folder: "~/Desktop" },
];

function desk(answer: unknown, opens = true) {
  const ran: Array<[string, unknown]> = [];
  return {
    ran,
    commands: {
      run: async <T>(name: string, args?: Record<string, unknown>) => {
        ran.push([name, args]);
        if (name === "desk.files.recent-here") {
          if (answer instanceof Error) throw answer;
          return answer as T;
        }
        if (!opens) throw new Error("gone");
        return undefined as T;
      },
    },
  };
}

const words = () => ({ recent: "Recent documents", hints: ["Drop a file", "Ask Eris"] });

describe("an empty window's start", () => {
  it("lists the files the desk offers and opens one on a press", async () => {
    const into = document.createElement("div");
    const { commands, ran } = desk({ files });
    const start = startHere(into, commands, words);
    await start.refresh();
    const rows = [...into.querySelectorAll<HTMLButtonElement>(".desk-start-file")];
    expect(rows.map((r) => r.textContent)).toEqual(["plan.docx~/Documents", "notes.odt~/Desktop"]);
    expect(into.querySelector(".desk-start-title")?.textContent).toBe("Recent documents");
    rows[1]?.click();
    expect(ran.at(-1)).toEqual(["desk.files.open", { path: "~/Desktop/notes.odt" }]);
  });

  it("says only how else to begin when there is no file, and when the desk cannot say", async () => {
    for (const answer of [{ files: [] }, new Error("permission_denied"), { files: "x" }]) {
      const into = document.createElement("div");
      const start = startHere(into, desk(answer).commands, words);
      await start.refresh();
      expect(into.querySelector(".desk-start-list")).toBeNull();
      expect([...into.querySelectorAll(".desk-start-hint")].map((p) => p.textContent)).toEqual([
        "Drop a file",
        "Ask Eris",
      ]);
    }
  });

  it("tells the app a file that did not open, and keeps entries of the right shape only", async () => {
    const into = document.createElement("div");
    const failed: string[] = [];
    const { commands } = desk({ files: [...files, { path: 1 }] }, false);
    const start = startHere(into, commands, words, (path) => failed.push(path));
    await start.refresh();
    expect(start.files()).toHaveLength(2);
    into.querySelector<HTMLButtonElement>(".desk-start-file")?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(failed).toEqual(["~/Documents/plan.docx"]);
    expect(await filesHere(desk({ files }).commands)).toEqual(files);
  });
});

describe("an app's empty section", () => {
  it("asks again when it shows, and speaks again when the language changes", async () => {
    const section = document.createElement("section");
    section.hidden = true;
    let listener: ((language: "en" | "ko") => void) | undefined;
    let word = "Recent documents";
    const { commands, ran } = desk({ files });
    const messages = {
      t: (id: string) => (id === "start.recent" ? word : id),
      onChange: (on: (language: "en" | "ko") => void) => {
        listener = on;
        return () => {};
      },
    };
    offerStart(section, { commands, messages }, { recent: "start.recent", hints: ["start.eris"] });
    await new Promise((r) => setTimeout(r, 0));
    expect(ran.filter(([name]) => name === "desk.files.recent-here")).toHaveLength(1);
    section.hidden = false;
    await new Promise((r) => setTimeout(r, 0));
    expect(ran.filter(([name]) => name === "desk.files.recent-here")).toHaveLength(2);
    word = "최근 문서";
    listener?.("ko");
    expect(section.querySelector(".desk-start-title")?.textContent).toBe("최근 문서");
    expect(section.querySelector(".desk-start-hint")?.textContent).toBe("start.eris");
    expect(offerStart(null, { commands, messages }, { recent: "x", hints: [] })).toBeUndefined();
  });
});
