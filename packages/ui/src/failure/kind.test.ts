import { describe, expect, it } from "vitest";
import spec from "../../../../specs/bridge/v0/bridge.schema.json";
import * as catalogs from "./catalogs";
import { failureCode, failureKind, failureText, shareable } from "./kind";
import { failureParts, failureWords } from "./words";

const coded = (code: string, message = "") => Object.assign(new Error(message), { code });

describe("the kind of a failure", () => {
  it("every code of the bridge has one of its own, and only internal is unknown", () => {
    for (const code of spec.$defs.ErrorCode.enum) {
      const kind = failureKind(coded(code));
      expect([code, kind === "other"]).toEqual([code, code === "internal"]);
    }
  });

  it("a text the system or a server wrote says it where the code does not", () => {
    for (const [error, kind] of [
      [coded("io_error", "write /a: ENOSPC: no space left on device"), "full"],
      [coded("io_error", "open /a: Permission denied (os error 13)"), "locked"],
      [coded("io_error", "short read"), "io"],
      [coded("internal", "connect ECONNREFUSED 127.0.0.1:5432"), "refused"],
      [new TypeError("Failed to fetch"), "offline"],
      ["fatal: Could not resolve host: github.com", "offline"],
      ["ssh: connect to host x port 22: Operation timed out", "timeout"],
      [coded("internal", "the server did not answer within 5s"), "timeout"],
      [coded("io_error", "net::ERR_NAME_NOT_RESOLVED"), "offline"],
      [coded("io_error", "net::ERR_CONNECTION_REFUSED"), "refused"],
      [coded("io_error", "net::ERR_CONNECTION_TIMED_OUT"), "timeout"],
      [coded("io_error", "failed to lookup address information: nodename nor servname"), "offline"],
      [coded("io_error", "read: Connection reset by peer (os error 54)"), "offline"],
      ["A server with the specified hostname could not be found.", "offline"],
      ["Could not connect to the server.", "refused"],
      [{ status: 401, message: "token_expired" }, "signedOut"],
      [{ status: 409 }, "conflict"],
      [{ status: 429 }, "busy"],
      [{ status: 503 }, "server"],
      ["HTTP 404 from the registry", "notFound"],
      ["https://market.test/index.json answered 503", "server"],
      [coded("ENOENT", "gone"), "notFound"],
      ["desk.routines.list: failed: SQLITE_BUSY: database is locked", "inUse"],
      [coded("io_error", "rename /a: Resource busy (os error 16)"), "inUse"],
      [coded("internal", "bind 127.0.0.1:8080: Address already in use"), "inUse"],
      ["Unable to create '/a/.git/index.lock': File exists.", "inUse"],
      ["git@github.com: Permission denied (publickey). Could not read from remote.", "other"],
      ["ssh: Permission denied (publickey,password).", "other"],
      [coded("SQLITE_CORRUPT", "database disk image is malformed"), "other"],
      [new Error("Unexpected token"), "other"],
      [undefined, "other"],
    ] as const)
      expect([error, failureKind(error)]).toEqual([error, kind]);
  });

  it("an error an app made of another one tells that one's code", () => {
    const cause = coded("offline", "fetch failed");
    expect(failureKind(new Error("endue AI is out of reach", { cause }))).toBe("offline");
    expect(failureCode(new Error("endue AI is out of reach", { cause }))).toBe("offline");
    expect(failureKind(Object.assign(new Error("own", { cause }), { code: "timeout" }))).toBe(
      "timeout",
    );
  });

  it("the bridge's text that a page kept alone still tells its code", () => {
    const kept = "studio.topics.list: signed_out: Sign in to endue.";
    expect([failureKind(kept), failureCode(kept)]).toEqual(["signedOut", "signed_out"]);
    expect(failureKind("fs.read: io_error: open /a: No such file or directory")).toBe("notFound");
    expect(failureCode("ssh: connect: Network is unreachable")).toBe("");
    expect(failureKind("ssh: connect: Network is unreachable")).toBe("offline");
  });

  it("an app's command that failed on a call of its own tells that call's code", () => {
    const answered = (text: string) => coded("failed", `mail.send: failed: ${text}`);
    expect(failureKind(answered("net.fetch: offline: no route"))).toBe("offline");
    expect(failureKind(answered("mail.sign: failed: keychain.get: cancelled: closed"))).toBe(
      "cancelled",
    );
    expect(failureKind(answered("studio.agents.list: io_error: HTTP"))).toBe("server");
    expect(failureKind(answered("The mailbox is full."))).toBe("other");
    expect(failureKind(answered("connect ECONNREFUSED 127.0.0.1:25"))).toBe("refused");
  });

  it("a call that endue's service answers fails there, not on this computer's disk", () => {
    const failed = (method: string, code: string) =>
      failureKind(Object.assign(coded(code, `${method}: ${code}: no`), { method }));
    expect(failed("studio.agents.update", "io_error")).toBe("server");
    expect(failed("account.settings.get", "io_error")).toBe("server");
    expect(failed("fs.write", "io_error")).toBe("io");
    // "Already" is a state there (a schedule that ran, a document that moved on), not a taken name.
    expect(failed("studio.routines.update", "already_exists")).toBe("conflict");
    expect(failed("fs.mkdir", "already_exists")).toBe("exists");
    expect(failureKind("studio.topics.list: io_error: 502")).toBe("server");
    expect(failureKind({ method: "studio.spaces.get", code: "io_error" })).toBe("server");
  });

  it("a number that is no status and a code of an app's own say nothing", () => {
    expect(failureKind("Read 401 rows of 500")).toBe("other");
    expect(failureKind(coded("toString"))).toBe("other");
    expect(failureKind({ status: 200 })).toBe("other");
  });

  it("reads what an error says, whatever was thrown", () => {
    expect(failureText(new Error("a"))).toBe("a");
    expect(failureText(new RangeError())).toBe("RangeError");
    expect(failureText("b")).toBe("b");
    expect(failureText({ reason: 1 })).toBe('{"reason":1}');
    expect(failureText({})).toBe("");
    expect(failureText(undefined)).toBe("");
    expect(failureText(null)).toBe("");
    expect(failureCode(coded("timeout"))).toBe("timeout");
    expect(failureCode({ status: 404 })).toBe("404");
    expect(failureCode("x")).toBe("");
  });

  it("what is passed on names no person's folder and no secret", () => {
    // Built here, so that the source holds neither a real folder nor a secret.
    const home = ["", "Users", "someone", "Notes", "a.md"].join("/");
    expect(shareable(`open ${home}: denied`)).toBe("open ~/Notes/a.md: denied");
    expect(shareable("C:\\Users\\someone\\a.txt")).toBe("~\\a.txt");
    const secret = ["abcdef", "123456"].join("");
    expect(shareable(`Authorization: Bearer ${secret}`)).toBe("Authorization: Bearer …");
    expect(shareable(JSON.stringify({ access_token: secret, n: 1 }))).toBe(
      '{"access_token":"…","n":1}',
    );
    expect(shareable(`?api_key=${secret}&q=1`)).toBe("?api_key=…&q=1");
    expect(shareable("The password is wrong")).toBe("The password is wrong");
    expect(shareable("Unexpected token at 1:2")).toBe("Unexpected token at 1:2");
  });
});

