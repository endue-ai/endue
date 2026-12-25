/**
 * Settings, Local MCP servers, a server's **Tools** (ADR 0563): every tool the server listed at its
 * latest connection (`mcp.tools`), each with a switch that makes it a command or not
 * (`mcp.setTool`). The panel is kept across the section's redraws, so a switch does not close it.
 */
import type { BridgeClient, McpTool } from "@endue-ai/bridge";
import { failureLine } from "../failure";
import { h, render } from "../shell/dom";

const SCOPE = { permission: "connector:manage" } as const;

type Tr = (key: string, vars?: Record<string, string>) => string;

export interface McpToolsPanel {
  el: HTMLElement;
  /** The latest read or switch, for tests. */
  idle(): Promise<void>;
}

export function mountMcpTools(options: {
  bridge: BridgeClient;
  tr: Tr;
  id: string;
}): McpToolsPanel {
  const { bridge, tr, id } = options;
  const el = h("details", { class: "local-mcp-tools", "data-mcp-tools": id });
  const summary = h("summary", {}, tr("tools.title"));
  const body = h("div", { class: "local-mcp-tool-list" });
  el.append(summary, body);
  let pending: Promise<void> = Promise.resolve();

  async function load() {
    let tools: McpTool[] = [];
    try {
      tools = (await bridge.call("mcp.tools", { id, scope: SCOPE })).tools;
    } catch (error) {
      render(body, () => [failureLine({ error })]);
      return;
    }
    const on = tools.filter((tool) => tool.enabled).length;
    summary.textContent = tools.length
      ? tr("tools.count", { on: String(on), count: String(tools.length) })
      : tr("tools.title");
    render(body, () =>
      tools.length === 0 ? [h("p", {}, tr("tools.none"))] : tools.map((tool) => toolRow(tool)),
    );
  }

  function toolRow(tool: McpTool) {
    const notes = [tool.readOnly ? tr("tools.readOnly") : "", tool.description ?? ""].filter(
      Boolean,
    );
    return h(
      "label",
      { class: "local-mcp-draft", "data-mcp-tool": tool.name },
      h("input", {
        class: "desk-check",
        type: "checkbox",
        role: "switch",
        checked: tool.enabled,
        "data-key": `mcp-tool-${id}-${tool.name}`,
        onChange: (event: Event) => {
          const enabled = (event.target as HTMLInputElement).checked;
          pending = pending.then(async () => {
            await bridge
              .call("mcp.setTool", { id, tool: tool.name, enabled, scope: SCOPE })
              .catch(() => undefined);
            await load();
          });
        },
      }),
      h(
        "span",
        { class: "settings-row-label" },
        h("span", {}, tool.title ?? tool.name),
        notes.length ? h("small", {}, notes.join(" · ")) : null,
      ),
    );
  }

  el.addEventListener("toggle", () => {
    if ((el as HTMLDetailsElement).open) pending = pending.then(load);
  });
  return { el, idle: () => pending };
}
