// @vitest-environment jsdom
// Settings, Local MCP servers, a server's Tools (ADR 0563): opening it calls mcp.tools and lists each
// tool with a switch; the switch calls mcp.setTool; the panel stays open across a redraw.
import { BridgeClient, browserStub, type McpServer, type McpTool } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountLocalMcp } from "./local-mcp";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function mount() {
  const servers: McpServer[] = [
    {
      id: "notes",
      source: "device",
      command: "notes-mcp",
      args: [],
      env: [],
      enabled: true,
      state: "ready",
      tools: 2,
    },
  ];
  const tools: McpTool[] = [
    { name: "find", description: "Finds notes.", readOnly: true, enabled: true },
    { name: "delete", readOnly: false, enabled: true },
  ];
  const stub = browserStub({
    "mcp.list": () => ({ revision: 1, servers }),
    "mcp.tools": () => ({ tools }),
    "mcp.setTool": ({ tool, enabled }) => {
      const found = tools.find((t) => t.name === tool);
      if (found) found.enabled = enabled;
      return { revision: 2 };
    },
  });
  const section = mountLocalMcp({ bridge: new BridgeClient(stub), language: "en" });
  document.body.append(section.el);
  return { section, stub };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("Settings, Local MCP servers, tools", () => {
  it("lists each tool with a switch and turns one off", async () => {
    const { section, stub } = mount();
    await section.ready;
    const panel = () => {
      const found = section.el.querySelector<HTMLDetailsElement>('[data-mcp-tools="notes"]');
      if (!found) throw new Error("no tools panel");
      return found;
    };
    panel().open = true;
    panel().dispatchEvent(new Event("toggle"));
    await settle();
    await settle();
    expect(stub.calls.some((c) => c.method === "mcp.tools")).toBe(true);
    const find = panel().querySelector('[data-mcp-tool="find"]');
    expect(find?.textContent).toContain("Read only");
    expect(find?.textContent).toContain("Finds notes.");
    expect(panel().querySelector("summary")?.textContent).toBe("Tools: 2 of 2 on");
    const box = panel().querySelector<HTMLInputElement>('[data-mcp-tool="delete"] input');
    if (!box) throw new Error("no switch");
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await settle();
    await settle();
    await settle();
    const set = stub.calls.find((c) => c.method === "mcp.setTool");
    expect(set?.params).toMatchObject({ id: "notes", tool: "delete", enabled: false });
    expect(panel().querySelector("summary")?.textContent).toBe("Tools: 1 of 2 on");
    stub.emit({ event: "mcp.changed", data: { id: "notes", revision: 2 } });
    await settle();
    await section.idle();
    expect(panel().open).toBe(true);
  });
});
