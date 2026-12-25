import { describe, expect, it } from "vitest";
import type { CallerGrant, Permission } from "../../../packages/bridge/src/index";
import { fileManagerOf } from "../ui/describe.js";
import { filterList, grantList } from "../ui/model.js";
import { appInfo, grant, type Handlers, MANAGE, mount } from "./harness";
import { say } from "./say";

const apps = [appInfo("example.notes", "Notes", "ui"), appInfo("endue.eris", "Eris", "ui")];

/** A core that holds `grants`, lists them and forgets the ones revoked. */
function core(grants: CallerGrant[], extra: Handlers = {}): Handlers {
  let held = [...grants];
  return {
    "app.list": () => ({ apps }),
    "events.subscribe": () => ({ subscriptionId: "sub-1" }),
    "perm.list": () => ({ grants: held }),
    "perm.revoke": ({ grantId }) => {
      held = held.filter((g) => g.grant.grantId !== grantId);
      return {};
    },
    ...extra,
  };
}

const sample = [
  grant("example.notes", "g1", { permission: "fs:read", paths: ["~/Notes/**"] }, "always"),
  grant("endue.eris", "g2", { permission: "brain:converse" }),
  grant("example.notes", "g3", { permission: "net:fetch", hosts: ["*.com"] }, "once"),
  grant("desk", "g4", { permission: "app:manage" }),
];

describe("the grant list", () => {
  it("lists every caller's grants grouped by caller", async () => {
    const { view, params } = await mount(core(sample));
    expect(params("perm.list")).toEqual([{ scope: MANAGE }]);
    const list = view.lists.at(-1);
    expect(list?.summary).toBe("4 permissions held by 3 callers");
    expect(list?.groups.map((g) => g.caller)).toMatchObject([
      { id: "desk", name: "endue", kind: "The desk itself" },
      { id: "endue.eris", name: "Eris", kind: "UI app" },
      { id: "example.notes", name: "Notes", kind: "UI app" },
    ]);
    const notes = list?.groups[2];
    expect(notes?.grants).toEqual([
      {
        grantId: "g1",
        permission: "Read files",
        scope: "~/Notes/**",
        duration: "Always",
        warning: null,
        revokeLabel: "Revoke Read files (~/Notes/**) from Notes",
      },
      {
        grantId: "g3",
        permission: "Use the network",
        scope: "*.com",
        duration: "Once",
        warning: "It can reach every site under .com.",
        revokeLabel: "Revoke Use the network (*.com) from Notes",
      },
    ]);
    expect(list?.groups[1]?.grants[0]?.revokeLabel).toBe("Revoke Talk to the brain from Eris");
  });

  it("names shell:open grants in words", async () => {
    const links: Permission = { permission: "shell:open", schemes: ["https"] };
    const files: Permission = { permission: "shell:open", paths: ["~/Downloads/**"] };
    const { view } = await mount(
      core([grant("example.notes", "g7", links), grant("example.notes", "g8", files)]),
    );
    const shown = view.lists.at(-1)?.groups[0]?.grants;
    const manager = fileManagerOf(globalThis.navigator?.platform ?? "", say);
    expect(shown?.map((g) => [g.permission, g.scope, g.revokeLabel])).toEqual([
      [
        "Open links (https) in your browser",
        "",
        "Revoke Open links (https) in your browser from Notes",
      ],
      [
        `Show files in ${manager}`,
        "~/Downloads/**",
        `Revoke Show files in ${manager} (~/Downloads/**) from Notes`,
      ],
    ]);
  });

  it("says when nobody holds a grant", async () => {
    const { view } = await mount(core([]));
    expect(view.lists.at(-1)).toEqual({
      summary: "Nobody holds a permission.",
      groups: [],
      agents: [],
    });
  });

  it("names callers by id when app.list is refused", async () => {
    const handlers = core(sample);
    delete handlers["app.list"];
    const { view } = await mount(handlers);
    const callers = view.lists.at(-1)?.groups.map((g) => g.caller);
    expect(callers?.[1]).toMatchObject({ id: "endue.eris", name: "endue.eris", kind: "App" });
  });

  it("revokes a grant and refreshes the list", async () => {
    const { app, view, params, settle } = await mount(core(sample));
    await app.revoke("g1");
    await settle();
    expect(params("perm.revoke")).toEqual([{ grantId: "g1", scope: MANAGE }]);
    expect(params("perm.list")).toHaveLength(2);
    const notes = view.lists.at(-1)?.groups.find((g) => g.caller.id === "example.notes");
    expect(notes?.grants.map((g) => g.grantId)).toEqual(["g3"]);
    expect(view.statuses.at(-1)).toBe("Revoked Read files from Notes.");
  });

  it("undo_after_revoke_grants_the_same_permission_again (SH-13)", async () => {
    const [held] = sample as [CallerGrant];
    const { app, view, params, settle } = await mount(
      core(sample, { "perm.grant": () => ({ grant: held.grant }) }),
    );
    await app.revoke("g1");
    await settle();
    expect(view.acts.at(-1)?.label).toBe("Undo");
    view.acts.at(-1)?.run();
    await settle();
    expect(params("perm.grant")).toEqual([
      {
        caller: "example.notes",
        permission: { permission: "fs:read", paths: ["~/Notes/**"] },
        duration: "always",
        reason: "The person undid revoking it in Permissions",
        scope: MANAGE,
      },
    ]);
    expect(view.statuses.at(-1)).toBe("Gave Read files back to Notes.");
  });

  it("filters by caller, or by permission within a caller (SH-13)", () => {
    const list = grantList(sample, apps, say);
    expect(filterList(list, " notes ").groups.map((g) => g.caller.id)).toEqual(["example.notes"]);
    const byPermission = filterList(list, "read files").groups;
    expect(byPermission.map((g) => g.grants.map((x) => x.grantId))).toEqual([["g1"]]);
    expect(filterList(list, "zzz").groups).toEqual([]);
    expect(filterList(list, "")).toBe(list);
  });

  it("refreshes on perm.changed for every caller", async () => {
    const held = [...sample];
    const { host, view, params, settle } = await mount(
      core([], { "perm.list": () => ({ grants: held }) }),
    );
    expect(params("events.subscribe")).toEqual([
      {
        names: ["perm.changed", "log.entry"],
        scope: { permission: "events:subscribe", names: ["perm.changed", "log.entry"] },
      },
    ]);
    expect(view.lists.at(-1)?.groups).toHaveLength(3);
    held.push(grant("example.other", "g5", { permission: "ui:notify" }));
    host.emit({ event: "perm.changed", data: { grantId: "g5", change: "granted" } });
    await settle();
    expect(params("perm.list")).toHaveLength(2);
    expect(view.lists.at(-1)?.groups.map((g) => g.caller.id)).toContain("example.other");
  });

  it("reports a refused revoke", async () => {
    const { app, view, methods, settle } = await mount(
      core(sample, {
        "perm.revoke": () => {
          throw new Error("the core said no");
        },
      }),
    );
    const before = view.lists.length;
    await app.revoke("g2");
    await settle();
    expect(methods().filter((m) => m === "perm.list")).toHaveLength(1);
    expect(view.lists).toHaveLength(before);
    expect(view.statuses.at(-1)).toBe("Could not revoke Talk to the brain from Eris: internal.");
  });
});
