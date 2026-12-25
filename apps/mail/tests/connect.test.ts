// The way in when no account is connected (#1720, ADR 0818): the ways to connect, the Mac's Mail
// first; one press connects it and the mailbox shows; a refusal is said in the person's words;
// any other connector is connected in Settings › Connections.
import { describe, expect, it } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { MAC_MAIL, refusalOf, waysOf } from "../ui/connect.js";
import { ENDUE_MAIL } from "../ui/key.js";
import { ACCOUNT, type Handlers, installed, message, mount } from "./harness";
import { say, sayIn } from "./say";

const CONNECTORS = { permission: "connector:manage" };

describe("the ways to connect", () => {
  it("are the mail connectors with no account yet, the Mac's Mail first", () => {
    const ways = waysOf([
      { id: "acme.fastmail", title: "Fastmail", resources: [{ kind: "message" }], instances: [] },
      { id: MAC_MAIL, title: "Mail on this Mac", resources: [{ kind: "message" }], instances: [] },
      {
        id: "acme.slack",
        title: "Slack",
        resources: [{ kind: "message", actions: ["acme.slack.chat.send"] }],
        instances: [],
      },
      { id: "acme.imap", title: "IMAP", resources: [{ kind: "message" }], instances: [{}] },
      { id: "desk.calendar", title: "Calendar", resources: [{ kind: "event" }], instances: [] },
      { id: ENDUE_MAIL, title: "Mail accounts", resources: [{ kind: "message" }], instances: [] },
    ]);
    expect(ways).toEqual([
      { id: MAC_MAIL, title: "Mail on this Mac", mac: true, endue: false },
      { id: ENDUE_MAIL, title: "Mail accounts", mac: false, endue: true },
      { id: "acme.fastmail", title: "Fastmail", mac: false, endue: false },
    ]);
  });

  it("say why a connect failed in the person's words", () => {
    const ko = sayIn("ko");
    expect(refusalOf(new StubError("permission_denied", "no"), ko)).toMatchObject({
      text: expect.stringContaining("자동화"),
      tone: "attention",
    });
    expect(refusalOf(new StubError("timeout", "slow"), ko)).toMatchObject({
      text: ko("connect.notOpened"),
    });
    expect(refusalOf(new Error("The account is locked."), say)).toEqual({
      title: "Could not connect.",
      cause: "The account is locked.",
    });
  });
});

/** The desk lists the Mac's Mail, not connected; connecting it makes the account `answer` says. */
function macMail(connect: (params: unknown) => unknown): Handlers {
  return {
    ...installed([MAC_MAIL, "Mail on this Mac", ["message"]]),
    "connector.connect": connect as never,
  };
}

describe("the card on an empty desk", () => {
  it("shows in place of the mailbox, and one press connects the Mac's Mail", async () => {
    const asked: unknown[] = [];
    const { view, app, index, settle } = await mount({
      items: [],
      handlers: macMail((params: unknown) => {
        asked.push(params);
        // The core's sync brings the inbox in.
        index.upsert(
          message({
            id: "m-1",
            title: "Contract",
            from: { name: "Mina", email: "mina@example.com" },
            receivedAt: "2026-10-30T08:00:00+09:00",
            updatedAt: "2026-10-30T08:00:00+09:00",
            unread: true,
          }),
        );
        return { instance: "default" };
      }),
    });
    expect(view.connects.at(-1)).toEqual({
      ways: [{ id: MAC_MAIL, title: "Mail on this Mac", mac: true, endue: false }],
      busy: null,
      failure: null,
    });
    await app.connect.connect(MAC_MAIL);
    await settle();
    expect(asked).toEqual([{ connector: MAC_MAIL, scope: CONNECTORS }]);
    // An account now: the mailbox is back and the card goes.
    expect(view.navs.at(-1)?.accounts).toEqual([ACCOUNT]);
    expect(view.connects.at(-1)).toBeNull();
    expect(view.shown()).toEqual(["Contract|Mina|1|1"]);
  });

  it("says why when macOS refuses, and keeps the card", async () => {
    const { view, app } = await mount({
      items: [],
      handlers: macMail(() => {
        throw new StubError("permission_denied", "Automation is off");
      }),
    });
    await app.connect.connect(MAC_MAIL);
    expect(view.connects.at(-1)).toMatchObject({
      busy: null,
      failure: { text: say("connect.denied"), error: { code: "permission_denied" } },
    });
  });

  it("sends any other connector to Settings › Connections", async () => {
    const { app, ran } = await mount({
      items: [],
      handlers: installed(["acme.fastmail", "Fastmail", ["message"]]),
      commands: { "desk.settings.open": () => ({}) },
    });
    await app.connect.connect("acme.fastmail");
    await app.connect.settings();
    expect(ran("desk.settings.open")).toEqual([
      { section: "connections" },
      { section: "connections" },
    ]);
  });

  it("stays away while an account is connected", async () => {
    const { view } = await mount();
    expect(view.connects.every((model) => model === null)).toBe(true);
  });
});
