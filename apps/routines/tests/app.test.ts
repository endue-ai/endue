// @vitest-environment jsdom
// The Routines window on the SDK's test host, with desk.routines.* answered from memory.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { LANGUAGES, type Language, messageText } from "../../../packages/bridge/src/index";
import { app, freeId, routineOf } from "../ui/app.js";
import { readsText, whenText } from "../ui/words.js";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const manifest = JSON.parse(read("app.json"));
const catalogs = Object.fromEntries(
  LANGUAGES.map((l) => [l, JSON.parse(read(`messages/${l}.json`))]),
);
/** The words of `language`, as the page gives them to its sentences. */
const words = (language: Language = "en") => ({
  language,
  t: (id: string, params?: Record<string, string | number>) =>
    messageText(catalogs, language, id, params),
});

function desk() {
  const calls: [string, unknown][] = [];
  let routines: unknown[] = [];
  const held = [
    {
      heldId: "h-1",
      routineId: "morning",
      runId: "r-1",
      command: "endue.mail.send",
      title: "Send mail",
      args: {},
      heldAt: "2026-12-14T00:01:00Z",
      lapsesAt: "2026-12-15T00:01:00Z",
      state: "waiting",
    },
  ];
  const commands = {
    "desk.routines.list": () => ({
      routines: routines.map((routine) => ({ routine, running: false, runsToday: 0 })),
      held,
    }),
    "desk.routines.runs": () => ({ runs: [] }),
    "desk.routines.add": (args: unknown) => {
      const { routine } = args as { routine: unknown };
      calls.push(["add", routine]);
      routines = [...routines, routine];
    },
    "desk.routines.run": (args: unknown) => calls.push(["run", args]),
    "desk.routines.answer": (args: unknown) => {
      calls.push(["answer", args]);
      held.splice(0);
    },
  };
  return { calls, commands };
}

const button = (name: string) =>
  document.querySelector<HTMLButtonElement>(`#routine-rows [data-act="${name}"]`);

/** Fill the form of a new routine and press Save. */
function add(fields: Record<string, string>) {
  document.getElementById("new")?.click();
  const form = document.getElementById("edit") as HTMLFormElement;
  for (const [name, value] of Object.entries(fields))
    (form.elements.namedItem(name) as HTMLInputElement).value = value;
  form.requestSubmit();
  return form;
}

async function opened(language: Language = "en", d = desk()) {
  document.documentElement.innerHTML = read("ui/index.html");
  const host = createTestHost({
    appId: manifest.id,
    grants: manifest.permissions,
    commands: d.commands,
    language,
    messages: { folder: manifest.messages, catalogs },
  });
  await defineUiApp(app, host.transport);
  await host.settle();
  return { ...d, host };
}

it("adds a routine from the form and runs it", async () => {
  const d = await opened();
  expect(document.getElementById("empty")?.hidden).toBe(false);
  expect(document.getElementById("held")?.hidden).toBe(false);

  add({
    name: "Morning brief",
    line: "Tell me what is on today.",
    at: "09:00",
    allow: "endue.calendar.*",
  });
  await expect.poll(() => document.querySelectorAll("#routine-rows li").length).toBe(1);
  expect(d.calls[0]?.[1]).toMatchObject({
    id: "morning-brief",
    when: { at: ["09:00"], days: ["mon", "tue", "wed", "thu", "fri"] },
    allow: ["endue.calendar.*"],
    output: "notice",
    missed: "once",
    enabled: true,
  });

  expect(button("run")?.textContent).toBe("Run now");
  button("run")?.click();
  await expect.poll(() => d.calls.some(([what]) => what === "run")).toBe(true);
});

it("lists a held call with Answer Eris and no buttons: the person answers her in words", async () => {
  const d = await opened();
  expect(document.getElementById("held")?.hidden).toBe(false);
  const rows = document.querySelectorAll("#held-rows li");
  expect(rows).toHaveLength(1);
  expect(rows[0]?.textContent).toContain("Send mail");
  expect(rows[0]?.textContent).toContain("Answer Eris");
  expect(rows[0]?.querySelectorAll("button")).toHaveLength(0);
  expect(d.calls.some(([what]) => what === "answer")).toBe(false);

  await opened("ko");
  expect(document.querySelector("#held-rows li")?.textContent).toContain("Eris에게 답하세요");
});

