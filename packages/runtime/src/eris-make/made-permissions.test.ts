// What an app Eris makes may reach (#2016, ADR 0949): the calendar, files the person picks and up
// to eight hosts by name, read with a reason she can act on; the manifest's permissions they become,
// in the shapes app.save takes; and the marks its commands carry once it reaches outside.
import { describe, expect, it } from "vitest";
import { contributionsOf, readCommands } from "./made-commands";
import {
  checkMarks,
  HOSTS_MOST,
  namedHost,
  permissionsOf,
  reachesOut,
  readPermissions,
} from "./made-permissions";
import { appOf, readMake } from "./model";

const USUAL = { width: 480, height: 640, icon: "app" };

describe("what an app Eris makes may reach", () => {
  it("is nothing when left out, and each part as given", () => {
    expect(readPermissions(undefined)).toBeUndefined();
    expect(readPermissions(null)).toBeUndefined();
    expect(readPermissions({})).toEqual({});
    expect(
      readPermissions({
        calendar: "change",
        files: "read",
        hosts: [" API.Open-Meteo.com ", "tiles.example.org:8443"],
      }),
    ).toEqual({
      calendar: "change",
      files: "read",
      hosts: ["api.open-meteo.com", "tiles.example.org:8443"],
    });
    expect(readPermissions({ hosts: [] })).toEqual({});
  });

  it("says what to change for anything else", () => {
    const eight = Array.from({ length: HOSTS_MOST }, (_, n) => `h${n}.example.com`);
    expect(readPermissions({ hosts: eight })?.hosts).toHaveLength(HOSTS_MOST);
    const bad: Array<[unknown, RegExp]> = [
      [["net"], /permissions is \{ calendar, files, hosts \}/],
      [{ network: true }, /not network: an app Eris makes reaches nothing else/],
      [{ calendar: "write" }, /permissions.calendar is read, or change/],
      [{ files: true }, /permissions.files is read, or change/],
      [{ hosts: "example.com" }, /a list of host names/],
      [{ hosts: [...eight, "h9.example.com"] }, /at most 8 hosts/],
      [{ hosts: [42] }, /Host 1 must be text/],
      [{ hosts: ["a.example.com", "A.example.com"] }, /a.example.com is named twice/],
    ];
    for (const [value, said] of bad) expect(() => readPermissions(value)).toThrow(said);
    for (const host of [
      "https://example.com",
      "example.com/path",
      "*.example.com",
      "*",
      "10.0.0.1",
      "127.0.0.1:8080",
      "[::1]",
      "localhost",
      "localhost:3000",
      "api.localhost",
      "example",
      "-bad.example.com",
      "a..b.com",
      "날씨.example.com",
    ]) {
      expect(namedHost(host), host).toBe(false);
      expect(() => readPermissions({ hosts: [host] }), host).toThrow(/Host 1: name the host/);
    }
  });

  it("becomes the permissions app.save takes, and reaches outside once it changes or fetches", () => {
    expect(permissionsOf({})).toEqual([]);
    const all = permissionsOf({ calendar: "change", files: "change", hosts: ["a.example.com"] });
    expect(all).toEqual([
      { permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] },
      { permission: "cmd:invoke", ids: ["desk.calendar.save"] },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "fs:write", paths: ["/**"] },
      { permission: "net:fetch", hosts: ["a.example.com"] },
    ]);
    expect(reachesOut(permissionsOf({ calendar: "read", files: "read" }))).toBe(false);
    expect(reachesOut(permissionsOf({ calendar: "change" }))).toBe(true);
    expect(reachesOut(permissionsOf({ files: "change" }))).toBe(true);
    expect(reachesOut(permissionsOf({ hosts: ["a.example.com"] }))).toBe(true);
  });

  it("marks each command only once it reaches outside", () => {
    const marked = readCommands([
      { name: "forecast", title: "Forecast", readOnly: true },
      { name: "share", title: "Share", irreversible: true },
    ]);
    const commands = contributionsOf("local.weather", marked ?? []);
    expect(
      commands.map(({ readOnly, irreversible, risk }) => ({ readOnly, irreversible, risk })),
    ).toEqual([
      { readOnly: true, irreversible: undefined, risk: undefined },
      { readOnly: undefined, irreversible: true, risk: "send" },
    ]);
    const outward = permissionsOf({ hosts: ["api.open-meteo.com"] });
    expect(() => checkMarks(commands, outward)).not.toThrow();
    const bare = contributionsOf("local.weather", [{ name: "post", title: "Post" }]);
    expect(() => checkMarks(bare, outward)).toThrow(/Command post: .*mark each command readOnly/);
    expect(() => checkMarks(commands, permissionsOf({ calendar: "read" }))).toThrow(
      /Command forecast: leave readOnly and irreversible out/,
    );
    expect(() => checkMarks(bare, permissionsOf({ files: "read" }))).not.toThrow();
    expect(() =>
      readCommands([{ name: "both", title: "Both", readOnly: true, irreversible: true }]),
    ).toThrow(/Command 1: give readOnly or irreversible, not both/);
    expect(() => readCommands([{ name: "x", title: "X", readOnly: "yes" }])).toThrow(
      /Command 1: readOnly is true or left out/,
    );
  });

  it("goes into the manifest she saves, kept when a change leaves it out", () => {
    const made = readMake({
      name: "Weather",
      html: "<p>",
      permissions: { hosts: ["api.open-meteo.com"] },
      commands: [{ name: "forecast", title: "Forecast", readOnly: true }],
    });
    const { manifest } = appOf(made, "local.weather", "en", USUAL);
    expect(manifest.permissions).toEqual([
      { permission: "net:fetch", hosts: ["api.open-meteo.com"] },
    ]);
    const plain = readMake({ name: "Weather", html: "<p>" });
    const kept = appOf(
      plain,
      "local.weather",
      "en",
      USUAL,
      manifest.contributes?.commands,
      manifest.permissions,
    );
    expect(kept.manifest.permissions).toEqual(manifest.permissions);
    const none = readMake({ name: "Weather", html: "<p>", permissions: {}, commands: [] });
    expect(
      appOf(none, "local.weather", "en", USUAL, [], manifest.permissions).manifest,
    ).not.toHaveProperty("permissions");
    // Marks that do not match what it reaches are refused before anything is saved.
    const unmarked = readMake({
      name: "Weather",
      html: "<p>",
      permissions: { hosts: ["api.open-meteo.com"] },
      commands: [{ name: "forecast", title: "Forecast" }],
    });
    expect(() => appOf(unmarked, "local.weather", "en", USUAL)).toThrow(/Command forecast/);
    // A sketch reaches nothing: its tool takes no permissions.
    expect(
      readMake({ title: "Map", html: "<p>", permissions: { files: "read" } }, "title"),
    ).not.toHaveProperty("permissions");
  });
});
