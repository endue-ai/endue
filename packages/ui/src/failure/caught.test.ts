import { describe, expect, it } from "vitest";
import { caught, failureNotice, reported, worded } from "./caught";
import { failureKind } from "./kind";

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });
/** What `ctx.commands.run` rejects with (app-sdk). */
const answered = (name: string, code: string, message: string) =>
  coded(code, `${name}: ${code}: ${message}`);

describe("a failure another program told", () => {
  it("its sentence says why, and its log goes behind Details", () => {
    expect(reported("The mailbox is full.", "The mail was not sent")).toEqual({
      title: "The mail was not sent",
      cause: "The mailbox is full.",
    });
    expect(reported("読み込めませんでした。")).toEqual({ text: "読み込めませんでした。" });
    for (const log of [
      "connect ECONNREFUSED 127.0.0.1:2375",
      "fatal: not a git repository",
      "Error response from daemon: No such container: web",
      "TypeError: x is undefined",
      "x.map is not a function",
      "Cannot read properties of undefined (reading 'id')",
      '{"error":"invalid_grant"}',
      "<html><body>502</body></html>",
      "invalid_grant",
    ])
      expect(reported(log, "The mail was not sent"), log).toEqual({
        title: "The mail was not sent",
        error: log,
      });
  });
});

describe("a caught error", () => {
  it("of the bridge, the system or the page's own code says why by its kind", () => {
    for (const error of [
      coded("not_found", "fs.read: not_found: a.md"),
      new Error("write ENOSPC: no space left on device"),
      new TypeError("x is undefined"),
      Object.assign(new Error("The operation was aborted."), { name: "AbortError" }),
      undefined,
    ]) {
      expect(caught(error, "The note was not saved")).toEqual({
        title: "The note was not saved",
        error,
      });
      expect(caught(error)).toEqual({ error });
    }
  });

  it("that the page made for the person is said as it is", () => {
    const error = new Error("Choose a folder first.");
    expect(caught(error)).toEqual({ text: "Choose a folder first." });
    expect(caught(error, "The note was not saved")).toEqual({
      title: "The note was not saved",
      cause: "Choose a folder first.",
    });
  });

  it("of another app's command has that app's words, without the command's name", () => {
    const said = "Sign in to the mail account again.";
    for (const text of [said, `mail.send: ${said}`])
      expect(caught(answered("mail.send", "failed", text), "The mail was not sent")).toEqual({
        title: "The mail was not sent",
        cause: said,
      });
    const log = "request timed out";
    expect(caught(answered("mail.send", "failed", log))).toEqual({ error: log });
  });

  it("of a command no app answers says that its app is missing", () => {
    const error = answered("mail.send", "unknown_command", "no handler");
    expect(caught(error, "The mail was not sent")).toEqual({
      title: "The mail was not sent",
      error,
    });
    expect(failureKind(error)).toBe("noApp");
  });
});

describe("an error to throw on", () => {
  const cause = coded("not_found", "fs.read: not_found: a.md");

  it("reads what happened, then why, and keeps the one it was made of", () => {
    const error = worded("a.md could not be read", cause, "en");
    expect(error.message).toBe(
      "a.md could not be read. It is not there. It may have been moved or removed.",
    );
    expect(error.cause).toBe(cause);
    expect(failureKind(error)).toBe("notFound");
    expect(caught(error)).toEqual({ title: "a.md could not be read", error: cause });
    expect(caught(error, "The notes were not opened")).toEqual({
      title: "The notes were not opened",
      error: cause,
    });
    expect(worded("a.md를 읽지 못했습니다", cause, "ko").message).toMatch(
      /^a\.md를 .+니다\. 그 자리에/,
    );
    expect(worded("a.md を読めませんでした", cause, "ja").message).toMatch(/でした。(?! )./);
  });

  it("keeps the words of an error of no known kind, once", () => {
    const odd = new Error("the index is corrupt");
    expect(worded("a.md could not be read.", odd).message).toBe(
      "a.md could not be read. the index is corrupt",
    );
    expect(worded("Not read: the index is corrupt", odd).message).toBe(
      "Not read: the index is corrupt",
    );
    const refused = answered("acme.jira.task.move", "failed", "No such step in this workflow.");
    expect(worded("The task was not moved", refused).message).toBe(
      "The task was not moved. No such step in this workflow.",
    );
    // What that app's own call to the bridge failed with is no sentence for a person.
    const inside = answered("acme.jira.open", "failed", "shell.open: timeout: no answer");
    expect(worded("The task did not open", inside, "en").message).toBe(
      "The task did not open. It did not answer in time.",
    );
  });

  it("over nothing is the sentence alone", () => {
    const error = worded("Choose a folder first.");
    expect(error.message).toBe("Choose a folder first.");
    expect(caught(error)).toEqual({ text: "Choose a folder first." });
    expect(caught(error, "The note was not saved")).toEqual({
      title: "The note was not saved",
      cause: "Choose a folder first.",
    });
  });
});

describe("the body of a notice", () => {
  it("says why and what to do, and an error of no known kind in its own words", () => {
    expect(failureNotice(coded("permission_denied", "cmd.invoke: permission_denied: no"))).toBe(
      "Permission to do this has not been given. Allow it in Permissions, then try again.",
    );
    expect(failureNotice(coded("unsupported", "web.open: unsupported: no view"), "en")).toBe(
      "This computer cannot do this.",
    );
    expect(failureNotice(coded("not_found", "x"), "ja")).toMatch(/。(?! )./);
    expect(failureNotice(new TypeError("x is undefined"))).toBe("x is undefined");
  });

  it("says what another app's command or the page itself wrote for the person", () => {
    const said = "Sign in to the mail account again.";
    expect(failureNotice(answered("mail.send", "failed", said))).toBe(said);
    expect(failureNotice(worded("The file was not opened", coded("not_found", "x"), "en"))).toBe(
      "The file was not opened. It is not there. It may have been moved or removed.",
    );
  });
});
