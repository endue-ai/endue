// The core's own settings against the bundled apps' manifests. The desk's Rust core knows only what
// the manifests declare (ADR 0080): a setting of the core's under an app's name that the app leaves
// out reads there as a misspelt one ("desk.shell has no setting edges"), and its value in init.yaml
// goes unchecked. So such an app declares it too, in the same shape.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AppManifest, SettingContribution } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "./defaults";

const APPS = join(import.meta.dirname, "../../../../apps");

const declared = new Map(
  readdirSync(APPS)
    .map((name) => join(APPS, name, "app.json"))
    .filter((path) => existsSync(path))
    .map((path) => JSON.parse(readFileSync(path, "utf8")) as AppManifest)
    .map((app) => [app.id, app.contributes?.settings ?? {}] as const)
    .filter(([, settings]) => Object.keys(settings).length > 0),
);

/** The app a setting's name falls under, as the core finds it: the longest id it starts with. */
const ownerOf = (name: string) =>
  [...declared.keys()]
    .filter((id) => name.startsWith(`${id}.`))
    .sort((a, b) => b.length - a.length)
    .at(0);

/** What a value is checked against, without the words. */
const shape = (setting: SettingContribution | undefined) => {
  const { description: _, ...rest } = setting ?? {};
  return rest;
};

const shared = Object.keys(CORE_SETTINGS).flatMap((name) => {
  const owner = ownerOf(name);
  return owner ? [[name, owner] as const] : [];
});

describe("the core's settings under a bundled app's name", () => {
  it("finds the ones the shell, the theme and the notifications hold", () => {
    expect(shared.map(([name]) => name)).toEqual(
      expect.arrayContaining(["desk.shell.edges", "desk.theme.scheme", "desk.notify.dnd"]),
    );
  });

  it.each(shared)("%s is declared by %s too, in the same shape", (name, owner) => {
    expect(shape(declared.get(owner)?.[name])).toEqual(shape(CORE_SETTINGS[name]));
  });
});
