// Fleet's manifest declares the notices' settings with their defaults, and what the notices need:
// ui:notify to raise them, and the desk commands that withdraw them and judge what is in view.
import { expect, it } from "vitest";
import { manifest } from "./fixtures";

it("declares the notice settings and what the notices need", () => {
  const { permissions = [], contributes } = manifest();
  const settings = contributes?.settings ?? {};
  const defaults = Object.fromEntries(
    Object.entries(settings).map(([key, setting]) => [key, [setting.kind, setting.default]]),
  );
  expect(defaults).toMatchObject({
    "desk.fleet.notify-approval": ["boolean", true],
    "desk.fleet.notify-answer": ["boolean", true],
    "desk.fleet.notify-limit": ["boolean", true],
    "desk.fleet.notify-failed": ["boolean", true],
    "desk.fleet.notify-done": ["boolean", true],
    "desk.fleet.notify-quiet": ["boolean", false],
    "desk.fleet.notify-after": ["integer", 60],
    "desk.fleet.sound": ["string", "none"],
    "desk.fleet.sounds": ["object", {}],
    "desk.fleet.quiet-hours": ["object", {}],
    "desk.fleet.quiet-approvals": ["boolean", true],
    "desk.fleet.remind-after": ["integer", 0],
  });
  expect(permissions).toContainEqual({ permission: "ui:notify" });
  const invoke = permissions.find((p) => p.permission === "cmd:invoke") as { ids: string[] };
  expect(invoke.ids).toEqual(
    expect.arrayContaining(["desk.notify.dismiss", "desk.windows.list", "endue.terminal.sessions"]),
  );
});
