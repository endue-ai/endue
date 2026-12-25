// The message she is about to send, as the chat shows it (ADR 0960): read from the held call's args
// whatever shape they have, never without whom it goes to; a card that fits a long subject, a long
// body and many people; the same in words where the page cannot draw.
import type { PermApprovalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { BODY_LINES, drawMail, mailLines, wrap } from "./card";
import { type Mail, mailOf } from "./mail";

const held = (args: unknown, more: Partial<PermApprovalData> = {}, truncated?: true) =>
  ({
    approvalId: "a",
    caller: "agent:eris",
    action: "cmd.invoke",
    target: "desk.apple-mail.send",
    preview: { kind: "args", text: JSON.stringify(args), ...(truncated ? { truncated } : {}) },
    ...more,
  }) as unknown as PermApprovalData;

describe("the message of a held call", () => {
  it("is read from the Mail app's and Mail's own args", () => {
    expect(
      mailOf(
        held({
          to: ["min@example.com"],
          cc: ["ha@example.com"],
          subject: " 견적서 ",
          body: "보내드려요",
          attachments: ["/Users/me/다운로드/견적서_1223.pdf", "C:\\tmp\\b.xlsx"],
        }),
      ),
    ).toEqual({
      to: ["min@example.com"],
      cc: ["ha@example.com"],
      subject: "견적서",
      body: "보내드려요",
      files: ["견적서_1223.pdf", "b.xlsx"],
      cut: false,
    });
    const own = held(
      { to: "a@example.com, b@example.com", subject: "s", body: "b" },
      { target: "endue.mail.send-message" },
    );
    expect(mailOf(own)?.to).toEqual(["a@example.com", "b@example.com"]);
    expect(
      mailOf(held({ to: [{ name: "민수", address: "m@example.com" }], body: "" }))?.to,
    ).toEqual(["민수 <m@example.com>"]);
  });

  it("is none for another command, or for args that no longer say to whom", () => {
    expect(mailOf(held({ to: ["a@b.c"] }, { target: "endue.notes.add" }))).toBeUndefined();
    expect(mailOf(held({ subject: "s", body: "b" }))).toBeUndefined();
    expect(mailOf(held({ to: [] }))).toBeUndefined();
    const cut = { preview: { kind: "args", text: '{"body":"가나다', truncated: true } };
    expect(mailOf(held({}, cut as never))).toBeUndefined();
    expect(mailOf(held({ to: ["a@b.c"], body: "긴 글…" }, {}, true))?.cut).toBe(true);
  });
});

const mail = (more: Partial<Mail> = {}): Mail => ({
  to: ["김민수 팀장 <min@example.com>"],
  cc: [],
  subject: "견적서 전달드립니다",
  body: "팀장님, 견적서 보내드립니다.\n검토 부탁드립니다.",
  files: ["견적서_1223.pdf"],
  cut: false,
  ...more,
});

/** A page whose letters are all ten points wide. */
function page() {
  const drawn: string[] = [];
  const pen = {
    measureText: (text: string) => ({ width: [...text].length * 10 }),
    fillText: (text: string) => void drawn.push(text),
    scale() {},
    fillRect() {},
    beginPath() {},
    roundRect() {},
    fill() {},
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => pen,
    toDataURL: () => "data:image/png;base64,QUJD",
  };
  return { drawn, canvas, doc: { createElement: () => canvas } as never };
}

describe("its card", () => {
  it("says to whom, the subject, the start of it and its files", () => {
    const p = page();
    const card = drawMail("ko", mail(), p.doc);
    expect(card).toEqual({
      picture: { image: "QUJD", width: p.canvas.width, height: p.canvas.height },
      part: false,
    });
    const said = p.drawn.join("|");
    expect(said).toContain("받는 사람");
    expect(p.drawn.join("")).toContain("min@example.com");
    expect(said).toContain("견적서 전달드립니다");
    expect(said).toContain("PDF|견적서_1223.pdf");
    expect(said).not.toContain("참조");
  });

  it("fits a long message, a long subject and many people, and says that some is not on it", () => {
    const short = page();
    drawMail("ko", mail(), short.doc);
    const long = page();
    const card = drawMail(
      "ko",
      mail({
        to: Array.from({ length: 12 }, (_, i) => `p${i}@example.com`),
        subject: "제목 ".repeat(60),
        body: "검토 부탁드립니다. ".repeat(80),
        files: Array.from({ length: 3 }, (_, i) => `${"아주 긴 이름 ".repeat(20)}${i}.docx`),
      }),
      long.doc,
    );
    expect(card?.part).toBe(true);
    expect(long.drawn.join("|")).toContain("외 9명");
    expect(long.canvas.height).toBeLessThan(short.canvas.height * 3);
    for (const line of long.drawn) expect([...line].length * 10).toBeLessThanOrEqual(380);
    expect(drawMail("ko", mail({ cut: true }), page().doc)?.part).toBe(true);
    expect(drawMail("ko", mail({ subject: "", files: [], body: "" }), page().doc)?.part).toBe(
      false,
    );
  });

  it("is said in words where the page cannot draw", () => {
    const doc = { createElement: () => ({ getContext: () => null }) } as never;
    expect(drawMail("ko", mail(), doc)).toBeUndefined();
    expect(mailLines("en", mail({ cc: ["ha@example.com"] }))).toBe(
      "To: **김민수 팀장 <min@example.com>**\nCc: **ha@example.com**\n" +
        "Subject: **견적서 전달드립니다**\n\n팀장님, 견적서 보내드립니다.\n검토 부탁드립니다.\n\n" +
        "Files: 견적서_1223.pdf",
    );
    // All of it: nobody is only counted, and no text is cut.
    const to = Array.from({ length: 12 }, (_, i) => `p${i}@example.com`);
    const whole = mailLines("ko", mail({ to, body: "가".repeat(700), files: [] }));
    expect(whole).toContain("p11@example.com**");
    expect(whole.endsWith("가".repeat(700))).toBe(true);
  });

  it("breaks a line at a space, and between letters where there is none", () => {
    const pen = { measureText: (text: string) => ({ width: [...text].length * 10 }) } as never;
    expect(wrap(pen, "one two three", 80, 9)).toEqual(["one two", "three"]);
    expect(wrap(pen, "가나다라마바사", 30, 9)).toEqual(["가나다", "라마바", "사"]);
    expect(wrap(pen, "a\n\nb", 30, 9)).toEqual(["a", "", "b"]);
    const most = wrap(pen, "가".repeat(500), 100, BODY_LINES);
    expect(most).toHaveLength(BODY_LINES);
    expect(most.at(-1)).toBe(`${"가".repeat(9)}…`);
  });
});