describe("the words for a failure", () => {
  it("every kind has a reason in every language, and something to do but where nothing can be", () => {
    const kinds = Object.keys(catalogs.en)
      .filter((key) => key.endsWith(".cause"))
      .map((key) => key.slice(0, -".cause".length));
    expect(kinds).toHaveLength(20);
    for (const [language, catalog] of Object.entries(catalogs))
      for (const kind of kinds) {
        const words = catalog as Record<string, string>;
        expect([language, kind, words[`${kind}.cause`] !== ""]).toEqual([language, kind, true]);
        const silent = words[`${kind}.fix`] === "";
        expect([language, kind, silent]).toEqual([language, kind, kind === "unsupported"]);
      }
  });

  it("speaks the page's language, and English for one it does not have", () => {
    expect(failureWords(coded("offline"), "ko-KR").cause).toBe(catalogs.ko["offline.cause"]);
    expect(failureWords(coded("offline"), "pt").cause).toBe(catalogs.en["offline.cause"]);
    expect(failureWords(coded("offline"), "").fix).toBe(catalogs.en["offline.fix"]);
  });

  it("what waits on the person is no fault", () => {
    expect(failureWords(coded("permission_denied"))).toMatchObject({
      tone: "attention",
      icon: "lock",
    });
    expect(failureWords(coded("signed_out"))).toMatchObject({ tone: "attention" });
    expect(failureWords(coded("forbidden"))).toMatchObject({ tone: "danger", icon: "alert" });
  });
});

