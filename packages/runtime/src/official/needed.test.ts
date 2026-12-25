/**
 * Acceptance tests of #1944: a control that needs a missing app asks the desk what it is
 * (`desk.apps.need`) and, for an official one, installs it on the person's press
 * (`desk.apps.install-official`), with the notice and its Undo (ADR 0901). Only the person, the
 * desk's notices and the desk's own apps (builtIn) may ask; an agent, a routine or a market app is
 * refused before anything is read or installed.
 */
import type { AppInfo, Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import type { NoticeInput } from "../notify";
import type { OfficialApp } from "./catalog";
import { defineNeeded, INSTALL_OFFICIAL, NEED, neededOf } from "./needed";

const PROJECTS = "endue.projects";
const NAMES = {
  en: "Projects",
  ko: "프로젝트",
  ja: "プロジェクト",
  zh: "项目",
  fr: "Projets",
  de: "Projekte",
};
const CATALOG: OfficialApp[] = [
  { id: PROJECTS, groups: ["dev-tools"], icon: null, names: NAMES, commands: [] },
];
const RELEASE = "https://release.example/apps.json";

const app = (id: string, builtIn: boolean, name?: string): AppInfo =>
  ({
    id,
    status: "ready",
    enabled: true,
    builtIn,
    revision: 1,
    ...(name ? { manifest: { id, version: "1.0.0", kind: "ui", name } } : {}),
  }) as AppInfo;

/** A desk with `listed` apps, whose release lists Projects to install, which may be `refused`. */
function deskOf(listed: AppInfo[], language: Language = "en", refused?: Error) {
  const calls: string[] = [];
  const installs: Record<string, unknown>[] = [];
  const notices: NoticeInput[] = [];
  const held = [...listed];
  const bridge = {
    call: vi.fn(async (method: string, params: Record<string, unknown>) => {
      calls.push(method);
      if (method === "market.list")
        return {
          problems: [],
          entries: [
            {
              market: RELEASE,
              entry: { id: PROJECTS, kind: "app", name: "Projects", version: "1.0.0" },
              verified: true,
              signer: "release",
              state: held.some((a) => a.id === PROJECTS) ? "installed" : "available",
              added: [],
            },
          ],
        };
      if (method === "app.install") {
        installs.push(params);
        if (refused) throw refused;
        const installed = app(String(params.id), true);
        held.push(installed);
        return { app: installed };
      }
      throw new Error(`unexpected ${method}`);
    }),
  };
  const specs = new Map<string, CommandSpec>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    },
    list: () => [...specs].map(([id, spec]) => ({ id, agent: spec.agent })),
    run: async (id: string, args?: unknown, caller?: string) => {
      const spec = specs.get(id);
      if (!spec) throw new Error(`no ${id}`);
      return spec.run(args, caller === undefined ? {} : { caller });
    },
  };
  defineNeeded(commands, {
    bridge: bridge as never,
    apps: () => held,
    language: () => language,
    catalog: CATALOG,
    notify: (input) => notices.push(input),
  });
  return { commands, calls, installs, notices, held, specs };
}

