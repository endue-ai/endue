import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PROGRAMS } from "@endue-ai/owners/index.js";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { app, json, SOURCES } from "./harness";

const specs = join(app, "../../specs");
const manifest = (): AppManifest => json("app.json");
const command = (id: string) =>
  manifest().contributes?.commands?.find((one) => one.id === `endue.ports.${id}`);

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

it("is endue.ports, Ports and 포트: a UI app with one main surface and catalogs in the desk's languages", () => {
  const validate = validator();
  expect(validate(manifest()), JSON.stringify(validate.errors)).toBe(true);
  expect(manifest()).toMatchObject({
    ...{ id: "endue.ports", name: "Ports", kind: "ui", entry: "ui/index.html", autoload: true },
    messages: "messages",
    surfaces: [{ id: "main", title: "Ports", titleMessage: "title", placement: "center" }],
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
  expect(json("messages/en.json").title).toBe("Ports");
  expect(json("messages/ko.json").title).toBe("포트");
});

/** The commands Ports stops a process through, and opens a terminal with to start it again. */
const OWNERS = [
  ...["desk.agents.stop", "endue.terminal.interrupt", "endue.docker-studio.stop"],
  ...["endue.terminal.new", "endue.terminal.send"],
];

it("may run only the programs endue.owners' readers name and the signal program, and invoke only the sources and the owners' commands", () => {
  const programs = [...new Set([...PROGRAMS.macos, ...PROGRAMS.linux]), "/bin/kill"];
  expect(manifest().permissions).toEqual([
    { permission: "proc:spawn", commands: programs },
    { permission: "cmd:invoke", ids: [...Object.values(SOURCES), ...OWNERS] },
    // What a missing app is, and an official one's install on the person's press (#1944).
    { permission: "cmd:invoke", ids: ["desk.apps.need", "desk.apps.install-official"] },
    { permission: "ui:notify" },
  ]);
  for (const program of programs) expect(program).toMatch(/^\//);
});

it("adds the signal program, the owners' stop commands and the grace, and offers stop to agents as irreversible", () => {
  const [spawn, invoke] = manifest().permissions ?? [];
  expect(spawn).toMatchObject({ permission: "proc:spawn" });
  expect((spawn as { commands: string[] }).commands).toContain("/bin/kill");
  expect((invoke as { ids: string[] }).ids.slice(3)).toEqual(OWNERS);
  expect(manifest().contributes?.settings?.["endue.ports.grace"]).toMatchObject({
    ...{ kind: "integer", default: 5, minimum: 1, maximum: 60 },
  });
  const stop = command("stop");
  expect(stop).toMatchObject({ agent: true, irreversible: true, titleMessage: "command.stop" });
  expect(stop).not.toHaveProperty("readOnly");
  expect(stop?.description).toBeTruthy();
  expect(stop?.args).toMatchObject({
    type: "object",
    required: ["pid", "started"],
    additionalProperties: false,
    properties: {
      pid: { type: "integer", minimum: 1 },
      started: { type: "string" },
      tree: { type: "boolean" },
    },
  });
});

it("offers list, who and free to agents as read-only, stop as irreversible, and every filter as a command", () => {
  const offered = manifest().contributes?.commands?.filter((one) => one.agent);
  expect(offered?.map(({ id, readOnly }) => [id, readOnly])).toEqual([
    ["endue.ports.list", true],
    ["endue.ports.who", true],
    ["endue.ports.free", true],
    ["endue.ports.stop", undefined],
    ["endue.ports.wait", true],
    ["endue.ports.left", true],
  ]);
  for (const one of offered ?? []) expect(one.description, one.id).toBeTruthy();
  for (const filter of ["text", "owner", "project", "left", "network"])
    expect(command(`filter-${filter}`)?.titleMessage, filter).toBeTruthy();
  const open = command("open")?.args as { properties: Record<string, unknown> };
  expect(Object.keys(open.properties).sort()).toEqual(
    ["left", "network", "owner", "ports", "project", "run", "text"].sort(),
  );
  // A key of the whole desk would be one for the person to remember: the filters' keys are the window's.
  expect(manifest().contributes).not.toHaveProperty("keys");
  expect(manifest().contributes).not.toHaveProperty("keybindings");
});

it("offers wait and left to agents as read-only and adds the watch settings, and no permission", () => {
  const [wait, left] = [command("wait"), command("left")];
  for (const one of [wait, left]) {
    expect(one).toMatchObject({ agent: true, readOnly: true });
    expect(one).not.toHaveProperty("irreversible");
    expect(one?.description, one?.id).toBeTruthy();
  }
  expect(wait?.args).toMatchObject({
    type: "object",
    required: ["port", "state"],
    additionalProperties: false,
    properties: {
      port: { type: "integer", minimum: 1, maximum: 65_535 },
      state: { enum: ["taken", "free"] },
      timeoutSeconds: { type: "integer", minimum: 1, maximum: 120, default: 30 },
    },
  });
  const filters = (left?.args ?? {}) as { properties?: object };
  expect(Object.keys(filters.properties ?? {}).sort()).toEqual(["owner", "project", "run"]);
  expect(command("sweep")).toMatchObject({ titleMessage: "command.sweep" });
  expect(command("sweep")).not.toHaveProperty("agent");
  const settings = manifest().contributes?.settings ?? {};
  expect(settings["endue.ports.watch-interval"]).toMatchObject({
    ...{ kind: "integer", default: 15, minimum: 5, maximum: 300 },
  });
  expect(settings["endue.ports.watches"]).toMatchObject({ kind: "array" });
  // The same permissions as the stop's: notices use the ui:notify already declared.
  expect(manifest().permissions?.map(({ permission }) => permission)).toEqual([
    "proc:spawn",
    "cmd:invoke",
    "cmd:invoke",
    "ui:notify",
  ]);
});

it("every file stays under 400 lines and the README under 40", () => {
  const lines = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n").length;
  const found = files(app);
  expect(found.length).toBeGreaterThan(20);
  for (const path of found) expect(lines(path), relative(app, path)).toBeLessThan(400);
  expect(lines(join(app, "README.md"))).toBeLessThan(40);
});
