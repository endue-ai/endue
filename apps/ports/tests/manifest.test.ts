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

it("may run only the programs endue.owners' readers name and invoke only the three read-only commands", () => {
  const programs = [...new Set([...PROGRAMS.macos, ...PROGRAMS.linux])];
  expect(manifest().permissions).toEqual([
    { permission: "proc:spawn", commands: programs },
    { permission: "cmd:invoke", ids: Object.values(SOURCES) },
    { permission: "ui:notify" },
  ]);
  for (const program of programs) expect(program).toMatch(/^\//);
});

it("offers list, who and free to agents as read-only and every filter as a command", () => {
  const offered = manifest().contributes?.commands?.filter((one) => one.agent);
  expect(offered?.map(({ id, readOnly }) => [id, readOnly])).toEqual([
    ["endue.ports.list", true],
    ["endue.ports.who", true],
    ["endue.ports.free", true],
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

it("every file stays under 400 lines and the README under 40", () => {
  const lines = (path: string) => readFileSync(path, "utf8").trimEnd().split("\n").length;
  const found = files(app);
  expect(found.length).toBeGreaterThan(20);
  for (const path of found) expect(lines(path), relative(app, path)).toBeLessThan(400);
  expect(lines(join(app, "README.md"))).toBeLessThan(40);
});
