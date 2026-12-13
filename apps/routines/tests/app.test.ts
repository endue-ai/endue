// @vitest-environment jsdom
// The Routines window on the SDK's test host, with desk.routines.* answered from memory.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { app, readsText, routineOf, whenText } from "../ui/app.js";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const manifest = JSON.parse(read("app.json"));
const catalogs = Object.fromEntries(
  ["en", "ko", "ja", "zh", "fr", "de"].map((l) => [l, JSON.parse(read(`messages/${l}.json`))]),
);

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

async function opened(language: "en" | "ko" = "en") {
  document.documentElement.innerHTML = read("ui/index.html");
  const d = desk();
  const host = createTestHost({
    appId: manifest.id,
    grants: manifest.permissions,
    commands: d.commands,
    language,
    messages: { folder: manifest.messages, catalogs },
  });
  await defineUiApp(app, host.transport);
  await host.settle();
  return d;
}

it("adds a routine from the form and runs it", async () => {
  const d = await opened();
  expect(document.getElementById("empty")?.hidden).toBe(false);
  expect(document.getElementById("held")?.hidden).toBe(false);

  document.getElementById("new")?.click();
  const form = document.getElementById("edit") as HTMLFormElement;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  field("name").value = "Morning brief";
  field("line").value = "Tell me what is on today.";
  field("at").value = "09:00";
  field("allow").value = "endue.calendar.*";
  form.requestSubmit();
  await expect.poll(() => document.querySelectorAll("#routine-rows li").length).toBe(1);
  expect(d.calls[0]?.[1]).toMatchObject({
    id: "morning-brief",
    when: { at: ["09:00"], days: ["mon", "tue", "wed", "thu", "fri"] },
    allow: ["endue.calendar.*"],
    output: "notice",
    missed: "once",
    enabled: true,
  });

  const runNow = [...document.querySelectorAll<HTMLButtonElement>("#routine-rows button")].find(
    (b) => b.textContent === "Run now",
  );
  runNow?.click();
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

it("says when a routine runs in words", () => {
  expect(whenText({ every: 30 })).toBe("Every 30 minutes");
  expect(
    whenText({ at: ["09:00"], days: ["mon", "tue", "wed", "thu", "fri"], zone: "Asia/Seoul" }),
  ).toBe("At 09:00 on weekdays (Asia/Seoul)");
  document.body.innerHTML =
    '<form><input name="name" value="X"><input name="line" value="Y"><input name="kind" value="every"><input name="every" value="15"></form>';
  const routine = routineOf(document.querySelector("form") as HTMLFormElement, "UTC");
  expect(routine.when).toEqual({ every: 15 });
  expect(routine.missed).toBe("skip");
});

it("whenText describes an event start, and readsText the grant it holds", () => {
  const items = { kinds: ["message"], sources: ["endue.mail"] };
  expect(whenText({ on: { items } })).toBe("When message items from endue.mail appear or change");
  expect(whenText({ on: { calendar: { before: 15 } } })).toBe(
    "15 minutes before each calendar event",
  );
  expect(whenText({ on: { path: { path: "~/Downloads" } } })).toBe(
    "When something changes in ~/Downloads",
  );
  expect(whenText({ on: { ended: { run: "nightly" } } })).toBe('When a run named "nightly" ends');
  expect(whenText({ on: { ended: { command: "cargo" } } })).toBe("When the program cargo ends");
  expect(
    readsText([{ permission: "data:read", kinds: ["message"], sources: ["endue.mail"] }]),
  ).toBe("Reads message items from endue.mail");
  expect(readsText([{ permission: "fs:read", paths: ["~/Downloads/**"] }])).toBe(
    "Reads ~/Downloads/**",
  );
  expect(readsText(undefined)).toBe("");
});
