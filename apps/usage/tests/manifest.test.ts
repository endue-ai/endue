import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import { READS, WRITES } from "../ui/source.js";
import { app, json, manifest } from "./harness";

const specs = join(app, "../../specs");
const command = (id: string) =>
  manifest().contributes?.commands?.find((one) => one.id === `endue.usage.${id}`);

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

it("is endue.usage: a UI app with a main window, the strip as a further one, and its catalogs", () => {
  const validate = validator();
  expect(validate(manifest()), JSON.stringify(validate.errors)).toBe(true);
  expect(manifest()).toMatchObject({
    ...{ id: "endue.usage", name: "Usage", kind: "ui", entry: "ui/index.html", autoload: true },
    messages: "messages",
    surfaces: [{ id: "main", title: "Usage", titleMessage: "title", placement: "center" }],
  });
  // The desk opens no second surface of an app as a floating window, so the strip is a further
  // window of this one, floated by the app (ADR 0531, the answer on #860).
  expect(manifest().surfaces).toHaveLength(1);
  expect(readdirSync(join(app, "messages")).sort()).toEqual(
    ["de", "en", "fr", "ja", "ko", "zh"].map((language) => `${language}.json`),
  );
  expect(json("messages/en.json").title).toBe("Usage");
  expect(json("messages/ko.json").title).toBe("사용량");
});

it("holds no net, proc or fs permission", () => {
  const strip = [
    "desk.apps.open",
    "desk.windows.list",
    "desk.windows.float",
    "desk.windows.pin",
    "desk.windows.resize",
    "desk.windows.close",
  ];
  expect(manifest().permissions).toEqual([
    {
      permission: "cmd:invoke",
      ids: [...Object.values(READS), ...Object.values(WRITES), ...strip],
    },
    { permission: "events:subscribe", names: ["agents.usage.changed", "agents.limits.changed"] },
    { permission: "ui:notify" },
  ]);
  for (const one of manifest().permissions ?? [])
    expect(one.permission).not.toMatch(/^(net|proc|fs|shell|brain|store|data):/);
  // Nor does the page reach the network or a process another way.
  for (const path of files(join(app, "ui")).filter((name) => name.endsWith(".js"))) {
    const source = readFileSync(path, "utf8");
    expect(source, path).not.toMatch(
      /["'`](net|proc|fs|data|brain|shell)\.\w+["'`]|WebSocket|XMLHttpRequest/,
    );
    // The app's own store only, for what the notices told (notices.js).
    for (const [, method] of source.matchAll(/["'`](store\.\w+)["'`]/g))
      expect(["store.get", "store.set"], path).toContain(method);
    if (!path.endsWith("main.js")) expect(source, path).not.toMatch(/\bfetch\(/);
  }
  expect(readFileSync(join(app, "ui/main.js"), "utf8")).toContain(
    'fetch(new URL("./prices.json", import.meta.url))',
  );
});

it("offers left and summary to agents read-only, and money is off", () => {
  for (const id of ["left", "summary"]) {
    expect(command(id), id).toMatchObject({ agent: true, readOnly: true });
    expect(command(id)?.description, id).toBeTruthy();
    expect(command(id)?.args, id).toMatchObject({ type: "object", additionalProperties: false });
  }
  const args = (id: string) =>
    Object.keys(((command(id)?.args ?? {}) as { properties?: object }).properties ?? {}).sort();
  expect(args("left")).toEqual(["account", "agent", "minutes"]);
  expect(args("summary")).toEqual(["from", "groupBy", "to"]);
  expect(command("summary")?.args).toMatchObject({ required: ["from", "to", "groupBy"] });
  for (const id of ["open", "show-strip"]) {
    expect(command(id), id).toBeTruthy();
    expect(command(id)?.agent, id).toBeFalsy();
  }
  expect(command("open")?.runs).toEqual({
    command: "desk.apps.open",
    args: { app: "endue.usage" },
  });
  expect(manifest().contributes?.commands).toHaveLength(4);
  expect(Object.keys(manifest().contributes?.settings ?? {})).toHaveLength(8);
  expect(manifest().contributes?.settings).toMatchObject({
    "endue.usage.money": { kind: "boolean", default: false },
    "endue.usage.prices": { kind: "object", default: {} },
    "endue.usage.strip": { kind: "boolean", default: false },
  });
  // The shipped table has no model: prices are a maintainer's change of data, never guessed.
  expect(json("ui/prices.json")).toEqual({ date: "", currency: "USD", models: {} });
});

it("declares the notices' settings and ui:notify, and nothing that reaches out", () => {
  expect(manifest().contributes?.settings).toMatchObject({
    "endue.usage.notices": { kind: "boolean", default: true },
    "endue.usage.warn-at": { kind: "array", default: [80, 95] },
    "endue.usage.warn-ahead": { kind: "integer", default: 30 },
    "endue.usage.notice-detail": { kind: "boolean", default: false },
    "endue.usage.notice-reset": { kind: "boolean", default: false },
  });
  const permissions = manifest().permissions ?? [];
  expect(permissions).toContainEqual({ permission: "ui:notify" });
  const ids = permissions.flatMap((one) => ("ids" in one ? (one.ids ?? []) : []));
  expect(ids).toEqual(expect.arrayContaining(["desk.agents.runs", "desk.agents.list"]));
  // Advice only: nothing that starts a run.
  expect(ids.filter((id) => /^desk\.agents\.(ask|dispatch|run|stop)/.test(id))).toEqual([
    "desk.agents.runs",
  ]);
  for (const one of permissions) expect(one.permission).not.toMatch(/^(net|proc|fs):/);
  expect(command("left")?.args).toMatchObject({
    properties: { minutes: { type: "integer", minimum: 1 } },
  });
});

it("the folder holds no image, no file over 400 lines and a README of at most 40", () => {
  const found = files(app);
  expect(found.length).toBeGreaterThan(30);
  for (const path of found) {
    expect(path, "an image").not.toMatch(/\.(png|jpe?g|gif|webp|svg|ico|bmp|avif|tiff?)$/i);
    const lines = readFileSync(path, "utf8").trimEnd().split("\n").length;
    expect(lines, relative(app, path)).toBeLessThan(400);
  }
  expect(
    readFileSync(join(app, "README.md"), "utf8").trimEnd().split("\n").length,
  ).toBeLessThanOrEqual(40);
});
