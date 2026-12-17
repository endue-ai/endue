/**
 * Settings › Brain (ADR 0712): who answers now, with Put back the previous setting; the
 * roles and quick decisions beside another brain (brain-roles.ts, ADR 0805); the connections and the servers found (brain-add.ts). Everything goes
 * through the core: `settings.set` of `brain.*` for the roles, `brain.connections.*` for the
 * connections and keys, `brain.revert` for the way back. A role change says what changed, with
 * Undo, which is brain.revert too.
 */
import {
  type BrainConnectionInfo,
  type BrainConnectionsCheckResult,
  type BrainFoundServer,
  type BrainStatusResult,
  BridgeCallError,
  type BridgeClient,
} from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h, render } from "../shell/dom";
import { type Added, addForm, connectionRow, foundRow, idFor } from "./brain-add";
import { type Asking, here, type Role, type Roles, rolesGroup } from "./brain-roles";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";

const SCOPE = { permission: "brain:converse" } as const;
const KEYS = { talk: "brain.use", work: "brain.work" } as const;

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;

export interface BrainSection {
  el: HTMLElement;
  /** Resolves once the first listing is drawn. */
  ready: Promise<void>;
  /** Resolves once every call started so far has been answered and drawn. */
  idle(): Promise<void>;
  dispose(): void;
}

