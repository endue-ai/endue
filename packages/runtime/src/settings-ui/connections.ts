/**
 * Settings, Connections: the connectors connector.list lists (ADR 0032), each instance with its status,
 * sync and disconnect, and a form drawn from the connector's instanceSettings to connect another. A
 * secret setting is a password field, emptied as soon as the call is made; the core keeps the value
 * and never lists it back (ADR 0036, ADR 0106). `desk.connectors.open { connector?, kinds? }` opens it
 * with that connector, or the ones that bring those kinds, first. Above them, "endue account" uses
 * the endue account's own connectors with a key of the desk's (ADR 0407, `endue-connectors.ts`). Below
 * them, the local MCP servers (ADR 0560, `local-mcp.ts`).
 */
import {
  BridgeCallError,
  type BridgeClient,
  type ConnectorError,
  type ConnectorInfo,
  type ConnectorInstance,
  type ConnectorSetting,
} from "@endue-ai/bridge";
import { type ErrorPanel, failure, failureLine, showError } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h, render } from "../shell/dom";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";
import { mountEndueConnectors } from "./endue-connectors";
import { mountLocalMcp } from "./local-mcp";

const SCOPE = { permission: "connector:manage" } as const;

export interface ConnectionsFocus {
  connector?: string;
  kinds?: string[];
}

export interface ConnectionsPanel {
  el: HTMLElement;
  /** Resolves once the first listing is drawn. */
  ready: Promise<void>;
  /** Resolves once every call started so far has been answered and drawn. */
  idle(): Promise<void>;
  dispose(): void;
}

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
type Copy = Exclude<KeyOf<Id, "connections">, `kind.${string}`>;

/**
 * An instance id from the name the person gave: lowercase words joined by `-`, or `default`. Only
 * a-z and 0-9 are left of it, so "회사 Gmail" and "개인 Gmail" would both be `gmail`: the second is
 * numbered. The same name again keeps its id, which the core refuses as taken.
 */