it("says that the routines could not be read, without two empty lists, until a retry reads them", async () => {
  const d = desk();
  const list = d.commands["desk.routines.list"];
  d.commands["desk.routines.list"] = () => {
    throw new Error("SQLITE_BUSY: database is locked");
  };
  await opened("en", d);
  const error = document.getElementById("error") as HTMLElement;
  const lists = () =>
    ["routines", "runs"].map((id) => (document.getElementById(id) as HTMLElement).hidden);
  expect(error.querySelector(".desk-error-title")?.textContent).toBe(
    "The routines could not be read",
  );
  expect(error.querySelector(".desk-error-details pre")?.textContent).toContain("SQLITE_BUSY");
  expect(lists()).toEqual([true, true]);

  d.commands["desk.routines.list"] = list;
  error.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  await expect.poll(() => error.hidden).toBe(true);
  expect(lists()).toEqual([false, false]);
});

it("adds two routines whose names are in Korean, neither in the other's place", async () => {
  const d = await opened("ko");
  for (const name of ["아침 브리핑", "저녁 정리"]) {
    const before = document.querySelectorAll("#routine-rows li").length;
    add({ name, line: "알려 줘", at: "09:00" });
    await expect.poll(() => document.querySelectorAll("#routine-rows li").length).toBe(before + 1);
  }
  expect(d.calls.map(([, routine]) => (routine as { id: string }).id)).toEqual([
    "routine",
    "routine-2",
  ]);
  expect(freeId("Morning brief!", ["morning-brief", "morning-brief-2"])).toBe("morning-brief-3");
  expect(freeId("회의 5분 전", [])).toBe("5");
  // Cut at 48 letters, an id does not end in the dash that was there.
  expect(freeId(`${"a".repeat(47)} bc`, [])).toBe("a".repeat(47));
});

it("keeps what was typed when the desk refuses the routine, and adds it on a retry", async () => {
  const d = desk();
  const good = d.commands["desk.routines.add"];
  d.commands["desk.routines.add"] = () => {
    throw new Error("allow holds no command: mail send");
  };
  await opened("en", d);
  const form = add({ name: "Brief", line: "Tell me.", at: "09:00", allow: "mail send" });
  const error = document.getElementById("error") as HTMLElement;
  await expect.poll(() => error.hidden).toBe(false);
  expect(form.hidden).toBe(false);
  // Pressing New routine again does not empty the form either.
  document.getElementById("new")?.click();
  expect((form.elements.namedItem("line") as HTMLTextAreaElement).value).toBe("Tell me.");

  d.commands["desk.routines.add"] = good;
  error.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  await expect.poll(() => form.hidden).toBe(true);
  expect(d.calls.filter(([what]) => what === "add")).toHaveLength(1);
});

it("asks for the times or the minutes, whichever start is chosen", async () => {
  await opened();
  document.getElementById("new")?.click();
  const form = document.getElementById("edit") as HTMLFormElement;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  field("name").value = "Brief";
  field("line").value = "Tell me.";
  // No time given: the desk would refuse it, so the form does.
  expect(form.checkValidity()).toBe(false);
  field("at").value = "09:00, 18:30";
  expect(form.checkValidity()).toBe(true);
  field("at").value = "9 o'clock";
  form.querySelector<HTMLInputElement>('[name="kind"][value="every"]')?.click();
  expect([field("at").disabled, field("every").disabled]).toEqual([true, false]);
  expect(form.checkValidity()).toBe(true);
  field("every").value = "";
  expect(form.checkValidity()).toBe(false);
});

it("leaves the rows be while nothing changed, and the focus on the button once something did", async () => {
  const d = await opened();
  add({ name: "Morning brief", line: "Tell me.", at: "09:00" });
  await expect.poll(() => button("pause")).toBeTruthy();
  const run = button("run") as HTMLButtonElement;
  run.focus();
  run.click();
  await d.host.settle();
  // The reading after Run now said the same, so the person is still on the same button.
  expect(run.isConnected).toBe(true);
  add({ name: "Evening brief", line: "Tell me.", at: "18:00" });
  (document.querySelector('#routine-rows [data-act="pause"]') as HTMLElement).focus();
  await expect.poll(() => document.querySelectorAll("#routine-rows li").length).toBe(2);
  expect((document.activeElement as HTMLElement).dataset.act).toBe("pause");
});

