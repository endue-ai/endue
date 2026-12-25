import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BridgeClient } from "@endue-ai/bridge";
import { expect, it } from "vitest";
import type { CommandSpec, Commands } from "../commands";
import { MAKE_TOOL } from "../eris-make/specs";
import { ORDER } from "./app-order";
import { installMarketTools } from "./app-tools";

/** The agent descriptions of the market's two commands, as the runtime defines them. */
function marketDescriptions(): Record<string, string | undefined> {
  const specs = new Map<string, CommandSpec>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    },
    list: () => [],
    onChange: () => () => {},
  } as unknown as Commands;
  installMarketTools({} as BridgeClient, commands, async () => ({}));
  const of = (id: string) => specs.get(id)?.agent?.description;
  return { search: of("desk.market.search"), install: of("desk.market.install") };
}

it("names an installed command, the offered official app, the market and making one, in that order", () => {
  const places = [
    "installed app's command",
    "desk.market.install",
    "desk.market.search",
    "desk.eris.app.make",
  ].map((part) => ORDER.indexOf(part));
  expect(places.every((at) => at >= 0)).toBe(true);
  expect([...places].sort((a, b) => a - b)).toEqual(places);
  expect(ORDER).toContain("The person's own words come first");
  expect(ORDER).toContain("make an app, make it");
  expect(ORDER).toContain("look in the market, search it");
});

it("ends the description of every tool it concerns", () => {
  const { search, install } = marketDescriptions();
  for (const description of [MAKE_TOOL.description, search, install]) {
    expect(description?.endsWith(` ${ORDER}`)).toBe(true);
    expect(description?.split(ORDER)).toHaveLength(2);
  }
});

it("is written in one place", () => {
  const root = join(import.meta.dirname, "..");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return files(path);
      return /\.(ts|js|json)$/u.test(name) && !name.endsWith(".test.ts") ? [path] : [];
    });
  const holders = files(root).filter((path) =>
    readFileSync(path, "utf8").includes("The person's own words come first"),
  );
  expect(holders.map((path) => path.slice(root.length + 1))).toEqual(["policies/app-order.ts"]);
});
