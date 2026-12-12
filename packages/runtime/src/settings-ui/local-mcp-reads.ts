/**
 * Settings, Local MCP servers, a server's **Resources and prompts** (ADR 0566): what a ready server
 * offers besides tools. Opening the panel lists both (`mcp.resources`, `mcp.prompts`); a resource's
 * button reads it (`mcp.readResource`) and shows its text; a prompt's form fills its arguments and
 * shows its messages (`mcp.getPrompt`). Read only: nothing here changes the server or the desk.
 */
import type {
  BridgeClient,
  McpPrompt,
  McpPromptMessage,
  McpResource,
  McpResourceContent,
} from "@endue-ai/bridge";
import { h, render } from "../shell/dom";

const SCOPE = { permission: "connector:manage" } as const;

type Tr = (key: string, vars?: Record<string, string>) => string;

export interface McpReadsPanel {
  el: HTMLElement;
  /** The latest read, for tests. */
  idle(): Promise<void>;
}

const reason = (error: unknown) => String((error as Error).message ?? error);

export function mountMcpReads(options: {
  bridge: BridgeClient;
  tr: Tr;
  id: string;
}): McpReadsPanel {
  const { bridge, tr, id } = options;
  const el = h("details", { class: "local-mcp-tools", "data-mcp-reads": id });
  const body = h("div", { class: "local-mcp-tool-list" });
  const shown = h("div", { class: "local-mcp-read", "aria-live": "polite" });
  el.append(h("summary", {}, tr("reads.title")), body, shown);
  let pending: Promise<void> = Promise.resolve();
  const later = (work: () => Promise<void>) => {
    pending = pending.then(work);
  };

  async function load() {
    const [resources, prompts] = await Promise.all([
      bridge.call("mcp.resources", { id, scope: SCOPE }).then(
        (r) => r.resources,
        (e: unknown) => e,
      ),
      bridge.call("mcp.prompts", { id, scope: SCOPE }).then(
        (r) => r.prompts,
        (e: unknown) => e,
      ),
    ]);
    if (!Array.isArray(resources) && !Array.isArray(prompts)) {
      render(body, () => [h("p", {}, tr("reads.notReady"))]);
      return;
    }
    render(body, () => [
      h("b", {}, tr("reads.resources")),
      ...list(resources, (r: McpResource) => resourceRow(r)),
      h("b", {}, tr("reads.prompts")),
      ...list(prompts, (p: McpPrompt) => promptRow(p)),
    ]);
  }

  function list<T>(items: unknown, row: (item: T) => HTMLElement): HTMLElement[] {
    if (!Array.isArray(items)) return [h("p", {}, tr("reads.none"))];
    return items.length ? (items as T[]).map(row) : [h("p", {}, tr("reads.none"))];
  }

  function resourceRow(resource: McpResource) {
    const notes = [resource.mimeType ?? "", resource.description ?? ""].filter(Boolean);
    return h(
      "div",
      { class: "local-mcp-draft", "data-mcp-resource": resource.uri },
      h(
        "span",
        { class: "settings-row-label" },
        h("span", {}, resource.title ?? resource.name),
        h("small", {}, [resource.uri, ...notes].join(" · ")),
      ),
      h(
        "button",
        {
          class: "btn btn-xs btn-outline",
          type: "button",
          onClick: () => later(() => read(resource.uri)),
        },
        tr("reads.show"),
      ),
    );
  }

  async function read(uri: string) {
    try {
      const { contents } = await bridge.call("mcp.readResource", { id, uri, scope: SCOPE });
      render(shown, () => contents.map((part) => contentOf(part)));
    } catch (error) {
      render(shown, () => [h("p", { role: "alert" }, reason(error))]);
    }
  }

  function contentOf(part: McpResourceContent) {
    if (part.text === undefined) {
      return h("p", {}, tr("reads.bytes", { bytes: String(part.bytes ?? 0) }));
    }
    return h(
      "div",
      {},
      h("pre", { class: "local-mcp-text" }, part.text),
      part.cut ? h("small", {}, tr("reads.cut")) : null,
    );
  }

  function promptRow(prompt: McpPrompt) {
    const fields = (prompt.arguments ?? []).map((arg) =>
      h(
        "label",
        { class: "connection-field" },
        h("span", {}, arg.required ? `${arg.name} (${tr("reads.required")})` : arg.name),
        h("input", { class: "input", name: arg.name, spellcheck: "false" }),
      ),
    );
    const form: HTMLFormElement = h(
      "form",
      {
        class: "local-mcp-draft",
        "data-mcp-prompt": prompt.name,
        onSubmit: (event: Event) => {
          event.preventDefault();
          const args: Record<string, string> = {};
          for (const input of form.querySelectorAll("input")) {
            if (input.value) args[input.name] = input.value;
          }
          later(() => get(prompt.name, args));
        },
      },
      h(
        "span",
        { class: "settings-row-label" },
        h("span", {}, prompt.title ?? prompt.name),
        prompt.description ? h("small", {}, prompt.description) : null,
      ),
      ...fields,
      h("button", { class: "btn btn-xs btn-outline", type: "submit" }, tr("reads.show")),
    );
    return form;
  }

  async function get(name: string, args: Record<string, string>) {
    try {
      const got = await bridge.call("mcp.getPrompt", { id, name, arguments: args, scope: SCOPE });
      render(shown, () => got.messages.map((message) => messageOf(message)));
    } catch (error) {
      render(shown, () => [h("p", { role: "alert" }, reason(error))]);
    }
  }

  const messageOf = (message: McpPromptMessage) =>
    h("div", {}, h("small", {}, message.role), h("pre", { class: "local-mcp-text" }, message.text));

  el.addEventListener("toggle", () => {
    if ((el as HTMLDetailsElement).open) later(load);
  });
  return { el, idle: () => pending };
}
