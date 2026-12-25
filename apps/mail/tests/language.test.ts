// @vitest-environment jsdom
// The mail app speaks the desk's language and follows a change of it while open: the fixed words, the
// mailboxes, the rows, the reader's invitation, the status line, and a composer that keeps what was typed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createView } from "../ui/view.js";
import { Failure, label } from "../ui/words.js";
import { ACCOUNT, CONNECTOR, ME, mount } from "./harness";
import { sayIn } from "./say";

type Say = (id: string, params?: Record<string, string | number>) => string;

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const INVITE_THREAD = `${ACCOUNT}#m-invite`;

describe("the mail app's language", () => {
  // The page shows an invitation's time in the computer's zone; these expectations are Seoul's.
  // Vitest runs each file in a process of its own, so the zone set here reaches no other file.
  beforeAll(() => {
    vi.stubEnv("TZ", "Asia/Seoul");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("words the navigation, the rows and the invitation, and again when the language changes", async () => {
    const m = await mount({ language: "ko", settings: { addresses: [ME] } });
    const ko = sayIn("ko");
    expect(m.view.navs.at(-1)?.mailboxes.map((box) => box.title)).toContain(ko("mailbox.inbox"));
    await m.app.activate(INVITE_THREAD);
    await m.settle();
    const card = m.view.readers.at(-1)?.invitation;
    expect(card?.when.line).toBe(
      ko("when.day", { date: "2026년 11월 3일 (화)", start: "오후 04:00", end: "오후 05:00" }),
    );

    m.host.language("de");
    await m.settle();
    const de = sayIn("de");
    expect(m.view.navs.at(-1)?.mailboxes.map((box) => box.title)).toContain(de("mailbox.inbox"));
    expect(m.view.readers.at(-1)?.invitation?.when.line).toContain("Nov.");
    expect(m.messages.language()).toBe("de");
  });

  it("writes the quote line of a reply and the header of a forward in the person's language", async () => {
    const m = await mount({ language: "fr" });
    await m.app.activate(`${ACCOUNT}#t-lunch`);
    await m.settle();
    await m.host.command("endue.mail.reply");
    const fr = sayIn("fr");
    expect(m.view.draft()?.body).toContain(
      fr("reply.wrote", { date: "2026-10-30T08:12:00+09:00", who: "Mina <mina@example.com>" }),
    );
    expect(m.view.draft()?.subject).toBe("Re: Lunch today?");
    await m.host.command("endue.mail.forward");
    expect(m.view.draft()?.body).toContain(fr("forward.header"));
    expect(m.view.draft()?.subject).toBe("Fwd: Lunch today?");
  });

  it("says a failure in the person's language and keeps English for the agent", async () => {
    const m = await mount({ language: "ja" });
    await expect(m.host.command("endue.mail.archive", { id: "x" })).rejects.toThrow(
      "Open a message first.",
    );
    expect(m.view.statuses.at(-1)).toMatchObject({ text: sayIn("ja")("error.openFirst") });
    m.host.language("de");
    await m.settle();
    expect(m.view.statuses.at(-1)).toMatchObject({ text: sayIn("de")("error.openFirst") });
  });

  it("moves a message and says so in the language of the desk", async () => {
    const m = await mount({ language: "zh" });
    await m.app.activate(`${ACCOUNT}#t-lunch`);
    await m.settle();
    await m.host.command("endue.mail.archive");
    expect(m.view.statuses.at(-1)).toBe(sayIn("zh")("status.moved.archive"));
    expect(m.ran(`${CONNECTOR}.mail.move`)).toHaveLength(1);
  });
});

describe("the page's language", () => {
  function open(language: "en" | "ko" | "de") {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
    let say: Say = sayIn(language);
    let current = language;
    const t: Say = (id, params) => say(id, params);
    const view = createView(
      document,
      {
        select: vi.fn(),
        activate: vi.fn(),
        key: vi.fn(),
        more: vi.fn(),
        mailbox: vi.fn(),
        account: vi.fn(),
        search: vi.fn(),
        command: vi.fn(),
        openMessage: vi.fn(),
        edit: vi.fn(),
        send: vi.fn(),
        discard: vi.fn(),
        closeComposer: vi.fn(),
      },
      { t, language: () => current },
    );
    label(document, t);
    return {
      view,
      switchTo(next: "en" | "ko" | "de") {
        say = sayIn(next);
        current = next;
        view.speak(() => {});
      },
    };
  }
  const byId = (id: string) => document.getElementById(id) as HTMLElement;

  it("fills the fixed words and follows a change of language", () => {
    const { switchTo } = open("ko");
    expect(byId("compose").title).toBe(
      sayIn("ko")("tip", { name: sayIn("ko")("compose.new"), key: "c" }),
    );
    expect(byId("more").textContent).toBe(sayIn("ko")("more"));
    expect((byId("search") as HTMLInputElement).placeholder).toBe(
      sayIn("ko")("search.placeholder"),
    );
    switchTo("de");
    expect(byId("more").textContent).toBe(sayIn("de")("more"));
    expect(byId("refresh").title).toBe(sayIn("de")("refresh"));
    expect(byId("nav").getAttribute("aria-label")).toBe(sayIn("de")("nav.label"));
    expect(document.title).toBe(sayIn("de")("title"));
  });

  it("keeps what was typed in the composer and words its problems again", () => {
    const { view, switchTo } = open("en");
    view.composer(
      { id: "d1", to: "", cc: "", bcc: "", subject: "", body: "", savedAt: "2026-10-30" } as never,
      [new Failure("badAddress", { address: "nobody" }, "nobody is not an email address.")],
    );
    const field = (name: string) =>
      document.querySelector(`#composer [name=${name}]`) as HTMLInputElement;
    field("to").value = "nobody";
    field("body").value = "Dinner at 7";
    field("body").setSelectionRange(3, 6);
    expect(document.querySelector("#composer h2")?.textContent).toBe(sayIn("en")("composer.new"));
    switchTo("ko");
    expect(field("to").value).toBe("nobody");
    expect(field("body").value).toBe("Dinner at 7");
    expect([field("body").selectionStart, field("body").selectionEnd]).toEqual([3, 6]);
    expect(document.querySelector("#composer h2")?.textContent).toBe(sayIn("ko")("composer.new"));
    expect(document.querySelector("#composer .problems")?.textContent).toBe(
      sayIn("ko")("error.badAddress", { address: "nobody" }),
    );
    expect(document.querySelector("#composer label span")?.textContent).toBe(
      sayIn("ko")("field.to"),
    );
  });
});
