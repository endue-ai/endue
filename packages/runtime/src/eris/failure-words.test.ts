// Why a call failed, in the person's words (ADR 0923): the core's and the apps' errors are written
// for the agent that called, with what to do next; the person reads what went wrong, in the desk's
// language, and the error's own words stay for whoever looks closer.
import { describe, expect, it } from "vitest";
import { codeOf, failureOf, failureWords, ownWords } from "./failure-words";

/** The core's words when macOS has not asked about an app yet (`core_scripting.rs`). */
const NOT_ASKED =
  "macOS has not yet asked the person whether endue may use Google Chrome. Tell them in one line " +
  "why this request needs Google Chrome, then run desk.browser.tabs again with allow: true: macOS " +
  "then asks them, and the call waits for their answer.";

describe("a failure the desk knows", () => {
  it("reads macOS's answer for an app a script reaches, without the words meant for her", () => {
    expect(failureOf(NOT_ASKED)).toEqual({ kind: "notAsked", app: "Google Chrome" });
    expect(failureWords("ko", NOT_ASKED)).toBe("Google Chrome 사용 허락을 아직 받지 않았어요");
    expect(failureWords("en", NOT_ASKED)).toBe(
      "macOS has not asked you yet whether endue may use Google Chrome",
    );
    const refused =
      "The person has not allowed endue to use Mail. Tell them they can allow it in System " +
      "Settings > Privacy & Security > Automation > endue > Mail, and offer to open that page.";
    expect(failureOf(refused)).toEqual({ kind: "refused", app: "Mail" });
    expect(failureWords("ko", refused)).toContain("시스템 설정 › 개인정보 보호 및 보안 › 자동화");
    const closed =
      "Safari is not open, and reading it never opens it. Ask the person to open Safari, or open " +
      "it with endue.computer.open if they want you to, then ask again.";
    expect(failureWords("ko", closed)).toBe("Safari 앱이 열려 있지 않아요");
  });

  it("reads an act on the computer that went nowhere, after the method and the code", () => {
    const keys =
      "computer.input.keys: not_found: Claude has the keyboard now: nothing was sent; look again";
    expect(failureOf(keys)).toEqual({ kind: "keyboard", app: "Claude" });
    expect(failureWords("ko", keys)).toBe("Claude 앱이 키보드를 쓰고 있어서 보내지 않았어요");
    const other = "computer.input.type: not_found: another field has the keyboard now: look again";
    expect(failureOf(other)).toEqual({ kind: "keyboardOther" });
    const changed =
      "computer.input.keys: cancelled: the app or computer approval changed before input";
    expect(failureWords("ko", changed)).toBe(
      "기다리는 동안 앱이나 허락이 바뀌어서 보내지 않았어요",
    );
    expect(failureOf("computer.input.click: cancelled: computer use is stopped")?.kind).toBe(
      "computerStopped",
    );
    expect(failureOf("Everything is stopped: resume first, then ask again.")?.kind).toBe(
      "everythingStopped",
    );
    expect(
      failureOf("the person did not approve agent:eris's computer.input.keys of Google Chrome")
        ?.kind,
    ).toBe("notApproved");
  });

  it("has words in every language of the desk, naming the app where it has one", () => {
    for (const lang of ["en", "ko", "ja", "zh", "fr", "de"] as const) {
      const said = failureWords(lang, NOT_ASKED) ?? "";
      expect(said).toContain("Google Chrome");
      expect(said).not.toContain("{app}");
      expect(said).not.toContain("Tell them");
      expect(failureWords(lang, "x.y: timeout: no answer in 30 s")).not.toContain("timeout");
    }
  });
});

describe("a failure the desk does not know", () => {
  it("is told by its code when it leads with one a person can be told", () => {
    expect(codeOf('computer.input.keys: invalid_params: "[\\"cmd+t\\"]" is not a key chord')).toBe(
      "invalid_params",
    );
    expect(codeOf("endue.computer.keys: computer.input.keys: offline: no network")).toBe("offline");
    expect(codeOf("io_error: disk full")).toBeUndefined();
    expect(codeOf("Not signed in")).toBeUndefined();
    expect(failureWords("ko", "endue.mail.send: signed_out: sign in to Mail first")).toBe(
      "먼저 로그인해야 해요",
    );
  });

  it("is its own sentences as written, without ids, codes or words for the agent, a line or two at most", () => {
    expect(ownWords("x.read: io_error: disk full. Free some space, then try again.")).toBe(
      "disk full. Free some space, then try again.",
    );
    expect(ownWords("Not signed in")).toBe("Not signed in");
    expect(ownWords("Took 1.5 s; gave up.")).toBe("Took 1.5 s; gave up.");
    expect(ownWords("See endue.ai/help for more")).toBe("See endue.ai/help for more");
    expect(ownWords("Error: the file is locked.")).toBe("Error: the file is locked.");
    expect(ownWords("x.y: io_error: ")).toBeUndefined();
    // A message written for the person reads whole (endue AI's words).
    expect(ownWords("This week's usage is used up. It resets on Monday.")).toBe(
      "This week's usage is used up. It resets on Monday.",
    );
    // What follows for the agent is left out: the person, a command to run, an argument to pass.
    expect(
      ownWords("Chrome is busy. Tell them in one line why, then ask again. It frees up soon."),
    ).toBe("Chrome is busy.");
    expect(ownWords("No window. Run desk.windows.list again.")).toBe("No window.");
    expect(ownWords("Not found; call it with exact: true")).toBe("Not found;");
    expect(ownWords("Nothing came back. The person may have closed it.")).toBe(
      "Nothing came back.",
    );
    // The first sentence alone is cut at 160; a later one that would pass 160 is left out.
    const long = ownWords(`${"a".repeat(300)}.`) ?? "";
    expect(long.length).toBe(160);
    expect(long.endsWith("…")).toBe(true);
    const first = `${"b".repeat(120)}.`;
    expect(ownWords(`${first} ${"c".repeat(37)}.`)).toBe(`${first} ${"c".repeat(37)}.`);
    expect(ownWords(`${first} ${"c".repeat(38)}.`)).toBe(first);
    // Korean words come through whole.
    expect(failureWords("ko", "연결이 끊겼어요. 다시 해 볼게요.")).toBe(
      "연결이 끊겼어요. 다시 해 볼게요.",
    );
  });

  it("is nothing for no message", () => {
    expect(failureWords("ko", undefined)).toBeUndefined();
    expect(failureWords("ko", "  ")).toBeUndefined();
  });
});