describe("a failure said in one text", () => {
  it("is what happened, then what to do", () => {
    for (const [text, title, rest] of [
      ["The file was not saved. Free some space.", "The file was not saved", "Free some space."],
      [
        "Docker is not reachable: start Docker Desktop, then try again.",
        "Docker is not reachable",
        "Start Docker Desktop, then try again.",
      ],
      ["Read by 3.5 MB of 9. Try again.", "Read by 3.5 MB of 9", "Try again."],
      [
        "Docker is not reachable: unix:///var/run/docker.sock does not answer.",
        "Docker is not reachable",
        "unix:///var/run/docker.sock does not answer.",
      ],
      ["It could not be read: main.js has no end.", "It could not be read", "main.js has no end."],
      [
        "Le port est déjà pris : l’autre app l’utilise.",
        "Le port est déjà pris",
        "L’autre app l’utilise.",
      ],
      ["Could it be read? Look again.", "Could it be read?", "Look again."],
      [
        "파일을 저장하지 못했습니다. 공간을 비우세요.",
        "파일을 저장하지 못했습니다",
        "공간을 비우세요.",
      ],
      [
        "接続できませんでした。もう一度お試しください。",
        "接続できませんでした",
        "もう一度お試しください。",
      ],
      ["磁盘空间已经不足：请腾出空间。", "磁盘空间已经不足", "请腾出空间。"],
      ["Accès au socket refusé : ajoutez-le.", "Accès au socket refusé", "Ajoutez-le."],
    ] as const)
      expect(failureParts(text)).toEqual({ title, rest });
  });

  it("leaves the error's own words to Details", () => {
    for (const [text, own, title, rest] of [
      [
        "The list could not be read: spawn ENOENT",
        "spawn ENOENT",
        "The list could not be read",
        "",
      ],
      [
        "The list could not be read: spawn ENOENT.",
        "spawn ENOENT.",
        "The list could not be read",
        "",
      ],
      [
        "endue AI is out of reach: offline Your local agents still work.",
        "offline",
        "endue AI is out of reach",
        "Your local agents still work.",
      ],
      [
        "목록을 읽지 못했습니다: 시간 초과. 다시 시도하세요.",
        "시간 초과",
        "목록을 읽지 못했습니다",
        "다시 시도하세요.",
      ],
      ["无法读取列表：spawn ENOENT。", "spawn ENOENT", "无法读取列表", ""],
      ["Lecture impossible de la liste : ENOENT", "ENOENT", "Lecture impossible de la liste", ""],
      ["Could not open a.md (ENOENT)", "ENOENT", "Could not open a.md", ""],
      ["spawn ENOENT", "spawn ENOENT", "spawn ENOENT", ""],
      ["It went wrong", "", "It went wrong", ""],
    ] as const)
      expect(failureParts(text, own)).toEqual({ title, rest });
  });

  it("keeps a text that has one sentence, or a program's name before a colon, whole", () => {
    for (const text of [
      "fatal: not a git repository",
      "Error 12: bad thing",
      "main.js could not be read",
      "",
    ])
      expect(failureParts(text)).toEqual({ title: text, rest: "" });
    expect(failureParts("  It is over.  ")).toEqual({ title: "It is over", rest: "" });
  });
});
