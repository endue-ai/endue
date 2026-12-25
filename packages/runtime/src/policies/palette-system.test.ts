// desk.search's "This computer" group (ADR 0663): the system index, asked as the agent that
// searches, so the core's rules for that agent hold: the desk's own folders never come back, and
// opening a result only shows it.
import {
  type AppInfo,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type Language,
  type SearchHit,
  stubCommands,
} from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { PolicyHub } from "../hub";
import { invokeAsEris } from "./agent-tool-test";
import { installPalette } from "./palette";

const palette: AppInfo = {
  id: "desk.palette",
  status: "ready",
  enabled: true,
  builtIn: true,
  revision: 1,
  manifest: { id: "desk.palette", version: "0.1.0", kind: "ui", entry: "ui/index.html" },
};

/** The index as the core answers it: the desk's own folder is kept from every caller but itself. */
const INDEX: SearchHit[] = [
  { id: "os:1", title: "passport.pdf", detail: "/Users/a/Documents/passport.pdf", kind: "file" },
  { id: "os:2", title: "passport.json", detail: "/Users/a/.desk/passport.json", kind: "file" },
  { id: "os:3", title: "Passport.app", detail: "/Applications/Passport.app", kind: "application" },
];

function desk(language: Language = "en") {
  const asked: Array<{ method: string; caller: string | undefined; params: unknown }> = [];
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const stub = browserStub({
    ...registry.handlers,
    "search.system": (params, caller) => {
      asked.push({ method: "search.system", caller, params });
      const own = caller === undefined || caller === "desk";
      return { hits: INDEX.filter((hit) => own || !hit.detail?.includes("/.desk/")) };
    },
    "search.open": (params, caller) => {
      asked.push({ method: "search.open", caller, params });
      return {};
    },
  });
  const bridge = new BridgeClient(stub);
  const hub = new PolicyHub(bridge);
  hub.apply([palette]);
  const policy = installPalette({ hub, bridge, language: () => language });
  return { bridge, hub, asked, policy };
}

it("an agent:eris search returns the system index as Eris may see it, paths and kinds only", async () => {
  const { bridge, hub, asked, policy } = desk();
  await hub.commands.settled();
  const answer = (await invokeAsEris(bridge, "desk.search", {
    query: "passport",
    groups: ["This computer"],
  })) as { groups: Array<{ provider: string; title: string; results: unknown[] }> };
  expect(asked).toEqual([
    {
      method: "search.system",
      caller: "agent:eris",
      params: { query: "passport", scope: { permission: "search:system" } },
    },
  ]);
  expect(answer.groups).toEqual([
    {
      provider: "search.system",
      title: "This computer",
      results: [
        {
          id: "os:1",
          title: "passport.pdf",
          detail: "/Users/a/Documents/passport.pdf",
          kind: "file",
          actions: [{ command: "desk.search.reveal", title: "Show", args: { id: "os:1" } }],
        },
        {
          id: "os:3",
          title: "Passport.app",
          detail: "/Applications/Passport.app",
          kind: "application",
          actions: [{ command: "desk.search.reveal", title: "Show", args: { id: "os:3" } }],
        },
      ],
    },
  ]);
  expect(JSON.stringify(answer)).not.toContain(".desk/");
  policy.dispose();
});

it("the system index is asked only when its group is named, and only for a caller of its own", async () => {
  const { bridge, hub, asked, policy } = desk();
  await hub.commands.settled();
  await invokeAsEris(bridge, "desk.search", { query: "passport" });
  // The runtime's own call names no caller: it never searches the computer as the desk.
  await hub.commands.run("desk.search", { query: "passport", groups: ["system"] });
  expect(asked).toEqual([]);
  await invokeAsEris(bridge, "desk.search", { query: "passport", groups: ["search.system"] });
  expect(asked.map((a) => a.caller)).toEqual(["agent:eris"]);
  policy.dispose();
});

it("on a desk that speaks Korean the groups answer to their names there and to the English ones", async () => {
  const { bridge, hub, policy } = desk("ko");
  hub.commands.define("desk.settings.find", {
    title: "Search settings",
    owner: "desk",
    agent: { description: "Finds settings.", readOnly: true },
    run: () => ({
      results: [{ id: "s", title: "Theme", actions: [{ command: "desk.x", title: "Open" }] }],
    }),
  });
  await hub.commands.settled();
  const found = async (group: string) => {
    const answer = await invokeAsEris(bridge, "desk.search", {
      query: "passport",
      groups: [group],
    });
    return (answer as { groups: Array<{ title: string; results: unknown[] }> }).groups.map((g) => [
      g.title,
      g.results.length,
    ]);
  };
  for (const name of ["This computer", "이 컴퓨터", "system"])
    expect(await found(name), name).toEqual([["이 컴퓨터", 2]]);
  for (const name of ["Settings", "settings", "설정", "desk.settings.find"])
    expect(await found(name), name).toEqual([["설정", 1]]);
  expect(await found("창")).toEqual([]);
  policy.dispose();
});

it("desk.search.reveal opens a result as its caller, so an agent's open only shows the file", async () => {
  const { bridge, hub, asked, policy } = desk();
  await hub.commands.settled();
  expect(hub.commands.readOnly("desk.search.reveal")).toBe(false);
  await invokeAsEris(bridge, "desk.search.reveal", { id: "os:1" });
  expect(asked).toEqual([
    {
      method: "search.open",
      caller: "agent:eris",
      params: { id: "os:1", scope: { permission: "search:system" } },
    },
  ]);
  policy.dispose();
});
