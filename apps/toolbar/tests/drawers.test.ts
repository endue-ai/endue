import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accessDrawer, appsDrawer, drawers } from "../ui/drawers.js";

type Info = {
  id: string;
  status: "ready" | "failed";
  enabled: boolean;
  builtIn: boolean;
  revision: number;
  manifest?: Record<string, unknown>;
  error?: string;
};

const app = (
  id: string,
  name: string,
  permissions: Record<string, unknown>[] = [],
  extra: Partial<Info> = {},
): Info => ({
  id,
  status: "ready",
  enabled: true,
  builtIn: true,
  revision: 1,
  manifest: { id, name, version: "0.1.0", kind: "ui", entry: "ui/index.html", permissions },
  ...extra,
});

describe("the Apps drawer", () => {
  it("counts apps on, off and failed, and lists the failed ones first with their reasons", () => {
    const drawer = appsDrawer([
      app("endue.eris", "Eris"),
      app("endue.dock", "Dock"),
      app("example.quiet", "Quiet", [], { enabled: false }),
      app("example.broken", "Broken", [], { status: "failed", error: "entry is missing" }),
    ]);
    expect(drawer).toMatchObject({
      id: "apps",
      title: "Apps",
      summary: "2 on · 1 off · 1 failed",
      warning: true,
    });
    expect(drawer.rows).toEqual([
      { label: "Broken", detail: "Did not load: entry is missing.", warning: true },
      { label: "Quiet", detail: "Off" },
    ]);
  });

  it("is calm when every app is on", () => {
    const drawer = appsDrawer([app("endue.eris", "Eris"), app("endue.dock", "Dock")]);
    expect(drawer).toMatchObject({ summary: "2 on", warning: false, rows: [] });
  });

  it("names a failed app without a manifest by its id", () => {
    const drawer = appsDrawer([
      { id: "example.gone", status: "failed", enabled: true, builtIn: false, revision: 1 },
    ]);
    expect(drawer.summary).toBe("0 on · 1 failed");
    expect(drawer.rows).toEqual([
      { label: "example.gone", detail: "Did not load.", warning: true },
    ]);
  });
});

describe("the Access drawer", () => {
  it("groups what enabled apps may ask for by permission, naming the apps", () => {
    const drawer = accessDrawer([
      app("endue.eris", "Eris", [{ permission: "brain:converse" }]),
      app("endue.onboarding", "Welcome", [{ permission: "audio:capture", wakeWord: true }]),
      app("endue.sidebar", "Apps", [{ permission: "app:manage" }]),
      app("endue.dock", "Dock", [{ permission: "app:manage" }]),
      app("example.notes", "Notes", [
        { permission: "ui:surface" },
        { permission: "ui:notify" },
        { permission: "net:fetch", hosts: ["api.example.com", "*.example.org"] },
        { permission: "proc:spawn", commands: ["git"], pty: true },
        { permission: "fs:write", paths: ["~/Notes/**"] },
        { permission: "fs:read", paths: ["~/Notes/**", "/srv/shared"] },
      ]),
      app("example.quiet", "Quiet", [{ permission: "audio:capture" }], { enabled: false }),
      app("example.broken", "Broken", [{ permission: "net:fetch", hosts: ["x.io"] }], {
        status: "failed",
      }),
    ]);
    expect(drawer).toMatchObject({ id: "access", title: "Access", summary: "9 permissions" });
    expect(drawer.warning).toBe(false);
    expect(drawer.rows).toEqual([
      { label: "Manage apps", detail: "Apps, Dock" },
      { label: "Run programs", detail: "Notes (git, in a terminal)" },
      { label: "Read files", detail: "Notes (~/Notes/**, /srv/shared)" },
      { label: "Write files", detail: "Notes (~/Notes/**)" },
      { label: "Network", detail: "Notes (api.example.com, *.example.org)" },
      { label: "Microphone", detail: "Welcome (wake word)" },
      { label: "Talk to the brain", detail: "Eris" },
      { label: "Notifications", detail: "Notes" },
      { label: "Open surfaces", detail: "Notes" },
    ]);
  });

  it("shows sensitive and unknown permissions, with scopes and a matching count", () => {
    const drawer = accessDrawer([
      app("example.manager", "Manager", [
        { permission: "perm:manage" },
        { permission: "shell:open", schemes: ["https"], paths: ["~/Documents/**"] },
        { permission: "x:y" },
      ]),
    ]);
    expect(drawer.summary).toBe("3 permissions");
    expect(drawer.rows).toHaveLength(3);
    expect(drawer.rows[0]).toEqual({ label: "Manage permissions", detail: "Manager" });
    expect(drawer.rows[1]?.label).toBe("Open links and show files");
    expect(drawer.rows[1]?.detail).toContain("https");
    expect(drawer.rows[1]?.detail).toContain("~/Documents/**");
    expect(drawer.rows[2]).toEqual({ label: "x:y", detail: "Manager" });
  });

  it("has a plain-words label for every permission in the schema", () => {
    const schema = JSON.parse(
      readFileSync(
        new URL("../../../specs/app/v0/permission.schema.json", import.meta.url),
        "utf8",
      ),
    );
    const ids: string[] = schema.$defs.Permission.oneOf.map(({ $ref }: { $ref: string }) => {
      const name = $ref.slice($ref.lastIndexOf("/") + 1);
      return schema.$defs[name].properties.permission.const;
    });
    expect(ids.length).toBeGreaterThan(0);
    for (const permission of ids) {
      const drawer = accessDrawer([
        app("example.all", "All", [
          {
            permission,
            paths: ["~/test"],
            commands: ["git"],
            hosts: ["example.com"],
            ids: ["example.*"],
            keys: ["example/*"],
            names: ["app.changed"],
            kinds: ["document"],
            sources: ["example.*"],
            schemes: ["https"],
          },
        ]),
      ]);
      expect(drawer.rows, permission).toHaveLength(1);
      expect(drawer.rows[0]?.label, permission).not.toBe(permission);
      expect(drawer.rows[0]?.label, permission).toBeTruthy();
    }
  });

  it("shows the scopes declared for other scoped permissions", () => {
    const drawer = accessDrawer([
      app("example.scoped", "Scoped", [
        { permission: "cmd:invoke", ids: ["example.*"] },
        { permission: "settings:read", keys: ["example/*"] },
        { permission: "events:subscribe", names: ["app.changed"] },
        { permission: "data:read", kinds: ["document"], sources: ["example.connector"] },
      ]),
    ]);
    expect(drawer.summary).toBe("4 permissions");
    const details = drawer.rows.map((row) => row.detail).join(" ");
    for (const scope of [
      "example.*",
      "example/*",
      "app.changed",
      "document",
      "example.connector",
    ]) {
      expect(details).toContain(scope);
    }
  });

  it("is empty when no enabled app asks for anything", () => {
    const drawer = accessDrawer([
      app("example.plain", "Plain"),
      app("example.quiet", "Quiet", [{ permission: "ui:notify" }], { enabled: false }),
    ]);
    expect(drawer).toMatchObject({ summary: "None", rows: [] });
  });
});

describe("the drawer list", () => {
  it("shows Apps, then Access", () => {
    expect(drawers([app("endue.eris", "Eris")]).map((d) => d.id)).toEqual(["apps", "access"]);
  });
});
