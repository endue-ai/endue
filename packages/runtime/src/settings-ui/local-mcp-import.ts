/**
 * Settings, Local MCP servers, **Import from another app** (ADR 0561): reads the servers Claude
 * Desktop, Claude Code, VS Code, Cursor or Codex already lists (`mcp.previewImport`), shows each with
 * the desk id it would take, its command line and the variables it passes, and saves the ones the
 * person ticks through `mcp.save`. Saved servers start off and ask for approval when turned on, like
 * one typed in. Values a file writes for variables are never shown or copied: only their names.
 */
import type { BridgeClient, McpImportDraft, McpImportSource, McpServer } from "@endue-ai/bridge";
import { failureLine } from "../failure";
import { h, render } from "../shell/dom";

const SCOPE = { permission: "connector:manage" } as const;
const SOURCES: McpImportSource[] = ["claude-desktop", "claude-code", "vscode", "cursor", "codex"];
/** A source's catalog key: a MessageId takes no hyphen, so `claude-desktop` reads `claudeDesktop`. */
const sourceKey = (source: McpImportSource) =>
  source.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/**
 * A server's command line as the person reads it, arguments with spaces in quotes; a local web
 * service's URL (ADR 0562).
 */
export function commandLine(server: Pick<McpServer, "command" | "args" | "url">): string {
  if (server.url) return server.url;
  const quote = (word: string) => (/\s/.test(word) ? `"${word}"` : word);
  return [server.command ?? "", ...server.args].map(quote).join(" ");
}

type Tr = (key: string, vars?: Record<string, string>) => string;

export interface McpImport {
  el: HTMLElement;
  /** The last preview's read, for tests. */
  idle(): Promise<void>;
}

/**
 * The import panel. `queue` runs a change the way the section does (alert, then a fresh list);
 * `revision` is the device file's revision the section last listed.
 */
export function mountMcpImport(options: {
  bridge: BridgeClient;
  tr: Tr;
  queue: (work: () => Promise<unknown>) => Promise<void>;
}): McpImport {
  const { bridge, tr, queue } = options;
  const el = h("details", { class: "connection-add local-mcp-import", "data-mcp-import": "" });
  const form = h("form", { class: "connection-form" });
  const body = h("div", { class: "local-mcp-drafts", "aria-live": "polite" });
  let source: McpImportSource = "claude-desktop";
  let pending: Promise<void> = Promise.resolve();

  const picker = h(
    "select",
    {
      class: "input desk-select",
      name: "source",
      "data-key": "mcp-import-source",
      onChange: (event: Event) => {
        source = (event.target as HTMLSelectElement).value as McpImportSource;
        render(body, () => []);
      },
    },
    ...SOURCES.map((s) => h("option", { value: s }, tr(`import.from.${sourceKey(s)}`))),
  );
  const read = h(
    "button",
    { type: "button", class: "btn btn-xs btn-outline", "data-mcp-read": "" },
    tr("import.read"),
  );
  read.addEventListener("click", () => {
    pending = preview();
  });

  async function preview() {
    try {
      const answer = await bridge.call("mcp.previewImport", { source, scope: SCOPE });
      if (!answer.found) {
        render(body, () => [h("p", {}, tr("import.missing", { file: answer.file }))]);
      } else if (answer.drafts.length === 0) {
        render(body, () => [h("p", {}, tr("import.empty", { file: answer.file }))]);
      } else {
        render(body, () => [
          h("small", {}, answer.file),
          ...answer.drafts.map(draftRow),
          h("button", { type: "submit", class: "btn btn-xs btn-primary" }, tr("import.submit")),
        ]);
      }
    } catch (error) {
      render(body, () => [failureLine({ error })]);
    }
  }

  const drafts = new Map<string, McpImportDraft>();
  function draftRow(draft: McpImportDraft) {
    const can = draft.status === "new" && draft.id !== undefined;
    if (can && draft.id) drafts.set(draft.id, draft);
    const notes = [
      draft.status === "same" ? tr("import.same", { id: draft.id ?? "" }) : "",
      draft.status === "unsupported"
        ? tr("import.unsupported", { reason: draft.reason ?? "" })
        : "",
      can ? tr("import.as", { id: draft.id ?? "" }) : "",
      draft.env.length ? `${tr("env")}: ${draft.env.join(", ")}` : "",
      draft.values.length ? tr("import.values", { names: draft.values.join(", ") }) : "",
    ].filter(Boolean);
    return h(
      "label",
      { class: "settings-row local-mcp-draft", "data-mcp-draft": draft.name },
      h("input", {
        class: "desk-check",
        type: "checkbox",
        name: "pick",
        value: draft.id ?? "",
        checked: can,
        disabled: !can,
      }),
      h(
        "span",
        { class: "settings-row-label" },
        h("span", {}, draft.name),
        draft.command || draft.url
          ? h("code", { class: "local-mcp-line" }, commandLine(draft))
          : null,
        h("small", {}, notes.join(" · ")),
      ),
    );
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const picked = [...form.querySelectorAll<HTMLInputElement>("input[name=pick]")]
      .filter((box) => box.checked && !box.disabled)
      .map((box) => drafts.get(box.value))
      .filter((draft): draft is McpImportDraft => draft !== undefined);
    pending = queue(async () => {
      for (const draft of picked) {
        await bridge.call("mcp.save", {
          id: draft.id as string,
          label: draft.name.slice(0, 80),
          ...(draft.url
            ? { url: draft.url }
            : { command: draft.command, args: draft.args, env: draft.env }),
          scope: SCOPE,
        });
      }
      render(body, () => [h("p", {}, tr("import.done", { count: String(picked.length) }))]);
    });
  });

  render(form, () => [
    h("p", { class: "settings-footnote" }, tr("import.lead")),
    h("label", { class: "connection-field" }, h("span", {}, tr("import.source")), picker),
    read,
    body,
  ]);
  render(el, () => [h("summary", {}, tr("import.title")), form]);
  return { el, idle: () => pending };
}
