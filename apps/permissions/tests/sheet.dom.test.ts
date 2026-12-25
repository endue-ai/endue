// @vitest-environment jsdom
// The sheet in the page (ADR 0998): a request a row of the design system's settings with its switch,
// one Allow that says how much it allows, and a sheet another request has just joined answers
// nothing for a moment, to a key and to the pointer alike.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ARM_MS } from "../ui/arming.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { say, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));

const row = (promptId: string, permission: string, scope = "", on = true) => ({
  promptId,
  permission,
  scope,
  reason: `Why ${promptId}`,
  on,
});
const THREE = [
  row("cal", "Read your events"),
  row("mail", "Read your messages"),
  row("sky", "Use the network", "api.met.no, ipapi.co"),
];

const sheet = (rows = THREE, extra: Record<string, unknown> = {}) => {
  const chosen = rows.filter((r) => r.on).length;
  return {
    promptId: rows[0]?.promptId ?? "",
    title: `endue asks for ${rows.length} permissions`,
    caller: { kind: "The desk itself", id: "desk", name: "endue", face: { icon: "shield" } },
    permission: "",
    permissionKind: "",
    scope: "",
    reason: "",
    warning: null,
    parent: null,
    recommended: chosen > 0,
    waiting: 0,
    rows,
    allowLabel: chosen === rows.length ? "Allow all" : `Allow the ${chosen} switched on`,
    canAllow: chosen > 0,
    ...extra,
  };
};

const single = {
  promptId: "one",
  title: "Notes asks for permission",
  caller: { kind: "UI app", id: "example.notes", name: "Notes", face: { letters: "N" } },
  permission: "Read files",
  permissionKind: "fs:read",
  scope: "~/Notes/**",
  reason: "To index your notes",
  warning: null,
  parent: null,
  recommended: true,
  waiting: 0,
};

let last: { prompt(model: null): void } | undefined;

function mounted(t = say) {
  let clock = 1000;
  const answers: string[] = [];
  const turns: Array<[string, boolean]> = [];
  const view = createView(
    document,
    {
      revoke: () => {},
      allow: () => {},
      answer: (choice: string) => void answers.push(choice),
      key: () => false,
      close: () => {},
      dismiss: () => {},
      turn: (promptId: string, on: boolean) => void turns.push([promptId, on]),
    } as never,
    t,
    { now: () => clock, setTimer: () => {} },
  );
  last = view;
  return { view, answers, turns, later: (ms: number) => (clock += ms) };
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector) as T;
const switches = () => [...document.querySelectorAll<HTMLInputElement>("#prompt-rows input")];
const press = (el: Element | null) =>
  el?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
const allow = () => $<HTMLButtonElement>("#prompt [data-answer=always]");
const words = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim();

