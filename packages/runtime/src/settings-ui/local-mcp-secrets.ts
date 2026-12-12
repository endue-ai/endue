/**
 * Settings, Local MCP servers, a server's **Secrets** (ADR 0564): the names of the secrets kept for it
 * in the OS keychain, a form to keep one (its value typed in a password field, sent once with
 * `mcp.setSecret` and cleared), and Remove. A program gets each as a variable, a local web service as
 * a header. No value is ever shown. The panel is kept across the section's redraws.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { h, render } from "../shell/dom";

const SCOPE = { permission: "connector:manage" } as const;

type Tr = (key: string, vars?: Record<string, string>) => string;

export interface McpSecretsPanel {
  el: HTMLElement;
  /** Show the names `mcp.list` answered for the server. */
  show(names: string[]): void;
}

export function mountMcpSecrets(options: {
  bridge: BridgeClient;
  tr: Tr;
  id: string;
  /** A local web service: secrets are headers, else variables. */
  web: boolean;
  queue: (work: () => Promise<unknown>) => Promise<void>;
}): McpSecretsPanel {
  const { bridge, tr, id, web, queue } = options;
  const el = h("details", { class: "local-mcp-tools", "data-mcp-secrets": id });
  const summary = h("summary", {}, tr("secrets.title"));
  const list = h("div", { class: "local-mcp-tool-list" });
  const form = h(
    "form",
    { class: "connection-form", "data-mcp-secret-form": id },
    h(
      "label",
      { class: "connection-field" },
      h("span", {}, tr(web ? "secrets.header" : "secrets.variable")),
      h("input", {
        class: "input",
        type: "text",
        name: "name",
        autocomplete: "off",
        spellcheck: "false",
      }),
    ),
    h(
      "label",
      { class: "connection-field" },
      h("span", {}, tr("secrets.value")),
      h("input", { class: "input", type: "password", name: "value", autocomplete: "off" }),
    ),
    h("small", {}, tr("secrets.lead")),
    h("button", { type: "submit", class: "btn btn-xs btn-primary" }, tr("secrets.save")),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const name = field("name").value.trim();
    const value = field("value").value;
    // The value leaves the page once; the field is emptied before the answer comes.
    field("value").value = "";
    if (!name || !value) return;
    void queue(async () => {
      await bridge.call("mcp.setSecret", { id, name, value, scope: SCOPE });
      field("name").value = "";
    });
  });
  el.append(summary, list, form);

  function show(names: string[]) {
    summary.textContent = names.length
      ? tr("secrets.count", { count: String(names.length) })
      : tr("secrets.title");
    render(list, () =>
      names.map((name) =>
        h(
          "div",
          { class: "local-mcp-draft", "data-mcp-secret": name },
          h("code", {}, name),
          h(
            "button",
            {
              type: "button",
              class: "btn btn-xs btn-outline",
              onClick: () =>
                void queue(() => bridge.call("mcp.setSecret", { id, name, scope: SCOPE })),
            },
            tr("remove"),
          ),
        ),
      ),
    );
  }
  return { el, show };
}