it.each(LANGUAGES)("leaves no word of the window unsaid in %s", async (language) => {
  await opened(language);
  const own = catalogs[language] as Record<string, string>;
  expect(document.documentElement.lang).toBe(language);
  expect(document.title).toBe(own.title);
  for (const node of document.querySelectorAll<HTMLElement>("[data-t]")) {
    expect(own[node.dataset.t ?? ""]).toBeTruthy();
    expect(node.textContent).toBe(own[node.dataset.t ?? ""]);
  }
  expect(document.getElementById("new")?.textContent).toBe(own.new);
});

it("says when a routine runs in words", () => {
  const weekdays = ["mon", "tue", "wed", "thu", "fri"];
  expect(whenText({ every: 30 }, words())).toBe("Every 30 minutes");
  const at = { at: ["09:00"], zone: "Asia/Seoul" };
  expect(whenText({ ...at, days: weekdays }, words())).toBe("At 09:00 on weekdays (Asia/Seoul)");
  expect(whenText({ ...at, days: [...weekdays].reverse() }, words("ko"))).toBe(
    "평일 09:00 (Asia/Seoul)",
  );
  expect(whenText(at, words("ko"))).toBe("매일 09:00 (Asia/Seoul)");
  expect(whenText({ ...at, days: ["mon", "sun"] }, words())).toBe(
    "At 09:00 on Mon, Sun (Asia/Seoul)",
  );
  expect(whenText({ ...at, days: ["mon", "sun"] }, words("ko"))).toBe("월, 일 09:00 (Asia/Seoul)");
  document.body.innerHTML =
    '<form><input name="name" value="X"><input name="line" value="Y"><input name="kind" value="every"><input name="every" value="15"></form>';
  const routine = routineOf(document.querySelector("form") as HTMLFormElement, "UTC");
  expect(routine.when).toEqual({ every: 15 });
  expect(routine.missed).toBe("skip");
});

it("whenText describes an event start, and readsText the grant it holds", () => {
  const items = { kinds: ["message"], sources: ["endue.mail"] };
  expect(whenText({ on: { items } }, words())).toBe(
    "When messages from endue.mail appear or change",
  );
  expect(whenText({ on: { items } }, words("ko"))).toBe(
    "endue.mail의 메시지 항목이 생기거나 바뀔 때",
  );
  expect(whenText({ on: { calendar: { before: 15 } } }, words())).toBe(
    "15 minutes before each calendar event",
  );
  expect(whenText({ on: { path: { path: "~/Downloads" } } }, words())).toBe(
    "When something changes in ~/Downloads",
  );
  expect(whenText({ on: { ended: { run: "nightly" } } }, words())).toBe(
    "When a run named “nightly” ends",
  );
  expect(whenText({ on: { ended: { command: "cargo" } } }, words())).toBe(
    "When the program cargo ends",
  );
  const mail = [{ permission: "data:read", kinds: ["message"], sources: ["endue.mail"] }];
  expect(readsText(mail, words())).toBe("Reads messages from endue.mail");
  expect(readsText([{ permission: "fs:read", paths: ["~/Downloads/**"] }], words("ko"))).toBe(
    "읽는 것: ~/Downloads/**",
  );
  expect(readsText(undefined, words())).toBe("");
});

it("speaks the desk's new language at once, in the lists too", async () => {
  const d = await opened();
  add({ name: "Brief", line: "Tell me.", at: "09:00" });
  await expect.poll(() => button("run")?.textContent).toBe("Run now");
  d.host.language("ko");
  await expect.poll(() => button("run")?.textContent).toBe("지금 실행");
  expect(document.querySelector("#routine-rows li")?.textContent).toContain("평일 09:00");
  expect(document.querySelector("h1")?.textContent).toBe("루틴");
});
