// @vitest-environment jsdom
// Settings, Connections, "Local MCP servers" (ADR 0560): each server with its source, command line,
// state and tool count; Add server saves then turns on; the switch turns one on or off; only a server
// saved here can be removed; mcp.changed redraws, but not under a form being filled in.
import { BridgeClient, browserStub, type McpServer } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { commandLine, linesOf, mountLocalMcp } from "./local-mcp";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function mount() {
  const servers: McpServer[] = [
    {
      id: "notes",
      source: "init",
      command: "notes-mcp",
      args: ["--root", "/work/my notes"],
      env: [],
      enabled: true,
      state: "ready",
      tools: 4,
    },
    {
      id: "catalog",
      source: "device",
      label: "Catalog",
      command: "/opt/catalog",
      args: [],
      env: [],
      enabled: false,
      state: "off",
    },
  ];
  let revision = 1;
  const stub = browserStub({
    "mcp.list": () => ({ revision, servers }),
    "mcp.save": (params) => {
      const { id, label, command, url, args = [], env = [] } = params;
      servers.push({
        id,
        label,
        source: "device",
        command,
        url,
        args,
        env,
        enabled: false,
        state: "off",
      });
      revision += 1;
      return { revision };
    },
    "mcp.setEnabled": ({ id, enabled }) => {
      const server = servers.find((s) => s.id === id);
      if (server) Object.assign(server, { enabled, state: enabled ? "connecting" : "off" });
      revision += 1;
      return { revision };
    },
    "mcp.remove": ({ id }) => {
      servers.splice(
        servers.findIndex((s) => s.id === id),
        1,
      );
      revision += 1;
      return { revision };
    },
  });
  const bridge = new BridgeClient(stub);
  const section = mountLocalMcp({ bridge, language: "en" });
  document.body.append(section.el);
  const calls = () => stub.calls.map((c) => [c.method, c.params] as const);
  return { section, servers, stub, calls };
}

const row = (el: HTMLElement, id: string) => {
  const found = el.querySelector<HTMLElement>(`[data-mcp-server="${id}"]`);
  if (!found) throw new Error(`no row ${id}`);
  return found;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("Settings, Local MCP servers", () => {
  it("lists each server with its source, command line, state and tools", async () => {
    const { section } = mount();
    await section.ready;
    const notes = row(section.el, "notes");
    expect(notes.querySelector(".local-mcp-line")?.textContent).toBe(
      'notes-mcp --root "/work/my notes"',
    );
    expect(notes.textContent).toContain("Ready");
    expect(notes.textContent).toContain("init.yaml");
    expect(notes.textContent).toContain("4 tools");
    const catalog = row(section.el, "catalog");
    expect(catalog.textContent).toContain("Catalog");
    expect(catalog.textContent).toContain("This computer");
    expect(catalog.textContent).toContain("Off");
  });

  it("removes only a server saved on this computer", async () => {
    const { section, calls } = mount();
    await section.ready;
    expect(row(section.el, "notes").querySelector("[data-remove]")).toBeNull();
    row(section.el, "catalog").querySelector<HTMLButtonElement>("[data-remove]")?.click();
    await section.idle();
    expect(calls().at(-2)?.[0]).toBe("mcp.remove");
    expect(section.el.querySelector('[data-mcp-server="catalog"]')).toBeNull();
  });

  it("the switch turns a server on and off", async () => {
    const { section, calls } = mount();
    await section.ready;
    const toggle = row(section.el, "notes").querySelector<HTMLInputElement>("input[type=checkbox]");
    if (!toggle) throw new Error("no switch");
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));
    await section.idle();
    const set = calls().find(([method]) => method === "mcp.setEnabled");
    expect(set?.[1]).toMatchObject({ id: "notes", enabled: false });
    expect(row(section.el, "notes").textContent).toContain("Off");
  });

  it("Add server saves the definition, then turns it on", async () => {
    const { section, calls } = mount();
    await section.ready;
    const form = section.el.querySelector<HTMLFormElement>("[data-add-mcp]");
    if (!form) throw new Error("no form");
    const set = (name: string, value: string) => {
      (form.elements.namedItem(name) as HTMLInputElement).value = value;
    };
    set("id", "files");
    set("command", "files-mcp");
    set("args", "--root\n/work\n");
    set("env", "FILES_TOKEN");
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await section.idle();
    const methods = calls().map(([method]) => method);
    expect(methods.slice(-3)).toEqual(["mcp.save", "mcp.setEnabled", "mcp.list"]);
    const save = calls().find(([method]) => method === "mcp.save");
    expect(save?.[1]).toMatchObject({
      id: "files",
      command: "files-mcp",
      args: ["--root", "/work"],
      env: ["FILES_TOKEN"],
      revision: 1,
    });
    expect(row(section.el, "files").textContent).toContain("Connecting");
  });

  it("Add server takes a local server's URL in the command field", async () => {
    const { section, calls } = mount();
    await section.ready;
    const form = section.el.querySelector<HTMLFormElement>("[data-add-mcp]");
    if (!form) throw new Error("no form");
    (form.elements.namedItem("id") as HTMLInputElement).value = "web";
    (form.elements.namedItem("command") as HTMLInputElement).value = " http://127.0.0.1:4317/mcp ";
    (form.elements.namedItem("args") as HTMLTextAreaElement).value = "ignored";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await section.idle();
    const save = calls().find(([method]) => method === "mcp.save");
    expect(save?.[1]).toMatchObject({ id: "web", url: "http://127.0.0.1:4317/mcp" });
    expect(save?.[1]).not.toHaveProperty("command");
    expect(save?.[1]).not.toHaveProperty("args");
    expect(row(section.el, "web").querySelector(".local-mcp-line")?.textContent).toBe(
      "http://127.0.0.1:4317/mcp",
    );
  });

  it("mcp.changed redraws, but waits while a form is being filled in", async () => {
    const { section, servers, stub } = mount();
    await section.ready;
    const notes = servers[0];
    if (!notes) throw new Error("no server");
    notes.state = "failed";
    notes.error = "it exited";
    const field = section.el.querySelector<HTMLInputElement>("[data-add-mcp] input[name=id]");
    field?.focus();
    stub.emit({ event: "mcp.changed", data: { id: "notes", revision: 2 } });
    await settle();
    await section.idle();
    expect(row(section.el, "notes").textContent).toContain("Ready");
    field?.blur();
    await settle();
    await section.idle();
    const panel = row(section.el, "notes").querySelector('[role="alert"]');
    expect(panel?.querySelector(".desk-error-title")?.textContent).toMatch(
      /^This server did not start\. /,
    );
    expect(panel?.querySelector("pre")?.textContent).toBe("it exited");
  });

  it("reads lines and quotes arguments with spaces", () => {
    expect(linesOf(" a \n\n b\n")).toEqual(["a", "b"]);
    expect(commandLine({ command: "x", args: ["a b", "c"] })).toBe('x "a b" c');
  });
});
