// @vitest-environment jsdom
// Settings, Local MCP servers, Import from another app (ADR 0561): picking an app calls
// mcp.previewImport and shows each draft with its command line, variable names and status; drafts
// already added or that cannot run here cannot be ticked; Import saves each ticked draft through
// mcp.save; a missing file says so.
import {
  BridgeClient,
  browserStub,
  type McpImportDraft,
  type McpPreviewImportResult,
} from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountLocalMcp } from "./local-mcp";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const drafts: McpImportDraft[] = [
  {
    name: "filesystem",
    id: "filesystem",
    status: "new",
    command: "npx",
    args: ["-y", "server-filesystem", "/my files"],
    env: ["DEBUG", "GITHUB_TOKEN"],
    values: ["GITHUB_TOKEN"],
  },
  {
    name: "Catalog Copy",
    id: "catalog",
    status: "same",
    command: "/opt/catalog",
    args: [],
    env: [],
    values: [],
  },
  {
    name: "linear",
    status: "unsupported",
    args: [],
    env: [],
    values: [],
    reason: "a remote server (http), not a local program",
  },
];

function mount(answer: McpPreviewImportResult) {
  const stub = browserStub({
    "mcp.list": () => ({ revision: 1, servers: [] }),
    "mcp.previewImport": () => answer,
    "mcp.save": () => ({ revision: 2 }),
  });
  const section = mountLocalMcp({ bridge: new BridgeClient(stub), language: "en" });
  document.body.append(section.el);
  const panel = () => {
    const found = section.el.querySelector<HTMLElement>("[data-mcp-import]");
    if (!found) throw new Error("no import panel");
    return found;
  };
  return { section, stub, panel };
}

async function show(panel: HTMLElement, source: string) {
  const select = panel.querySelector<HTMLSelectElement>("select[name=source]");
  if (!select) throw new Error("no picker");
  select.value = source;
  select.dispatchEvent(new Event("change"));
  panel.querySelector<HTMLButtonElement>("[data-mcp-read]")?.click();
  await settle();
}

const draftRow = (panel: HTMLElement, name: string) => {
  const found = panel.querySelector<HTMLElement>(`[data-mcp-draft="${name}"]`);
  if (!found) throw new Error(`no draft ${name}`);
  return found;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("Settings, Local MCP servers, import", () => {
  it("previews what the picked app lists", async () => {
    const answer = { found: true, file: "~/.cursor/mcp.json", revision: 1, drafts };
    const { section, stub, panel } = mount(answer);
    await section.ready;
    await show(panel(), "cursor");
    const preview = stub.calls.find((c) => c.method === "mcp.previewImport");
    expect(preview?.params).toMatchObject({ source: "cursor" });
    const fs = draftRow(panel(), "filesystem");
    expect(fs.querySelector(".local-mcp-line")?.textContent).toBe(
      'npx -y server-filesystem "/my files"',
    );
    expect(fs.textContent).toContain("DEBUG, GITHUB_TOKEN");
    expect(fs.textContent).toContain("Values for GITHUB_TOKEN are not copied");
    const box = (name: string) =>
      draftRow(panel(), name).querySelector<HTMLInputElement>("input[name=pick]");
    expect(box("filesystem")?.disabled).toBe(false);
    expect(box("Catalog Copy")?.disabled).toBe(true);
    expect(draftRow(panel(), "Catalog Copy").textContent).toContain("Already added as catalog");
    expect(box("linear")?.disabled).toBe(true);
    expect(draftRow(panel(), "linear").textContent).toContain("remote server");
  });

  it("imports each ticked draft through mcp.save", async () => {
    const answer = { found: true, file: "~/.cursor/mcp.json", revision: 1, drafts };
    const { section, stub, panel } = mount(answer);
    await section.ready;
    await show(panel(), "cursor");
    panel()
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    await section.idle();
    const saves = stub.calls.filter((c) => c.method === "mcp.save");
    expect(saves).toHaveLength(1);
    expect(saves[0]?.params).toMatchObject({
      id: "filesystem",
      label: "filesystem",
      command: "npx",
      args: ["-y", "server-filesystem", "/my files"],
      env: ["DEBUG", "GITHUB_TOKEN"],
    });
    expect(stub.calls.some((c) => c.method === "mcp.setEnabled")).toBe(false);
    expect(panel().textContent).toContain("Imported 1");
  });

  it("says when the app has no settings file", async () => {
    const answer = { found: false, file: "~/.codex/config.toml", revision: 1, drafts: [] };
    const { section, panel } = mount(answer);
    await section.ready;
    await show(panel(), "codex");
    expect(panel().textContent).toContain("~/.codex/config.toml was not found.");
    expect(panel().querySelector("[data-mcp-draft]")).toBeNull();
  });
});
