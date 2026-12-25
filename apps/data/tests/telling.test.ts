// @vitest-environment jsdom
// What the page shows when something did not go as asked: which sentence is a failure, a limit or a
// plain line, and that why comes from the error it was made of, in the worker's answers too.
import { expect, it } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { cancelled, Problem, said } from "../ui/said.js";
import { statusOf, thrown } from "../ui/telling.js";
import { denied, disk, file, mountPage } from "./harness";
import { say, speak } from "./words";
import { workerHarness } from "./worker-harness";

const A = file("~/data/a.json");
const $ = (selector: string) => document.querySelector(selector) as HTMLElement;

it("says a result plainly, a limit as a warning and a failure over why", () => {
  speak();
  const name = "a.json";
  const cause = new StubError("not_found", "no file");
  expect(statusOf({ id: "save.done", params: { name } })).toBe("Saved a.json.");
  expect(statusOf(cancelled())).toBe("Opening was cancelled.");
  expect(statusOf(new Problem(said("save.not", "Did not save {name}.", { name })))).toBe(
    "Did not save a.json.",
  );
  expect(statusOf({ id: "validate.exact" })).toEqual({
    text: say("validate.exact"),
    tone: "warning",
  });
  expect(statusOf({ id: "validate.none" })).toEqual({
    text: say("validate.none"),
    tone: "attention",
  });
  expect(statusOf(new Problem(said("status.stopped", "The data worker stopped.")))).toEqual({
    text: "The data worker stopped.",
  });
  const failed = new Problem(said("read.failed", "Could not read {path}.", { path: "x" }), cause);
  expect(statusOf(failed)).toEqual({ title: "Could not read x.", error: cause });
});

it("ends the desk's request in the desk's language, with why", () => {
  speak("ko");
  const cause = new StubError("permission_denied", "fs:read is not granted");
  const failed = new Problem(said("read.failed", "Could not read {path}.", { path: "x" }), cause);
  expect((thrown(failed) as Error).message).toBe(
    "x 파일을 읽지 못했습니다. 이 작업에 필요한 권한이 없습니다.",
  );
  speak();
});

it("shows why a file opens only as its details, and keeps a program's own words behind Details", async () => {
  const empty = file("~/data/empty.json");
  const { host, view, settle } = await mountPage({ handlers: disk({ [empty.path]: "" }) });
  await host.command("desk.files.visit", empty);
  const panel = $("#details-reason");
  expect(panel.classList.contains("desk-error-panel")).toBe(true);
  expect(panel.dataset.tone).toBe("warning");
  expect(panel.querySelector(".desk-error-title")?.textContent).toBe("This file cannot be shown");
  expect(panel.textContent).toContain("The file is empty.");
  expect(panel.querySelector("details")).toBeNull();
  view.show({
    ...{ buffer: "b", path: "~/b.json", name: "b.json", size: 4, maskKeys: true },
    opened: {
      ...{ format: "json", label: "JSON" },
      reason: said("reason.unread", "It could not be read.", {
        error: { message: "Invalid array length" },
      }),
    },
    schema: { state: "none", errors: [] },
  } as never);
  expect(panel.textContent).toContain("It could not be read.");
  expect(panel.querySelector("details pre")?.textContent).toBe("Invalid array length");
  host.language("de");
  await settle();
  expect(panel.textContent).toContain("Konnte nicht gelesen werden.");
  view.show(null);
  expect(panel.hidden).toBe(true);
});

it.each([
  ["on the page", '{"$schema": "./s.json", "a": 1}'],
  ["in the worker", `{"$schema": "./s.json", "a": "${"x".repeat(1024 * 1024)}"}`],
])("says in the problems panel why the schema was not read: %s", async (_, text) => {
  const files = disk({ [A.path]: text });
  const worker = workerHarness();
  const { host, settle } = await mountPage({
    handlers: {
      ...files,
      "fs.read": (params, caller) => {
        if (params.path.endsWith("s.json")) throw denied("fs:read over s.json");
        return files["fs.read"]?.(params, caller) as never;
      },
    },
    startWorker: worker.start,
  });
  try {
    await host.command("desk.files.visit", A);
    await settle();
    const panel = $("#problems .schema-state");
    expect(panel.querySelector(".desk-error-title")?.textContent).toContain(
      "Could not read ~/data/s.json. Permission to do this has not been given.",
    );
    expect(panel.querySelector("details pre")?.textContent).toContain("fs:read over s.json");
  } finally {
    worker.close();
  }
});
