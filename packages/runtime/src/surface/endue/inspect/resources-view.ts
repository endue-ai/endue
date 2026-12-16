/**
 * The Connectors and Devices parts of the window's Studio inspector (ADR 0745), as endue.ai's
 * panels: each connector with its service, health, a switch and Remove after asking, "+ Add" for the
 * person's connections not yet on the agent, and a way to endue.ai to connect a new service; each
 * attached device with its kind, Default or "Make default" and Remove after asking, and the agent's
 * workspaces as they are, with a way to endue.ai to attach another device.
 */
import type { StudioAgentsFacetsResult } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { agentHome } from "../../../system/endue";
import { openPage } from "../../../system/endue-open";
import { boardText } from "../board-copy";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { ResourcesControl } from "./resources-control";

const DEVICE_KINDS = { computer: "computer", chrome: "chrome", android: "android" } as const;

export function connectorsPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  r: ResourcesControl,
): Child[] {
  const lang = ctx.store.get().lang;
  const s = r.state();
  const busy = !!s.busy;
  const button = (action: string, label: EndueKey, run: () => void, extra = "") =>
    h(
      "button",
      {
        class: `btn btn-xs${extra}`,
        type: "button",
        "data-action": action,
        ...(busy ? { disabled: true } : {}),
        onClick: run,
      },
      text(ctx, label),
    );
  const bound = new Set(f.connectors.map((c) => c.connectionId));
  const offered = s.connections.items.filter((c) => !bound.has(c.id));
  const health = (status: string | undefined) =>
    !status || status === "active"
      ? boardText(lang, "connectorActive")
      : boardText(lang, "connectorAttention");
  return [
    h(
      "div",
      { class: "studio-mem-top" },
      h("p", { class: "studio-insp-hint" }, text(ctx, "resConnectorsIntro")),
      s.adding ? null : button("res-connector-add", "abSkillAdd", () => r.adding(true)),
    ),
    failure(ctx, r),
    s.adding
      ? h(
          "section",
          {
            class: "studio-mem-add",
            "data-form": "connectors",
            "aria-label": text(ctx, "resConnectorPick"),
          },
          h("h3", { class: "studio-insp-label" }, text(ctx, "resConnectorPick")),
          s.connections.state === "reading"
            ? h("p", { class: "studio-insp-hint", role: "status" }, text(ctx, "reading"))
            : s.connections.state === "failed"
              ? h(
                  "p",
                  { class: "studio-insp-failed", role: "alert" },
                  text(ctx, "sideUnread", { why: s.connections.failure }),
                )
              : offered.length
                ? h(
                    "ul",
                    { class: "studio-ab-list" },
                    offered.map((c) =>
                      h(
                        "li",
                        { class: "studio-ab-row", "data-connection": c.id },
                        h(
                          "div",
                          { class: "studio-ab-head" },
                          h("span", { class: "studio-insp-label" }, c.name),
                          button("res-connector-add-one", "abSkillAddOne", () => void r.add(c.id)),
                        ),
                        c.type ? h("p", { class: "studio-insp-hint" }, c.type) : null,
                      ),
                    ),
                  )
                : h(
                    "p",
                    { class: "studio-insp-hint", "data-none": "" },
                    text(ctx, "resConnectionsEmpty"),
                  ),
          h(
            "div",
            { class: "studio-insp-actions" },
            web(ctx, f.agent.id, "connectors", "resConnectNew"),
            button("res-connector-add-cancel", "inspCancel", () => r.adding(false)),
          ),
        )
      : null,
    f.connectors.length
      ? h(
          "ul",
          { class: "studio-ab-list" },
          f.connectors.map((c) => {
            const name = c.name || c.type || c.connectionId;
            return h(
              "li",
              {
                class: "studio-ab-row",
                "data-connector": c.id,
                ...(c.enabled ? { "data-on": "" } : {}),
              },
              h(
                "div",
                { class: "studio-ab-head" },
                h("span", { class: "studio-insp-label" }, name),
                h("input", {
                  class: "desk-check",
                  type: "checkbox",
                  role: "switch",
                  checked: c.enabled,
                  "aria-label": name,
                  "data-switch": c.id,
                  ...(busy ? { disabled: true } : {}),
                  onChange: (e: Event) =>
                    void r.connector(c.id, (e.target as HTMLInputElement).checked),
                }),
              ),
              h(
                "p",
                { class: "studio-insp-hint" },
                [c.type, health(c.status)].filter(Boolean).join(" · "),
              ),
              h(
                "div",
                { class: "studio-mem-actions" },
                s.removing === c.id
                  ? [
                      h(
                        "span",
                        { class: "studio-insp-hint" },
                        text(ctx, "resConnectorRemoveAsk", { name }),
                      ),
                      button("res-remove-cancel", "inspCancel", () => r.askRemove(undefined)),
                      button(
                        "res-remove-yes",
                        "abSkillRemove",
                        () => void r.removeConnector(c.id),
                        " btn-danger",
                      ),
                    ]
                  : button("res-remove", "abSkillRemove", () => r.askRemove(c.id)),
              ),
            );
          }),
        )
      : h("p", { class: "studio-insp-hint", "data-none": "" }, text(ctx, "resConnectorsEmpty")),
  ];
}