export function instanceIdOf(title: string, held: { instance: string; title?: string }[]): string {
  const name = title.trim().toLowerCase();
  if (!name) return "default";
  const same = held.find((i) => (i.title ?? i.instance).trim().toLowerCase() === name);
  if (same) return same.instance;
  const taken = new Set(held.map((i) => i.instance));
  const slug = name
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  if (slug && !taken.has(slug)) return slug;
  const base = slug.slice(0, 60) || "instance";
  let n = slug ? 2 : held.length + 1;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function mountConnections(options: {
  bridge: BridgeClient;
  language: SettingsLanguage;
  focus?: ConnectionsFocus;
}): ConnectionsPanel {
  const { bridge, language, focus = {} } = options;
  const tr = (key: Copy, vars?: Record<string, string>) =>
    text(language, `connections.${key}` as Id, vars);
  const el = h("div", { class: "settings-panel-body settings-connections" });
  const endue = mountEndueConnectors({ bridge, language });
  const list = h("div", { class: "settings-connections-list" });
  const mcp = mountLocalMcp({ bridge, language });
  el.append(endue.el, list, mcp.el);
  let connectors: ConnectorInfo[] = [];
  /** Why the list could not be read; a desk that serves no connectors has none. */
  let unread: ErrorPanel | undefined;
  /** What did not go through for an instance, by its key, until its next press. */
  const troubles = new Map<string, unknown>();
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;
  /**
   * Run `work` after what is pending, then draw again. A refusal lands in `alert`, a place of the form
   * it was asked from, which stays as it was filled in.
   */
  const queue = (work: () => Promise<unknown>, alert?: HTMLElement) => {
    pending = pending.then(async () => {
      if (alert) showError(alert, null);
      try {
        await work();
      } catch (error) {
        if (alert) return showError(alert, { error, look: "compact" });
      }
      await load();
    });
    return pending;
  };
  async function load() {
    if (disposed) return;
    unread = undefined;
    try {
      connectors = (await bridge.call("connector.list", { scope: SCOPE })).connectors;
    } catch (error) {
      connectors = [];
      if (!(error instanceof BridgeCallError && error.code === "unsupported"))
        unread = { title: tr("unread"), error, retry: () => void queue(async () => {}) };
    }
    draw();
  }
  const kindsText = (info: ConnectorInfo) => {
    const names = info.resources.map((r) => text(language, `connections.kind.${r.kind}` as Id));
    return names.length < 2
      ? names.join("")
      : `${names.slice(0, -1).join(tr("comma"))}${tr("lastAnd")}${names.at(-1)}`;
  };
  const wanted = (info: ConnectorInfo) =>
    info.id === focus.connector ||
    ((focus.kinds?.length ?? 0) > 0 &&
      (focus.kinds ?? []).every((kind) => info.resources.some((r) => r.kind === kind)));
  /** What the connector wrote for the person; signing in again is theirs to do, no fault. */
  const notSynced = ({ message, reauth }: ConnectorError) =>
    failureLine({
      title: tr("notSynced"),
      cause: message,
      ...(reauth && { fix: tr("reauth"), tone: "attention", icon: "lock" }),
    });
  const instanceRow = (instance: ConnectorInstance) => {
    const { connector, instance: id, status } = instance;
    const state = status.state;
    const synced = status.lastSyncAt
      ? `${tr("synced")} ${new Date(status.lastSyncAt).toLocaleString(language)}`
      : "";
    const key = `${connector}/${id}`;
    const call = (method: "connector.sync" | "connector.disconnect") => () => {
      troubles.delete(key);
      void queue(() =>
        bridge
          .call(method, { connector, instance: id, scope: SCOPE })
          .catch((error: unknown) => troubles.set(key, error)),
      );
    };
    return h(
      "div",
      { class: "settings-row connection-instance", "data-instance": key },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, instance.title ?? id),
        h(
          "p",
          {},
          h("b", { class: `connection-state ${state}` }, tr(state)),
          synced ? ` · ${synced}` : "",
        ),
      ),
      h(
        "div",
        { class: "connection-actions" },
        h(
          "button",
          { type: "button", class: "btn btn-xs btn-outline", onClick: call("connector.sync") },
          tr("sync"),
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn-xs btn-outline",
            onClick: call("connector.disconnect"),
          },
          tr("disconnect"),
        ),
      ),
      troubles.has(key)
        ? failureLine({ error: troubles.get(key) })
        : status.error
          ? notSynced(status.error)
          : null,
    );
  };
  const field = (name: string, setting: ConnectorSetting) => {
    const secret = setting.secret === true;
    const required = setting.required === true && setting.default === undefined;
    const input =
      setting.kind === "boolean"
        ? h("input", {
            class: "desk-check",
            type: "checkbox",
            name,
            checked: setting.default === true,
          })
        : h("input", {
            class: "input",
            type: secret ? "password" : setting.kind === "integer" ? "number" : "text",
            name,
            autocomplete: "off",
            spellcheck: "false",
            required,
            placeholder: setting.default === undefined ? undefined : String(setting.default),
          });
    const hint = secret ? tr("secret") : setting.description;
    return h(
      "label",
      { class: "connection-field" },
      h("span", {}, setting.title),
      input,
      hint ? h("small", {}, hint) : null,
    );
  };
  const connectForm = (info: ConnectorInfo) => {
    const settings = Object.entries(info.instanceSettings ?? {});
    const alert = h("div", { hidden: true });
    const title = h("input", {
      class: "input",
      type: "text",
      name: "title",
      autocomplete: "off",
    });
    const form = h(
      "form",
      { class: "connection-form", "data-connect": info.id },
      h("label", { class: "connection-field" }, h("span", {}, tr("name")), title),
      settings.map(([name, setting]) => field(name, setting)),
      alert,
      h("button", { type: "submit", class: "btn btn-xs btn-primary" }, tr("connect")),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const values: Record<string, unknown> = {};
      for (const [name, setting] of settings) {
        const input = form.elements.namedItem(name) as HTMLInputElement | null;
        if (!input) continue;
        if (setting.kind === "boolean") values[name] = input.checked;
        else if (input.value !== "")
          values[name] = setting.kind === "integer" ? Number(input.value) : input.value;
      }
      const name = title.value.trim();
      const params = {
        connector: info.id,
        instance: instanceIdOf(name, info.instances),
        ...(name ? { title: name } : {}),
        settings: values,
        scope: SCOPE,
      };
      // The secret leaves the page with this call: its field is emptied before any answer.
      for (const [field, setting] of settings)
        if (setting.secret) (form.elements.namedItem(field) as HTMLInputElement).value = "";
      void queue(() => bridge.call("connector.connect", params), alert);
    });
    const open = info.instances.length === 0 || info.id === focus.connector;
    return h(
      "details",
      { class: "connection-add", open },
      h("summary", {}, info.instances.length === 0 ? tr("connect") : tr("another")),
      form,
    );
  };
  function draw() {
    const ordered = [...connectors].sort(
      (a, b) => Number(wanted(b)) - Number(wanted(a)) || a.id.localeCompare(b.id),
    );
    render(list, () =>
      ordered.length === 0
        ? [unread ? failure(unread) : h("p", { class: "settings-footnote" }, tr("empty"))]
        : ordered.map((info) =>
            h(
              "section",
              {
                class: `settings-group connection${wanted(info) ? " focused" : ""}`,
                "data-connector": info.id,
              },
              h("h2", {}, info.title ?? info.id),
              h(
                "p",
                { class: "settings-footnote" },
                tr("bringsLine", { brings: tr("brings"), kinds: kindsText(info) }),
              ),
              h(
                "div",
                { class: "settings-group-rows" },
                info.instances.length === 0
                  ? h("p", { class: "connection-none" }, tr("none"))
                  : info.instances.map(instanceRow),
                info.auth?.kind === "none" && info.instances.length > 0 ? null : connectForm(info),
              ),
            ),
          ),
    );
  }
  // A change from elsewhere (a scheduled sync) redraws, but never under a form being filled in.
  let stale = false;
  const typing = () =>
    el.contains(document.activeElement) && document.activeElement?.closest("form");
  const refresh = () => {
    if (typing()) stale = true;
    else void queue(async () => {});
  };
  const off = bridge.onEvent((event) => {
    if (event.event === "connector.changed") refresh();
  });
  el.addEventListener("focusout", () => {
    if (!stale) return;
    stale = false;
    queueMicrotask(refresh);
  });
  const ready = Promise.all([load(), endue.ready, mcp.ready]).then(() => {});
  pending = ready;
  return {
    el,
    ready,
    idle: () => Promise.all([pending, endue.idle(), mcp.idle()]).then(() => {}),
    dispose: () => {
      disposed = true;
      off();
      endue.dispose();
      mcp.dispose();
      el.remove();
    },
  };
}
