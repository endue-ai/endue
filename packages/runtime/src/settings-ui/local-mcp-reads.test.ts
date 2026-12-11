// @vitest-environment jsdom
// Settings, Local MCP servers, a server's Resources and prompts (ADR 0566): opening it lists both;
// Show reads a resource or fills a prompt and shows the text; a server that is off says so.
import { BridgeClient, browserStub, type McpServer } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountLocalMcp } from "./local-mcp";

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function mount(ready = true) {
  const servers: McpServer[] = [
    {
      id: "notes",
      source: "device",
      command: "notes-mcp",
      args: [],
      env: [],
      enabled: ready,
      state: ready ? "ready" : "off",
    },
  ];
  // A server that is not connected answers unsupported, as the stub does for a method it lacks.
  const reads = {
    "mcp.resources": () => ({
      resources: [{ uri: "notes://today", name: "today", mimeType: "text/plain" }],
    }),
    "mcp.prompts": () => ({
      prompts: [{ name: "summarize", arguments: [{ name: "topic", required: true }] }],
    }),
  };
  const stub = browserStub({
    "mcp.list": () => ({ revision: 1, servers }),
    ...(ready ? reads : {}),
    "mcp.readResource": ({ uri }) => ({
      contents: [{ uri, text: "buy milk", cut: true }],
    }),
    "mcp.getPrompt": ({ name, arguments: args }) => ({
      messages: [{ role: "user", text: `${name} ${args?.topic}` }],
    }),
  });
  const section = mountLocalMcp({ bridge: new BridgeClient(stub), language: "en" });
  document.body.append(section.el);
  return { section, stub };
}

async function open(section: { el: HTMLElement }) {
  const panel = section.el.querySelector<HTMLDetailsElement>('[data-mcp-reads="notes"]');
  if (!panel) throw new Error("no reads panel");
  panel.open = true;
  panel.dispatchEvent(new Event("toggle"));
  await settle();
  return panel;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("Settings, Local MCP servers, resources and prompts", () => {
  it("reads a resource and fills a prompt", async () => {
    const { section, stub } = mount();
    await section.ready;
    const panel = await open(section);
    const resource = panel.querySelector('[data-mcp-resource="notes://today"]');
    expect(resource?.textContent).toContain("today");
    resource?.querySelector("button")?.click();
    await settle();
    expect(panel.querySelector(".local-mcp-text")?.textContent).toBe("buy milk");
    expect(panel.textContent).toContain("Cut here");

    const prompt = panel.querySelector<HTMLFormElement>('[data-mcp-prompt="summarize"]');
    const topic = prompt?.querySelector<HTMLInputElement>('input[name="topic"]');
    if (!prompt || !topic) throw new Error("no prompt form");
    expect(prompt.textContent).toContain("required");
    topic.value = "rust";
    prompt.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(panel.querySelector(".local-mcp-text")?.textContent).toBe("summarize rust");
    const got = stub.calls.find((c) => c.method === "mcp.getPrompt");
    expect(got?.params).toMatchObject({ id: "notes", arguments: { topic: "rust" } });
  });

  it("says to turn the server on when it is not connected", async () => {
    const { section } = mount(false);
    await section.ready;
    const panel = await open(section);
    expect(panel.textContent).toContain("Turn the server on");
  });
});
