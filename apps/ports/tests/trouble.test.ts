// @vitest-environment jsdom
// Why something did not go through: a look that never came stands in place of the views, one that
// fails later stands over the notes with the rows of the last one still there, and an install or a
// stop that did not go says its reason.
import { expect, it } from "vitest";
import { $, $$, computer, listed, mount, SOURCES, view, withMore } from "./harness";
import { family, STARTED } from "./stopping";

const EIO = { fails: { lsof: "io_error" } };
const title = (host: string) => $(`${host} .desk-error-title`).textContent;
const retry = (host: string) => $<HTMLButtonElement>(`${host} .desk-error-actions button`);

it("a first look that fails says why in place of the views, and looks again when asked", async () => {
  const window = await mount({ computer: computer(undefined, EIO) });
  expect(title("#state")).toBe("The last look failed");
  expect($("#state").textContent).toContain("The system reported a read or write error.");
  expect($("#state details pre").textContent).toContain("lsof: io_error");
  expect($("#trouble").textContent).toBe("");
  expect(retry("#state").textContent).toBe("Try again");
  window.computer.fails = {};
  retry("#state").click();
  await window.settle();
  expect($("#state").hidden).toBe(true);
  window.close();
});

it("a look that fails later keeps the rows and says it once, until one comes", async () => {
  const window = await mount();
  view("list");
  const rows = listed();
  window.computer.fails = EIO.fails;
  await window.pass(4_000, 500);
  expect($("#state").hidden).toBe(true);
  expect(listed()).toEqual(rows);
  expect(title("#trouble")).toContain("The last look failed.");
  expect($("#notes").hidden).toBe(true);
  expect($$("#trouble .desk-error-close")).toEqual([]);
  window.computer.fails = {};
  retry("#trouble").click();
  await window.settle();
  expect($("#trouble").textContent).toBe("");
  window.close();
});

it("a program that complains is quoted in Details, and one that does not end is said to be late", async () => {
  const text = "lsof: the kernel answered nothing";
  const complains = await mount({ computer: { ...computer(), complains: { lsof: text } } });
  expect($("#state").textContent).toContain("did not say which ports are open.");
  expect($("#state details pre").textContent).toBe(text);
  complains.close();

  const slow = await mount({ computer: computer(undefined, { slow: { lsof: 60_000 } }) });
  await slow.pass(11_000, 1_000);
  expect($("#state").textContent).toContain("It did not answer in time.");
  slow.close();
});

it("an install that does not go through says why, and one the person stopped says nothing", async () => {
  const machine = withMore();
  machine.sources[SOURCES.containers] = Object.assign(new Error("no"), { code: "unknown_command" });
  machine.sources["desk.apps.need"] = () => ({
    ...{ app: "endue.docker-studio", installed: false, official: true, name: "Docker Studio" },
  });
  const fails = (code: string, message: string) => {
    machine.sources["desk.apps.install-official"] = Object.assign(new Error(message), { code });
  };
  const window = await mount({ computer: machine });
  const install = async () => {
    $("#notes [data-install]").click();
    await window.settle();
  };
  fails("cancelled", "the review was closed");
  await install();
  expect($("#trouble").textContent).toBe("");
  fails("failed", "The market could not be read.");
  await install();
  expect(title("#trouble")).toBe("Docker Studio was not installed. The market could not be read.");
  machine.sources["desk.apps.install-official"] = { installed: true };
  retry("#trouble").click();
  await window.settle();
  expect($("#trouble").textContent).toBe("");
  window.close();
});

it("a stop says why the signal did not go, and why an owner did not take the request", async () => {
  const window = await mount({ computer: family() });
  void window.app.stops.open([{ pid: 900, started: STARTED }]);
  window.computer.fails = { kill: "permission_denied" };
  await window.app.stops.confirm();
  expect(title("#stop")).toContain(
    "The signal could not be sent. Permission to do this has not been given.",
  );
  window.close();

  const owner = await mount();
  owner.computer.sources["endue.docker-studio.stop"] = new Error("docker is not running");
  void owner.app.stops.open([{ pid: 730, started: "2026-11-29T07:59:00" }]);
  void owner.app.stops.confirm();
  await owner.pass(6_000);
  expect(title("#stop")).toMatch(/could not be asked to stop\. docker is not running/iu);
  expect($("#stop [data-tone=warning]")).not.toBeNull();
  owner.close();
});
