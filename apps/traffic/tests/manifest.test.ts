import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { readersFor } from "@endue-ai/owners/index.js";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { PROGRAMS } from "../ui/readers.js";
import { app, json, SOURCES } from "./harness";

const specs = join(app, "../../specs");
const manifest = (): AppManifest => json("app.json");
const command = (id: string) =>
  manifest().contributes?.commands?.find((one) => one.id === `endue.traffic.${id}`);

function validator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  // The manifest references the item, view and connector specs, which reference it back.
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0"])
    for (const name of readdirSync(join(specs, spec)).sort())
      if (name.endsWith(".schema.json"))
        ajv.addSchema(JSON.parse(readFileSync(join(specs, spec, name), "utf8")));
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

/** Every file under `dir`, as an absolute path. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

it("is endue.traffic: a UI app, autoload, one main surface, Traffic and 트래픽", () => {
  const validate = validator();
  expect(validate(manifest()), JSON.stringify(validate.errors)).toBe(true);
  expect(manifest()).toMatchObject({
    ...{ id: "endue.traffic", name: "Traffic", kind: "ui", entry: "ui/index.html", autoload: true },
    messages: "messages",
    surfaces: [{ id: "main", title: "Traffic", titleMessage: "title", placement: "center" }],
  });
  expect(manifest().surfaces).toHaveLength(1);
  expect(readdirSync(join(app, "messages")).sort()).toEqual([
    "de.json",
    "en.json",
    "fr.json",
    "ja.json",
    "ko.json",
    "zh.json",
  ]);
  expect(json("messages/en.json").title).toBe("Traffic");
  expect(json("messages/ko.json").title).toBe("트래픽");
});

it("may run only the readers' programs by full path and reaches only the sources' hosts", () => {
  const programs = (["macos", "linux"] as const).flatMap((platform) => {
    const owned = readersFor(platform);
    if (owned === "unsupported") throw new Error(`no readers for ${platform}`);
    return [...PROGRAMS[platform], owned.processes.program];
  });
  const folder = [`\${home}/.endue/traffic/**`];
  expect(manifest().permissions?.slice(0, 4)).toEqual([
    { permission: "proc:spawn", commands: programs },
    { permission: "cmd:invoke", ids: Object.values(SOURCES) },
    { permission: "fs:read", paths: folder },
    { permission: "fs:write", paths: folder },
  ]);
  for (const program of programs) expect(program).toMatch(/^\/(usr\/)?s?bin\/\w+$/);
  const declared = JSON.stringify(manifest().permissions);
  expect(declared).not.toMatch(/"net:(?!fetch)|pty/);

  // Each feeds the owners and only reads.
  const terminal = JSON.parse(readFileSync(join(app, "../terminal/app.json"), "utf8"));
  const sessions = (terminal as AppManifest).contributes?.commands?.find(
    ({ id }) => id === SOURCES.terminals,
  );
  expect(sessions?.readOnly).toBe(true);

  const sources = files(join(app, "ui")).map((path) => [
    relative(app, path),
    readFileSync(path, "utf8"),
  ]);
  expect(sources.length).toBeGreaterThan(10);
  for (const [path, source] of sources) {
    expect(source, path).not.toMatch(
      /\/bin\/(ba|z|da|k|c|tc|fi)?sh\b|["'`](ba|z|da)?sh["'`]|cmd\.exe|powershell/i,
    );
    expect(source, path).not.toMatch(/WebSocket|XMLHttpRequest|["'`]net\.(?!fetch)/);
    // The page's own asset is the one thing fetched, from the app's folder.
    if (path !== "ui/main.js") expect(source, path).not.toMatch(/\bfetch\(/);
    // Only the download the person starts fetches.
    if (path !== "ui/download.js") expect(source, path).not.toMatch(/["'`]net\./);
  }
});

it("adds net:fetch for the sources' hosts and fs:read for a chosen file", () => {
  const { sources } = json("ui/place-sources.json") as { sources: Array<{ hosts: string[] }> };
  expect(manifest().permissions?.slice(4, 6)).toEqual([
    { permission: "net:fetch", hosts: [...new Set(sources.flatMap(({ hosts }) => hosts))] },
    { permission: "fs:read", paths: ["/**"] },
  ]);
});

it("carries the outline as one asset whose source and licence the README names", () => {
  const assets = files(join(app, "assets"));
  expect(assets.map((path) => relative(app, path))).toEqual(["assets/outline.txt"]);
  expect(statSync(join(app, "assets/outline.txt")).size).toBeLessThan(1024 * 1024);
  const main = readFileSync(join(app, "ui/main.js"), "utf8");
  expect(main).toContain('fetch(new URL("../assets/outline.txt", import.meta.url))');
  const readme = readFileSync(join(app, "README.md"), "utf8");
  expect(readme).toMatch(/Natural Earth/);
  expect(readme).toMatch(/public domain/i);
  expect(readme).toContain("dev/make-outline.mjs");
  // The permissions gain the brain's question and the command that brings the window forward.
  expect(manifest().permissions?.slice(6, 8)).toEqual([
    { permission: "brain:ask" },
    { permission: "cmd:invoke", ids: ["desk.apps.open"] },
  ]);
});

it("adds ui:notify and the two stop commands, and the notice settings", () => {
  expect(manifest().permissions?.slice(8, 10)).toEqual([
    { permission: "ui:notify" },
    { permission: "cmd:invoke", ids: ["endue.ports.stop", "desk.agents.stop"] },
  ]);
  // And what a missing app is, with an official one's install on the person's press (#1944).
  expect(manifest().permissions?.slice(10)).toEqual([
    { permission: "cmd:invoke", ids: ["desk.apps.need", "desk.apps.install-official"] },
  ]);
  expect(manifest().permissions).toHaveLength(11);
  const settings = manifest().contributes?.settings ?? {};
  expect(settings["endue.traffic.baseline"]).toMatchObject({
    ...{ kind: "integer", default: 14, minimum: 1, maximum: 90 },
  });
  expect(settings["endue.traffic.notice-addresses"]).toMatchObject({
    ...{ kind: "boolean", default: false },
  });
  expect(settings["endue.traffic.notices"]).toMatchObject({ kind: "boolean", default: false });
  // Every rule is off until notices are turned on once.
  const rules = settings["endue.traffic.rules"] as {
    kind: string;
    default: Record<string, unknown>;
  };
  expect(rules.kind).toBe("object");
  expect(rules.default).toEqual({
    newNetwork: { on: false },
    newCountry: { on: false },
    largeUpload: { on: false, megabytes: 50, minutes: 5 },
    runReachingOut: { on: false },
    listed: { on: false, addresses: [] },
  });
  for (const key of ["notices", "rules", "baseline", "notice-addresses"])
    expect(settings[`endue.traffic.${key}`]?.description, key).toMatch(/Agents cannot change/);
});

it("contributes its commands and settings", () => {
  for (const id of ["connections", "destinations", "show"]) {
    expect(command(id), id).toMatchObject({ agent: true, readOnly: true });
    expect(command(id)?.description, id).toBeTruthy();
    expect(command(id)?.args, id).toMatchObject({ type: "object", additionalProperties: false });
  }
  const args = (id: string) => {
    const { properties = {} } = (command(id)?.args ?? {}) as { properties?: object };
    return Object.keys(properties).sort();
  };
  expect(args("connections")).toEqual(["owner", "pid", "run"]);
  expect(args("destinations")).toEqual(["owner", "run", "since"]);
  expect(args("show")).toEqual(["owner", "place", "run"]);
  expect(command("clear")).toMatchObject({ irreversible: true });
  expect(command("clear")?.agent).toBeFalsy();
  expect(command("clear")?.readOnly).toBeFalsy();
  expect(manifest().contributes?.commands).toHaveLength(4);

  expect(manifest().contributes?.settings).toEqual({
    "endue.traffic.interval": expect.objectContaining({
      ...{ kind: "integer", default: 2, minimum: 1, maximum: 30 },
    }),
    "endue.traffic.home": expect.objectContaining({
      ...{ kind: "object", default: {} },
      description: expect.stringMatching(/never looked up/i),
    }),
    "endue.traffic.keep": expect.objectContaining({
      ...{ kind: "integer", default: 24, minimum: 1, maximum: 168 },
    }),
    "endue.traffic.lookup-names": expect.objectContaining({
      ...{ kind: "boolean", default: false },
      description: expect.stringMatching(/each lookup asks the DNS server/i),
    }),
    "endue.traffic.notices": expect.anything(),
    "endue.traffic.rules": expect.anything(),
    "endue.traffic.baseline": expect.anything(),
    "endue.traffic.notice-addresses": expect.anything(),
  });
});

it("keeps every file under 400 lines and the README under 40", () => {
  const lines = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n").length;
  const found = files(app);
  expect(found.length).toBeGreaterThan(25);
  for (const path of found) expect(lines(path), relative(app, path)).toBeLessThan(400);
  expect(lines(join(app, "README.md"))).toBeLessThan(40);
});
