/**
 * Settings, Connections, "Local MCP servers" (ADR 0423, ADR 0560): the MCP servers init.yaml lists and
 * those saved on this computer, each with its source, command line, state and tool count. A switch
 * turns one on or off at once, without a restart; **Add server** saves one (off) and turns it on,
 * which asks the person to approve its command line before it runs; **Import from another app**
 * brings in what Claude, VS Code, Cursor or Codex already lists (local-mcp-import.ts). Only a server saved here can be
 * removed: an init.yaml one is turned off here, its file untouched. Environment variables are passed
 * by name; no value is ever typed here.
 */
import { BridgeCallError, type BridgeClient, type McpServer } from "@endue-ai/bridge";
import { type ErrorPanel, failure, failureLine, showError } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h, render } from "../shell/dom";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";
import { commandLine, mountMcpImport } from "./local-mcp-import";
import { type McpReadsPanel, mountMcpReads } from "./local-mcp-reads";
import { type McpSecretsPanel, mountMcpSecrets } from "./local-mcp-secrets";
import { type McpToolsPanel, mountMcpTools } from "./local-mcp-tools";

const SCOPE = { permission: "connector:manage" } as const;

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
type Copy = KeyOf<Id, "localMcp">;

export interface LocalMcpSection {
  el: HTMLElement;
  ready: Promise<void>;
  idle(): Promise<void>;
  dispose(): void;
}

