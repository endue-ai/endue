// @vitest-environment jsdom
// Settings, Local MCP servers, a server's Secrets (ADR 0564): the panel lists the names kept, Save
// sends the value once with mcp.setSecret and clears the field, Remove sends no value.
import { BridgeClient, browserStub, type McpServer } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountLocalMcp } from "./local-mcp";

function mount() {
  const servers: McpServer[] = [
    {
      id: "notes",
      source: "device",
      command: "notes-mcp",
      args: [],
      env: [],
      secrets: ["NOTES_TOKEN"],
      enabled: false,
      state: "off",
    },
  ];
  const stub = browserStub({
    "mcp.list": () => ({ revision: 1, servers }),
    "mcp.setSecret": ({ name, value }) => {
      const notes = servers[0];
      if (notes) {
        const names = new Set(notes.secrets ?? []);
        if (value) names.add(name);
        else names.delete(name);
        notes.secrets = [...names];
      }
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

describe("Settings, Local MCP servers, secrets", () => {
  it("keeps a value by name and never shows it", async () => {
    const { section, stub } = mount();
    await section.ready;
    const panel = () => {
      const found = section.el.querySelector<HTMLElement>('[data-mcp-secrets="notes"]');
      if (!found) throw new Error("no secrets panel");
      return found;
    };
    expect(panel().querySelector('[data-mcp-secret="NOTES_TOKEN"]')).not.toBeNull();
    expect(panel().querySelector("summary")?.textContent).toBe("Secrets: 1 in the keychain");
    const form = panel().querySelector<HTMLFormElement>("form");
    if (!form) throw new Error("no form");
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    expect(field("value").type).toBe("password");
    field("name").value = "OTHER_TOKEN";
    field("value").value = "s3cret-value";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(field("value").value).toBe("");
    await section.idle();
    const set = stub.calls.find((c) => c.method === "mcp.setSecret");
    expect(set?.params).toMatchObject({ id: "notes", name: "OTHER_TOKEN", value: "s3cret-value" });
    expect(panel().querySelector('[data-mcp-secret="OTHER_TOKEN"]')).not.toBeNull();
    expect(section.el.textContent).not.toContain("s3cret-value");
    panel().querySelector<HTMLButtonElement>('[data-mcp-secret="NOTES_TOKEN"] button')?.click();
    await section.idle();
    const removed = stub.calls.filter((c) => c.method === "mcp.setSecret").at(-1);
    expect(removed?.params).toEqual({
      id: "notes",
      name: "NOTES_TOKEN",
      scope: { permission: "connector:manage" },
    });
  });
});
