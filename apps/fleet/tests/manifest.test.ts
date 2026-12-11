// Fleet's manifest declares the notices' settings with their defaults, and what the notices need:
// ui:notify to raise them, and the desk commands that withdraw them and judge what is in view.
import { expect, it } from "vitest";
import { manifest, view } from "./fixtures";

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

it("gains cmd:invoke for the facets' commands and no other permission", () => {
  const { permissions = [] } = manifest();
  // The permission kinds of #870 and #872, and nothing more.
  expect(permissions.map((p) => p.permission)).toEqual(["data:read", "cmd:invoke", "ui:notify"]);
  const invoke = permissions.find((p) => p.permission === "cmd:invoke") as { ids: string[] };
  const before = [
    ...["desk.fleet.*", "endue.permissions.review", "endue.permissions.deny"],
    ...["endue.permissions.cancel-run", "endue.terminal.focus", "desk.agents.open"],
    ...["desk.bar.fleet", "desk.notify.dismiss", "desk.windows.list", "endue.terminal.sessions"],
  ];
  // The reads, the commands that open a facet at its run, and Ports' reviewed stop.
  const reads = ["desk.agents.usage", "endue.usage.left", "endue.ports.list", "endue.ports.left"];
  const more = ["endue.traffic.destinations", "endue.git.state"];
  const opens = ["endue.usage.open", "endue.ports.open", "endue.traffic.show"];
  expect(invoke.ids).toEqual([
    ...before,
    ...reads,
    ...more,
    ...opens,
    "endue.git-studio.open",
    "endue.ports.stop",
  ]);
  // Each facet's command, and each of its actions', is one of them.
  const facets = view().facets ?? [];
  expect(facets.map((f) => f.id)).toEqual([
    "tokens",
    "limit",
    "ports",
    "destinations",
    "new",
    "changes",
    "left",
  ]);
  for (const facet of facets)
    for (const id of [facet.command, ...(facet.actions ?? []).map((a) => a.command)])
      expect(invoke.ids, `${facet.id} ${id}`).toContain(id);
});