describe("what the desk says of an app a control needs", () => {
  it("names an installed app, an official one that is missing and any other", () => {
    const listed = [app("endue.ports", true, "Ports")];
    expect(neededOf("endue.ports", listed, "en", CATALOG)).toEqual({
      app: "endue.ports",
      installed: true,
      official: false,
      name: "Ports",
    });
    expect(neededOf(PROJECTS, listed, "ko", CATALOG)).toEqual({
      app: PROJECTS,
      installed: false,
      official: true,
      name: "프로젝트",
    });
    expect(neededOf("acme.gone", listed, "en", CATALOG)).toEqual({
      app: "acme.gone",
      installed: false,
      official: false,
      name: "acme.gone",
    });
  });

  it("answers the person, the desk's notices and the desk's own apps", async () => {
    const desk = deskOf([app("endue.ports", true)], "ja");
    const said = { app: PROJECTS, installed: false, official: true, name: "プロジェクト" };
    expect(await desk.commands.run(NEED, { app: PROJECTS })).toEqual(said);
    expect(await desk.commands.run(NEED, { app: PROJECTS }, "desk")).toEqual(said);
    expect(await desk.commands.run(NEED, { app: PROJECTS }, "endue.ports")).toEqual(said);
  });

  it("refuses an agent, a routine and a market app before it reads anything", async () => {
    const desk = deskOf([app("acme.market-app", false)]);
    for (const caller of ["agent:codex", "routine:morning", "acme.market-app", "acme.unknown"]) {
      await expect(desk.commands.run(NEED, { app: PROJECTS }, caller)).rejects.toThrow(
        /the person and the desk's own apps/,
      );
      await expect(desk.commands.run(INSTALL_OFFICIAL, { app: PROJECTS }, caller)).rejects.toThrow(
        /the person and the desk's own apps/,
      );
    }
    expect(desk.calls).toEqual([]);
  });

  it("is no tool of Eris's", () => {
    const desk = deskOf([]);
    const listed = desk.commands.list().filter((c) => c.id === NEED || c.id === INSTALL_OFFICIAL);
    expect(listed).toHaveLength(2);
    expect(listed.every((c) => c.agent === undefined)).toBe(true);
  });

  it("names both commands in the desk's language, as lists show them", () => {
    const desk = deskOf([], "ko");
    const title = (id: string) => {
      const spec = desk.specs.get(id)?.title;
      return typeof spec === "function" ? spec() : spec;
    };
    expect(title(NEED)).toBe("없는 앱이 무엇인지 알려 주기");
    expect(title(INSTALL_OFFICIAL)).toBe("공식 앱 설치");
  });
});

describe("installing an official app on the person's press", () => {
  it("installs it as the person's, not Eris's (ADR 0930)", async () => {
    const desk = deskOf([app("endue.ports", true)]);
    await desk.commands.run(INSTALL_OFFICIAL, { app: PROJECTS }, "endue.ports");
    expect(desk.installs.map((p) => p.why)).toEqual([undefined]);
  });

  it("installs the release's listing and posts the notice with Undo", async () => {
    const desk = deskOf([app("endue.ports", true)], "ko");
    const done = await desk.commands.run(INSTALL_OFFICIAL, { app: PROJECTS }, "endue.ports");
    expect(done).toMatchObject({ id: PROJECTS, installed: true, official: true });
    expect(desk.calls).toEqual(["market.list", "app.install"]);
    expect(desk.notices).toHaveLength(1);
    expect(desk.notices[0]?.title).toContain("프로젝트");
    expect(desk.notices[0]?.actions?.[0]).toMatchObject({
      command: "desk.market.undo-install",
      args: { app: PROJECTS },
    });
  });

  it("tells the person why it was not installed, in the desk's words, and nothing meant for Eris", async () => {
    const refused = new Error("app.install: invalid_params: the bundle's sha256 does not match");
    const { commands } = deskOf([app("endue.ports", true)], "en", refused);
    await expect(commands.run(INSTALL_OFFICIAL, { app: PROJECTS }, "endue.ports")).rejects.toThrow(
      "Projects was not installed. What arrived is not what the market lists, or it changed since you reviewed it. Review it again, then install.",
    );
    const korean = deskOf([app("endue.ports", true)], "ko", new Error("fetch failed: ETIMEDOUT"));
    const said = korean.commands.run(INSTALL_OFFICIAL, { app: PROJECTS }, "endue.ports");
    await expect(said).rejects.toThrow(/^프로젝트 설치를 마치지 못했습니다\. [^A-Za-z]+$/u);
  });

  it("installs nothing that the build's catalog does not list", async () => {
    const desk = deskOf([]);
    await expect(desk.commands.run(INSTALL_OFFICIAL, { app: "acme.tool" })).rejects.toThrow(
      /acme\.tool is not an official app/,
    );
    await expect(desk.commands.run(INSTALL_OFFICIAL, {})).rejects.toThrow(/Name the app/);
    expect(desk.calls).toEqual([]);
  });

  it("does nothing more for an app that is already installed", async () => {
    const desk = deskOf([app(PROJECTS, true)]);
    const done = await desk.commands.run(INSTALL_OFFICIAL, { app: PROJECTS });
    expect(done).toMatchObject({ id: PROJECTS, already: true });
    expect(desk.calls).toEqual([]);
    expect(desk.notices).toEqual([]);
  });
});
