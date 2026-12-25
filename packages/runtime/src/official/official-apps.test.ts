// desk.apps.official (official-apps.ts): the official apps the build's catalog holds, each with
// whether app.list holds it, and the release's groups, read without the network.
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import { groupText } from "../settings-ui/market-words";
import { officialApps } from "./catalog";
import { defineOfficialApps } from "./official-apps";

interface Answer {
  apps: Array<{
    id: string;
    name: string;
    icon: string | null;
    groups: string[];
    installed: boolean;
  }>;
  groups: Array<{ id: string; name: string; apps: string[] }>;
}

function desk(language: Language, installed: string[]) {
  const specs = new Map<string, CommandSpec>();
  const commands = {
    define: vi.fn((id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    }),
  };
  const call = vi.fn(async (method: string, _params?: unknown) => {
    if (method === "app.list") return { apps: installed.map((id) => ({ id })) };
    throw new Error(`unexpected ${method}`);
  });
  const off = defineOfficialApps(commands, { call } as never, () => language);
  const run = async () => {
    const spec = specs.get("desk.apps.official");
    if (!spec) throw new Error("desk.apps.official is not defined");
    return (await spec.run({}, {} as never)) as Answer;
  };
  return { specs, call, off, run };
}

describe("desk.apps.official", () => {
  it("answers the official apps with names in the desk's language and whether each is installed", async () => {
    const { run } = desk("ko", ["endue.docker", "endue.notes"]);
    const answer = await run();
    expect(answer.apps.map((a) => a.id)).toEqual(officialApps.map((a) => a.id));
    const docker = answer.apps.find((a) => a.id === "endue.docker");
    expect(docker).toEqual({
      id: "endue.docker",
      name: "Docker",
      icon: "box",
      groups: ["dev-tools"],
      installed: true,
    });
    const database = answer.apps.find((a) => a.id === "endue.database");
    expect(database).toEqual({
      id: "endue.database",
      name: "데이터베이스",
      icon: "database",
      groups: ["dev-tools"],
      installed: false,
    });
    // An app installed that the catalog does not hold is no official app.
    expect(answer.apps.some((a) => a.id === "endue.notes")).toBe(false);
    expect(answer.groups).toEqual([
      {
        id: "dev-tools",
        name: groupText("ko", "dev-tools"),
        apps: [
          "endue.docker",
          "endue.docker-studio",
          "endue.database",
          "endue.api-studio",
          "endue.ports",
          "endue.network",
          "endue.traffic",
          "endue.local-models",
          "endue.git-studio",
          "endue.usage",
        ],
      },
    ]);
    expect(answer.groups[0]?.name).toBe("개발자 도구");
  });

  it("says each name in English on an English desk", async () => {
    const { run } = desk("en", []);
    const answer = await run();
    expect(answer.apps.find((a) => a.id === "endue.astronomy")).toMatchObject({
      name: "Solar system",
      groups: [],
      installed: false,
    });
    expect(answer.groups.map((g) => g.name)).toEqual(["Developer tools"]);
  });

  it("reads no network", async () => {
    const { run, call } = desk("en", ["endue.docker"]);
    await run();
    expect(call.mock.calls.map(([method]) => method)).toEqual(["app.list"]);
    expect(call).not.toHaveBeenCalledWith("net.fetch", expect.anything());
    expect(call).not.toHaveBeenCalledWith("market.list", expect.anything());
  });

  it("fails as app.list fails, so a caller keeps what it has", async () => {
    const { run, call } = desk("en", []);
    call.mockRejectedValueOnce(new Error("permission_denied"));
    await expect(run()).rejects.toThrow("permission_denied");
  });

  it("is no agent's tool", () => {
    const { specs, off } = desk("en", []);
    const spec = specs.get("desk.apps.official");
    expect(spec).toBeDefined();
    expect(spec?.agent).toBeUndefined();
    expect(spec?.owner).toBe("desk");
    off();
    expect(specs.has("desk.apps.official")).toBe(false);
  });
});