export function mountBrainSettings(options: {
  bridge: BridgeClient;
  language: SettingsLanguage;
}): BrainSection {
  const { bridge, language } = options;
  const tr = (key: string, vars?: Record<string, string>) =>
    text(language, `brainSection.${key}` as Id, vars);
  const el = h("section", { class: "settings-group connection brain-settings", "data-brain": "" });
  const alert = h("p", { class: "connection-alert", role: "alert" });
  let status: BrainStatusResult | null = null;
  let connections: BrainConnectionInfo[] = [];
  let found: BrainFoundServer[] = [];
  let roles: Roles = {
    talk: "",
    work: "",
    fallback: [],
    localOnly: false,
    endueDecisions: false,
  };
  let asking: Asking | null = null;
  /** What the last change or put back said, and whether Undo goes with it. */
  let said: { text: string; undo: boolean } | null = null;
  const checks = new Map<string, BrainConnectionsCheckResult | "checking">();
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;

  const label = (value: string) => {
    if (!value.startsWith("connection:")) return tr(`brain.${value || "endue"}`);
    const id = value.slice("connection:".length);
    return connections.find((c) => c.id === id)?.name ?? id;
  };
  const setting = async (key: string) => {
    const { value } = await bridge
      .call("settings.get", { key })
      .catch(() => ({ value: undefined }));
    return value;
  };
  async function load() {
    if (disposed) return;
    const [now, listed, talk, work, fallback, only, quick] = await Promise.all([
      bridge.call("brain.status", { scope: SCOPE }).catch(() => null),
      bridge
        .call("brain.connections.list", { scope: SCOPE })
        .catch(() => ({ connections: [], found: [] })),
      setting(KEYS.talk),
      setting(KEYS.work),
      setting("brain.fallback"),
      setting("brain.local-only"),
      setting("brain.endue-decisions"),
    ]);
    status = now;
    connections = listed.connections;
    found = listed.found;
    roles = {
      talk: typeof talk === "string" ? talk : "",
      work: typeof work === "string" ? work : "",
      fallback: Array.isArray(fallback) ? fallback.filter((v) => typeof v === "string") : [],
      localOnly: only === true,
      endueDecisions: quick === true,
    };
    draw();
  }
  const queue = (work: () => Promise<unknown>) => {
    pending = pending.then(async () => {
      alert.textContent = "";
      try {
        await work();
      } catch (error) {
        alert.textContent = error instanceof BridgeCallError ? error.message : String(error);
      }
      await load();
    });
    return pending;
  };
  const set = (key: string, value: unknown) => bridge.call("settings.set", { key, value });

  const setRole = (role: Role, value: string) =>
    queue(async () => {
      asking = null;
      await set(KEYS[role], value);
      said = {
        text: tr("changed", { role: tr(role), brain: value ? label(value) : tr("workNone") }),
        undo: true,
      };
    });
  const revert = () =>
    queue(async () => {
      asking = null;
      const back = await bridge.call("brain.revert", { scope: SCOPE });
      said = {
        text: back.reverted ? tr("backDone", { keys: back.keys.join(", ") }) : tr("backNone"),
        undo: false,
      };
    });
  const view = () => ({
    roles,
    connections,
    asking,
    tr,
    label,
    choose(role: Role, value: string) {
      // A connection off this computer is asked about first; the menu shows the role as it is.
      if (value.startsWith("connection:") && !here(value, connections)) {
        asking = { role, value, name: label(value) };
        draw();
        return;
      }
      void setRole(role, value);
    },
    confirm(yes: boolean) {
      const ask = asking;
      asking = null;
      if (yes && ask) void setRole(ask.role, ask.value);
      else draw();
    },
    fallback(next: string[]) {
      void queue(() => set("brain.fallback", next));
    },
    localOnly(on: boolean) {
      void queue(() => set("brain.local-only", on));
    },
    endueDecisions(on: boolean) {
      void queue(() => set("brain.endue-decisions", on));
    },
  });
  const act = {
    check(id: string) {
      checks.set(id, "checking");
      draw();
      void queue(async () => {
        checks.set(id, await bridge.call("brain.connections.check", { id, scope: SCOPE }));
      });
    },
    remove(id: string) {
      checks.delete(id);
      void queue(() => bridge.call("brain.connections.delete", { id, scope: SCOPE }));
    },
  };
  const add = (added: Added) =>
    queue(async () => {
      await bridge.call("brain.connections.set", { scope: SCOPE, ...added });
      const id = added.connection.id;
      checks.set(id, await bridge.call("brain.connections.check", { id, scope: SCOPE }));
    });
  const addFound = (server: BrainFoundServer) =>
    add({
      connection: {
        id: idFor(
          server.name,
          connections.map((c) => c.id),
        ),
        kind: "openai-compatible",
        name: server.name,
        url: server.url,
        model: server.models[0] ?? "any",
      },
    });

  function now(): string {
    if (!status) return tr("offline");
    if (status.mode === "offline") return tr("offline");
    const chosen =
      status.brain === "custom" ? `connection:${status.connection}` : (status.brain ?? "endue");
    const answering =
      status.mode === "cloud"
        ? status.answering &&
          (status.answering === "custom"
            ? `connection:${status.answeringConnection}`
            : status.answering)
        : status.fallback
          ? status.answering === "custom"
            ? `connection:${status.answeringConnection}`
            : "local"
          : undefined;
    return answering
      ? tr("standingIn", { brain: label(chosen), answering: label(answering) })
      : tr("now", { brain: label(chosen) });
  }

  function draw() {
    const models = [...checks.values()].flatMap((c) => (c === "checking" ? [] : c.models));
    render(el, () => [
      h(
        "div",
        { class: "settings-row", "data-brain-now": "" },
        h("div", { class: "settings-row-label" }, h("p", { role: "status" }, now())),
        h(
          "div",
          { class: "connection-actions" },
          h(
            "button",
            {
              type: "button",
              class: "btn btn-xs btn-outline",
              "data-brain-back": "",
              onClick: () => void revert(),
            },
            tr("back"),
          ),
        ),
      ),
      said
        ? h(
            "p",
            { class: "settings-footnote", role: "status", "data-brain-said": "" },
            said.text,
            said.undo
              ? h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-xs btn-quiet",
                    "data-brain-undo": "",
                    onClick: () => void revert(),
                  },
                  tr("undo"),
                )
              : null,
          )
        : null,
      rolesGroup(view()),
      h(
        "section",
        { class: "settings-group", "data-brain-connections": "" },
        h("h2", {}, tr("connections")),
        h("p", { class: "settings-footnote" }, tr("connectionsLead")),
        h(
          "div",
          { class: "settings-group-rows" },
          connections.length === 0
            ? h("p", { class: "connection-none" }, tr("none"))
            : connections.map((c) => connectionRow(c, checks.get(c.id), tr, act)),
          found.map((server) => foundRow(server, tr, () => void addFound(server))),
          alert,
          addForm(
            tr,
            connections.map((c) => c.id),
            models,
            (added) => void add(added),
          ),
        ),
      ),
    ]);
  }

  const ready = load();
  pending = ready;
  return {
    el,
    ready,
    idle: () => pending,
    dispose: () => {
      disposed = true;
      el.remove();
    },
  };
}