/** Lines of a text area as a list: trimmed, empty ones left out. */
export function linesOf(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export { commandLine } from "./local-mcp-import";

export function mountLocalMcp(options: {
  bridge: BridgeClient;
  language: SettingsLanguage;
}): LocalMcpSection {
  const { bridge, language } = options;
  const tr = (key: Copy, vars?: Record<string, string>) =>
    text(language, `localMcp.${key}` as Id, vars);
  const el = h("section", { class: "settings-group connection local-mcp", "data-local-mcp": "" });
  const alert = h("div", { hidden: true });
  let servers: McpServer[] = [];
  /** Why the servers could not be read; a desk that serves none of this has none. */
  let unread: ErrorPanel | undefined;
  let revision = 0;
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;
  // Each server's Tools panel, kept across redraws so a switch does not close it.
  const toolPanels = new Map<string, McpToolsPanel>();
  const toolsOf = (id: string) => {
    let panel = toolPanels.get(id);
    if (!panel) {
      panel = mountMcpTools({ bridge, tr: (key, vars) => tr(key as Copy, vars), id });
      toolPanels.set(id, panel);
    }
    return panel.el;
  };
  // Each server's Secrets panel, kept the same way (ADR 0564).
  const secretPanels = new Map<string, McpSecretsPanel>();
  const secretsOf = (server: McpServer) => {
    let panel = secretPanels.get(server.id);
    if (!panel) {
      const tr2 = (key: string, vars?: Record<string, string>) => tr(key as Copy, vars);
      const web = server.url !== undefined;
      panel = mountMcpSecrets({ bridge, tr: tr2, id: server.id, web, queue: (w) => queue(w) });
      secretPanels.set(server.id, panel);
    }
    panel.show(server.secrets ?? []);
    return panel.el;
  };
  // Each server's Resources and prompts panel, kept the same way (ADR 0566).
  const readPanels = new Map<string, McpReadsPanel>();
  const readsOf = (id: string) => {
    let panel = readPanels.get(id);
    if (!panel) {
      panel = mountMcpReads({ bridge, tr: (key, vars) => tr(key as Copy, vars), id });
      readPanels.set(id, panel);
    }
    return panel.el;
  };
  const importer = mountMcpImport({
    bridge,
    tr: (key, vars) => tr(key as Copy, vars),
    queue: (work) => queue(work),
  });

  async function load() {
    if (disposed) return;
    unread = undefined;
    try {
      const listed = await bridge.call("mcp.list", { scope: SCOPE });
      servers = listed.servers;
      revision = listed.revision;
    } catch (error) {
      servers = [];
      if (!(error instanceof BridgeCallError && error.code === "unsupported"))
        unread = { title: tr("unread"), error, retry: () => void queue(async () => {}) };
    }
    draw();
  }
  const queue = (work: () => Promise<unknown>) => {
    pending = pending.then(async () => {
      showError(alert, null);
      try {
        await work();
      } catch (error) {
        showError(alert, { error, look: "compact" });
      }
      await load();
    });
    return pending;
  };

  const row = (server: McpServer) => {
    const state = server.state;
    const detail = [
      server.source === "init" ? tr("source.init") : tr("source.device"),
      state === "ready" && server.tools !== undefined
        ? tr("tools", { count: String(server.tools) })
        : "",
      state === "off" ? (server.error ?? "") : "",
    ].filter(Boolean);
    const toggle = h("input", {
      class: "desk-check",
      type: "checkbox",
      role: "switch",
      checked: server.enabled,
      "aria-label": tr("on"),
      "data-key": `mcp-on-${server.id}`,
      onChange: (event: Event) => {
        const enabled = (event.target as HTMLInputElement).checked;
        void queue(() => bridge.call("mcp.setEnabled", { id: server.id, enabled, scope: SCOPE }));
      },
    });
    const remove =
      server.source === "device"
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-xs btn-outline",
              "data-remove": server.id,
              onClick: () =>
                void queue(() => bridge.call("mcp.remove", { id: server.id, scope: SCOPE })),
            },
            tr("remove"),
          )
        : null;
    return h(
      "div",
      { class: "settings-row connection-instance", "data-mcp-server": server.id },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, server.label ?? server.id),
        h("code", { class: "local-mcp-line" }, commandLine(server)),
        h(
          "p",
          {},
          h("b", { class: `connection-state mcp-${state}` }, tr(`state.${state}` as Copy)),
          detail.length ? ` · ${detail.join(" · ")}` : "",
        ),
        toolsOf(server.id),
        secretsOf(server),
        readsOf(server.id),
      ),
      h("div", { class: "connection-actions" }, toggle, remove),
      state === "failed" ? failureLine({ title: tr("notStarted"), error: server.error }) : null,
    );
  };

  const field = (name: string, label: string, multiline = false) =>
    h(
      "label",
      { class: "connection-field" },
      h("span", {}, label),
      multiline
        ? h("textarea", { class: "input", name, rows: 2, spellcheck: "false" })
        : h("input", {
            class: "input",
            type: "text",
            name,
            autocomplete: "off",
            spellcheck: "false",
          }),
    );

  const addForm = () => {
    const form = h(
      "form",
      { class: "connection-form", "data-add-mcp": "" },
      field("id", tr("id")),
      field("label", tr("label")),
      field("command", tr("command")),
      field("args", tr("args"), true),
      field("env", tr("env"), true),
      h("small", {}, tr("rights")),
      h("button", { type: "submit", class: "btn btn-xs btn-primary" }, tr("save")),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = (name: string) =>
        (form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement).value;
      const id = value("id").trim();
      const label = value("label").trim();
      const command = value("command").trim();
      // A local web service is typed in the same field, by its URL (ADR 0562).
      const launch = /^https?:\/\//.test(command)
        ? { url: command }
        : { command, args: linesOf(value("args")), env: linesOf(value("env")) };
      const params = {
        id,
        ...(label ? { label } : {}),
        ...launch,
        revision,
        scope: SCOPE,
      };
      void queue(async () => {
        await bridge.call("mcp.save", params);
        await bridge.call("mcp.setEnabled", { id, enabled: true, scope: SCOPE });
        form.reset();
      });
    });
    return h(
      "details",
      { class: "connection-add", open: servers.length === 0 },
      h("summary", {}, tr("add")),
      form,
    );
  };

  function draw() {
    render(el, () => [
      h("h2", {}, tr("title")),
      h("p", { class: "settings-footnote" }, tr("lead")),
      h(
        "div",
        { class: "settings-group-rows" },
        unread
          ? failure(unread)
          : servers.length === 0
            ? h("p", { class: "connection-none" }, tr("none"))
            : servers.map(row),
        alert,
        addForm(),
        importer.el,
      ),
    ]);
  }

  // A change from elsewhere (a server became ready) redraws, but never under a form being filled in.
  let stale = false;
  const typing = () =>
    el.contains(el.ownerDocument.activeElement) && el.ownerDocument.activeElement?.closest("form");
  const refresh = () => {
    if (typing()) stale = true;
    else void queue(async () => {});
  };
  const off = bridge.onEvent((event) => {
    if (event.event === "mcp.changed") refresh();
  });
  el.addEventListener("focusout", () => {
    if (!stale) return;
    stale = false;
    queueMicrotask(refresh);
  });
  const ready = load();
  pending = ready;
  return {
    el,
    ready,
    idle: () => pending,
    dispose: () => {
      disposed = true;
      off();
      el.remove();
    },
  };
}
