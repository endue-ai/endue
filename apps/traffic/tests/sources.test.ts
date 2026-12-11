import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
import { app, json } from "./harness";

type Source = {
  id: string;
  name: string;
  address: string;
  hosts: string[];
  size: number;
  holds: string[];
  detail: string;
  type: string;
  licence: string;
  licencePage: string;
  attribution: string;
};
const { sources, makers } = json("ui/place-sources.json") as {
  sources: Source[];
  makers: Array<{ type: string; licence: string; attribution: string }>;
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

it("every source names its address, size, licence, attribution and what it holds", () => {
  expect(sources.length).toBeGreaterThan(0);
  expect(new Set(sources.map(({ id }) => id)).size).toBe(sources.length);
  for (const source of sources) {
    for (const key of ["id", "name", "type", "licence", "attribution"] as const)
      expect(source[key], `${source.id} ${key}`).toMatch(/\S/);
    const address = new URL(source.address.replace("{month}", "2026-12"));
    expect(address.protocol, source.id).toBe("https:");
    expect(source.hosts, source.id).toContain(address.host);
    expect(new URL(source.licencePage).protocol, source.id).toBe("https:");
    expect(source.size, source.id).toBeGreaterThan(0);
    // One fetch brings at most what the bridge carries.
    expect(source.size, source.id).toBeLessThanOrEqual(64 * 1024 * 1024);
    expect(source.holds.length, source.id).toBeGreaterThan(0);
    for (const kind of source.holds) expect(["places", "networks"]).toContain(kind);
    expect(["countries", "cities", "networks"]).toContain(source.detail);
    expect(source.address, source.id).toMatch(/\.mmdb(\.gz)?$/);
  }
  for (const maker of makers) for (const value of Object.values(maker)) expect(value).toMatch(/\S/);
});

it("the manifest's net:fetch hosts are exactly the sources' hosts", () => {
  const { permissions } = json("app.json") as {
    permissions: Array<{ permission: string; hosts?: string[] }>;
  };
  const fetches = permissions.filter(({ permission }) => permission.startsWith("net:"));
  expect(fetches).toHaveLength(1);
  expect(fetches[0]?.permission).toBe("net:fetch");
  expect([...(fetches[0]?.hosts ?? [])].sort()).toEqual(
    [...new Set(sources.flatMap(({ hosts }) => hosts))].sort(),
  );
});

it("the app ships no address database", () => {
  const found = files(app).map((path) => relative(app, path));
  expect(found.filter((path) => /\.mmdb(\.gz)?$|\.(csv|dat)(\.gz)?$/i.test(path))).toEqual([]);
});
