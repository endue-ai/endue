// @vitest-environment jsdom
// Acceptance tests of #1944: with Ports missing, the detail names it and offers its install where
// Stop this process would be, when the build lists Ports as official; the press installs it through
// the desk (desk.apps.install-official), and nothing else does.
import { expect, it } from "vitest";
import { placeOf } from "../ui/journal-lines.js";
import { $, $$, json } from "./harness";
import { watching } from "./watching";

const engine = { kind: "app", name: "Engine" } as const;
const NEED = "desk.apps.need";
const INSTALL = "desk.apps.install-official";

async function open(window: Awaited<ReturnType<typeof watching>>, id: string) {
  const row = $$("#places .traffic-row").find((one) => one.dataset.id === id);
  row?.querySelector("button")?.click();
  await window.settle();
  expect($("#detail").hidden).toBe(false);
  return $$("#detail-actions button");
}
const said = (buttons: HTMLElement[]) => buttons.map((one) => one.textContent);
const installs = (window: Awaited<ReturnType<typeof watching>>) =>
  window.ran.filter(({ id }) => id === INSTALL);

it("offers Ports' install where its Stop would be, and installs only on the press", async () => {
  const window = await watching({ rules: [], offered: ["desk.agents.stop"] });
  window.computer.sources[NEED] = {
    app: "endue.ports",
    installed: false,
    official: true,
    name: "Ports",
  };
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  expect(said(buttons)).toEqual(["Mark as usual", "Install Ports"]);
  expect(window.ran.filter(({ id }) => id === NEED)).toEqual([
    { id: NEED, args: { app: "endue.ports" } },
  ]);
  expect(installs(window)).toEqual([]);
  buttons[1]?.click();
  await window.settle();
  expect(installs(window)).toEqual([{ id: INSTALL, args: { app: "endue.ports" } }]);
  window.close();
});

it("says why Ports was not installed", async () => {
  const window = await watching({ rules: [], offered: ["desk.agents.stop"] });
  window.computer.sources[NEED] = {
    ...{ app: "endue.ports", installed: false, official: true, name: "Ports" },
  };
  window.computer.sources[INSTALL] = Object.assign(
    new Error("desk.apps.install-official: offline: no network"),
    { code: "offline" },
  );
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  buttons[1]?.click();
  await window.settle();
  expect($("#detail-said .desk-error-title").textContent).toMatch(/^Ports was not installed\. /);
  expect($("#detail-said pre").textContent).toContain("offline");
  window.close();
});

it("offers nothing when the missing Ports is not an official app here", async () => {
  const window = await watching({ rules: [], offered: ["desk.agents.stop"] });
  window.computer.sources[NEED] = {
    app: "endue.ports",
    installed: false,
    official: false,
    name: "endue.ports",
  };
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  expect(said(buttons)).toEqual(["Mark as usual"]);
  window.close();
});

it("offers Stop as before while Ports is there, and does not ask what Ports is", async () => {
  const window = await watching({ rules: [] });
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  expect(said(buttons)).toEqual(["Mark as usual", "Stop this process: Engine Helper (730)"]);
  expect(window.ran.filter(({ id }) => id === NEED)).toEqual([]);
  window.close();
});

it("says so in Korean", async () => {
  const window = await watching({ rules: [], offered: ["desk.agents.stop"], language: "ko" });
  window.computer.sources[NEED] = {
    app: "endue.ports",
    installed: false,
    official: true,
    name: "포트",
  };
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  expect(said(buttons).at(-1)).toBe("포트 설치");
  window.close();
});

it("may ask the desk what a missing app is and install an official one, and nothing more", () => {
  const manifest = json("app.json");
  expect(manifest.permissions).toContainEqual({
    permission: "cmd:invoke",
    ids: ["desk.apps.need", "desk.apps.install-official"],
  });
});