describe("the sheet in the page", () => {
  beforeEach(() => {
    last?.prompt(null);
    document.body.innerHTML = body;
    label(document, say);
  });

  it("draws a request a row: its name, what it is for, and the kit's switch, on", () => {
    const m = mounted();
    m.view.prompt(sheet() as never);
    expect(words($("#prompt-title"))).toBe("endue asks for 3 permissions");
    expect(words($("#prompt-who"))).toBe("The desk itself · desk");
    expect($("#prompt-rows").hidden).toBe(false);
    const rows = [...document.querySelectorAll("#prompt-rows label.desk-setting")];
    expect(rows.map((r) => words(r.querySelector("strong")))).toEqual([
      "Read your events",
      "Read your messages",
      "Use the network",
    ]);
    expect(rows.map((r) => words(r.querySelector(".desk-hint")))).toEqual([
      "Why cal",
      "Why mail",
      "Why sky",
    ]);
    expect(words(rows[2]?.querySelector("code.scope") ?? null)).toBe("api.met.no, ipapi.co");
    expect(rows[0]?.querySelector("code")).toBeNull();
    for (const input of switches()) {
      expect(input.className).toBe("desk-check");
      expect(input.getAttribute("role")).toBe("switch");
      expect(input.checked).toBe(true);
    }
    expect($("#prompt-rows [role=group]").getAttribute("aria-label")).toBe("What is asked");
    // One request's own lines give way to the rows; where a grant is taken back is still said.
    expect($("#prompt-what").hidden).toBe(true);
    expect($("#prompt-why").hidden).toBe(true);
    expect($("#prompt-revoke").hidden).toBe(false);
    expect(words(allow())).toBe("Allow all Recommended");
    expect(allow().classList.contains("desk-btn-primary")).toBe(true);
    expect(allow().disabled).toBe(false);
    // The answer that grants nothing has the focus, as on every card.
    expect(words(document.activeElement)).toBe("Don't allow");
  });

  it("a switch that is turned tells the app, keeps its place and the focus, and rewords Allow", () => {
    const m = mounted();
    m.view.prompt(sheet() as never);
    const [, mail] = switches();
    mail?.focus();
    mail?.click();
    expect(m.turns).toEqual([["mail", false]]);
    // The app answers with the sheet as it stands now.
    const off = THREE.map((r) => (r.promptId === "mail" ? { ...r, on: false } : r));
    m.view.prompt(sheet(off) as never);
    expect(switches()[1]).toBe(mail);
    expect(document.activeElement).toBe(mail);
    expect(switches().map((input) => input.checked)).toEqual([true, false, true]);
    expect(words(allow())).toBe("Allow the 2 switched on Recommended");
    // Turned back on, it is "Allow all" again; the press of Allow answers once.
    mail?.click();
    expect(m.turns.at(-1)).toEqual(["mail", true]);
    m.view.prompt(sheet() as never);
    expect(words(allow())).toBe("Allow all Recommended");
    press(allow());
    expect(m.answers).toEqual(["always"]);
  });

  it("with every row off Allow is not there to press, and Don't allow still answers", () => {
    const m = mounted();
    const none = THREE.map((r) => ({ ...r, on: false }));
    m.view.prompt(sheet(none) as never);
    expect(allow().disabled).toBe(true);
    expect(allow().classList.contains("desk-btn-primary")).toBe(false);
    expect($(".recommended").hidden).toBe(true);
    allow().click();
    expect(m.answers).toEqual([]);
    press($("#prompt [data-answer=refuse]"));
    expect(m.answers).toEqual(["refuse"]);
  });

  it("a sheet another request joined answers nothing for a moment, to the pointer too", () => {
    const m = mounted();
    m.view.prompt(sheet(THREE.slice(0, 2)) as never);
    m.later(ARM_MS);
    // The hand is on its way to Allow when a third request joins the sheet.
    $("#prompt-rows input").focus();
    m.view.prompt(sheet() as never);
    expect(words(document.activeElement)).toBe("Don't allow");
    press(allow());
    press($("#prompt [data-answer=refuse]"));
    expect(m.answers).toEqual([]);
    m.later(ARM_MS - 1);
    press(allow());
    expect(m.answers).toEqual([]);
    m.later(1);
    press(allow());
    expect(m.answers).toEqual(["always"]);
  });

  it("a card that turned into a sheet waits too; a row that left, or a turn, does not", () => {
    const m = mounted();
    m.view.prompt({ ...single, promptId: "cal" } as never);
    m.later(ARM_MS);
    m.view.prompt(sheet() as never);
    press(allow());
    expect(m.answers).toEqual([]);
    m.later(ARM_MS);
    // A row answered elsewhere leaves: the sheet asks for less, and a press answers at once.
    m.view.prompt(sheet(THREE.slice(0, 2)) as never);
    press(allow());
    expect(m.answers).toEqual(["always"]);
    // A switch turned changes no row: no wait either.
    const off = THREE.slice(0, 2).map((r, i) => (i === 1 ? { ...r, on: false } : r));
    m.view.prompt(sheet(off) as never);
    press(allow());
    expect(m.answers).toEqual(["always", "always"]);
  });

  it("a new sheet takes a pointer's press at once, as every new card does", () => {
    const m = mounted();
    m.view.prompt(sheet() as never);
    press(allow());
    expect(m.answers).toEqual(["always"]);
  });

  it("gives way to a card of one request: its own lines are back, Allow says Allow", () => {
    const m = mounted();
    m.view.prompt(sheet() as never);
    m.view.prompt(single as never);
    expect($("#prompt-rows").hidden).toBe(true);
    expect(switches()).toEqual([]);
    expect($("#prompt-what").hidden).toBe(false);
    expect(words($("#prompt-what"))).toBe("Wants to: Read files ~/Notes/**");
    expect($("#prompt-why").hidden).toBe(false);
    expect(words(allow())).toBe("Allow Recommended");
    expect(allow().disabled).toBe(false);
    // And a sheet after it is drawn anew, every switch as its model says.
    const off = THREE.map((r, i) => (i === 0 ? { ...r, on: false } : r));
    m.view.prompt(sheet(off, { promptId: "cal" }) as never);
    expect(switches().map((input) => input.checked)).toEqual([false, true, true]);
  });

  it("Tab walks the switches and the answers and stays in the card", () => {
    const m = mounted();
    m.view.prompt(sheet() as never);
    m.later(ARM_MS);
    const refuse = $("#prompt [data-answer=refuse]");
    const first = switches()[0] as HTMLInputElement;
    refuse.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    refuse.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    const back = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    first.dispatchEvent(back);
    expect(document.activeElement).toBe(refuse);
  });

  it("holds long words, a long list of hosts and Korean in its rows", () => {
    const ko = sayIn("ko");
    label(document, ko);
    const m = mounted(ko);
    const hosts = Array.from({ length: 40 }, (_, i) => `service-${i}.weather.example.org`);
    const rows = [
      row("cal", "일정 읽기"),
      { ...row("sky", "네트워크 사용", hosts.join(", ")), reason: "가".repeat(400) },
    ];
    m.view.prompt(
      sheet(rows, { title: "endue의 권한 요청 2가지", allowLabel: "모두 허용" }) as never,
    );
    expect(words($("#prompt-title"))).toBe("endue의 권한 요청 2가지");
    expect(words(allow())).toBe("모두 허용 권장");
    expect($("#prompt-rows [role=group]").getAttribute("aria-label")).toBe("요청 목록");
    expect(words($("#prompt-rows code.scope"))?.split(", ")).toHaveLength(40);
    expect(words(document.querySelectorAll("#prompt-rows .desk-hint")[1] ?? null)).toHaveLength(
      400,
    );
    expect(words($("#prompt [data-answer=refuse]"))).toBe("허용 안 함");
  });

  it("is worded again when the language changes, its switches as they were", () => {
    const m = mounted();
    const off = THREE.map((r, i) => (i === 2 ? { ...r, on: false } : r));
    m.view.prompt(sheet(off) as never);
    const korean = off.map((r) => ({ ...r, permission: `${r.permission} (ko)` }));
    m.view.prompt(sheet(korean) as never);
    expect(words($("#prompt-rows strong"))).toBe("Read your events (ko)");
    expect(switches().map((input) => input.checked)).toEqual([true, true, false]);
  });
});