export function devicesPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  r: ResourcesControl,
): Child[] {
  const lang = ctx.store.get().lang;
  const s = r.state();
  const busy = !!s.busy;
  const button = (action: string, label: EndueKey, run: () => void, extra = "") =>
    h(
      "button",
      {
        class: `btn btn-xs${extra}`,
        type: "button",
        "data-action": action,
        ...(busy ? { disabled: true } : {}),
        onClick: run,
      },
      text(ctx, label),
    );
  return [
    h("p", { class: "studio-insp-hint" }, text(ctx, "resDevicesIntro")),
    failure(ctx, r),
    f.devices.length
      ? h(
          "ul",
          { class: "studio-ab-list" },
          f.devices.map((d) =>
            h(
              "li",
              { class: "studio-ab-row", "data-device": d.id },
              h(
                "div",
                { class: "studio-ab-head" },
                h("span", { class: "studio-insp-label" }, d.name),
                d.workspace
                  ? h("span", { class: "tag" }, text(ctx, "resWorkspace"))
                  : d.isDefault
                    ? h("span", { class: "tag", "data-default": "" }, text(ctx, "resDefault"))
                    : null,
              ),
              h("p", { class: "studio-insp-hint" }, boardText(lang, DEVICE_KINDS[d.kind])),
              d.workspace
                ? null
                : h(
                    "div",
                    { class: "studio-mem-actions" },
                    s.removing === d.id
                      ? [
                          h(
                            "span",
                            { class: "studio-insp-hint" },
                            text(ctx, "resDetachAsk", { name: d.name }),
                          ),
                          button("res-remove-cancel", "inspCancel", () => r.askRemove(undefined)),
                          button(
                            "res-detach-yes",
                            "resDetach",
                            () => void r.removeDevice(d.id),
                            " btn-danger",
                          ),
                        ]
                      : [
                          d.isDefault
                            ? null
                            : button(
                                "res-default",
                                "resMakeDefault",
                                () => void r.makeDefault(d.id),
                              ),
                          button("res-detach", "resDetach", () => r.askRemove(d.id)),
                        ],
                  ),
            ),
          ),
        )
      : h("p", { class: "studio-insp-hint", "data-none": "" }, text(ctx, "resDevicesEmpty")),
    h(
      "div",
      { class: "studio-ab-foot" },
      h("p", { class: "studio-insp-hint" }, text(ctx, "resDefaultHint")),
      web(ctx, f.agent.id, "devices", "resAttachDevice"),
    ),
  ];
}

const failure = (ctx: ShellCtx, r: ResourcesControl): Child =>
  r.state().failure
    ? h(
        "p",
        { class: "studio-insp-failed", role: "alert" },
        text(ctx, "inspFailed", { why: r.state().failure }),
      )
    : null;

const web = (ctx: ShellCtx, agentId: string, section: string, label: EndueKey) =>
  h(
    "button",
    {
      class: "btn btn-xs",
      type: "button",
      "data-action": `res-web-${section}`,
      onClick: (e: MouseEvent) =>
        void openPage(ctx, `${agentHome(agentId)}/studio/${section}`, e).catch(() => undefined),
    },
    text(ctx, label),
  );
