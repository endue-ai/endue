/**
 * The Channel, Live and MCP parts of the window's Studio inspector (ADR 0747), as endue.ai's panels:
 * each channel with its provider and state, a switch while it is connected or off, and Disconnect
 * after asking, a new channel connected on endue.ai; Live's switch, asking before the agent goes
 * public, its endue.live address to copy or open, and the rest of Live on endue.ai; MCP's two
 * switches (runs, and the connectors and outputs a run may use, only while runs are on), the
 * address and agent id a client connects with, and the connection made on endue.ai.
 */
import type { StudioAgentsFacetsResult, StudioChannel } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { agentHome, livePage } from "../../../system/endue";
import { openPage } from "../../../system/endue-open";
import { boardWord } from "../board-copy";
import { channelName } from "../board-rows";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { ReachControl } from "./reach-control";

type Vars = Record<string, string | number>;

/** A small button of the part; every one waits while a change is on its way. */
export function reachButton(
  ctx: ShellCtx,
  r: ReachControl,
  action: string,
  label: EndueKey,
  run: () => void,
  extra = "",
): HTMLElement {
  return h(
    "button",
    {
      class: `btn btn-xs${extra}`,
      type: "button",
      "data-action": action,
      ...(r.state().busy ? { disabled: true } : {}),
      onClick: run,
    },
    text(ctx, label),
  );
}

/** A button that copies `value`, saying so once it did. */
export function copyButton(
  ctx: ShellCtx,
  r: ReachControl,
  what: string,
  label: EndueKey,
  value: string,
): HTMLElement {
  const done = r.state().copied;
  return h(
    "button",
    {
      class: "btn btn-xs",
      type: "button",
      "data-action": `rc-copy-${what}`,
      "aria-label": text(ctx, label),
      onClick: () => void r.copy(what, value),
    },
    text(ctx, done?.what === what && done.ok ? "rcCopied" : "rcCopy"),
  );
}

/** Why the last change, or copy, did not go through. */
export function reachFailure(ctx: ShellCtx, r: ReachControl): Child {
  const s = r.state();
  if (s.failure)
    return h(
      "p",
      { class: "studio-insp-failed", role: "alert" },
      text(ctx, "inspFailed", { why: s.failure }),
    );
  if (s.copied && !s.copied.ok)
    return h("p", { class: "studio-insp-failed", role: "alert" }, text(ctx, "rcCopyFailed"));
  return null;
}

/** A way to the part's page on endue.ai, for what changes only there. */
export function onWeb(ctx: ShellCtx, agentId: string, section: string, label: EndueKey): Child {
  return h(
    "button",
    {
      class: "btn btn-xs",
      type: "button",
      "data-action": `rc-web-${section}`,
      onClick: (e: MouseEvent) =>
        void openPage(ctx, `${agentHome(agentId)}/studio/${section}`, e).catch(() => undefined),
    },
    text(ctx, label),
  );
}

/** A switch with its label and hint, as endue.ai's toggles read. */
function toggle(
  ctx: ShellCtx,
  key: string,
  on: boolean,
  locked: boolean,
  label: EndueKey,
  hint: string,
  change: (on: boolean) => void,
): Child {
  return h(
    "label",
    { class: "studio-insp-choice" },
    h("input", {
      class: "desk-check",
      type: "checkbox",
      role: "switch",
      checked: on,
      "data-switch": key,
      ...(locked ? { disabled: true } : {}),
      onChange: (e: Event) => change((e.target as HTMLInputElement).checked),
    }),
    h(
      "span",
      { class: "studio-insp-choice-text" },
      h("span", { class: "studio-insp-label" }, text(ctx, label)),
      h("span", { class: "studio-insp-hint" }, hint),
    ),
  );
}

const STATUS: Record<StudioChannel["status"], EndueKey> = {
  active: "rcChannelActive",
  pending: "rcChannelPending",
  inactive: "rcChannelOff",
  revoked: "rcChannelOff",
};

export function channelPart(ctx: ShellCtx, f: StudioAgentsFacetsResult, r: ReachControl): Child[] {
  const lang = ctx.store.get().lang;
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const s = r.state();
  const row = (c: StudioChannel) => {
    const name = channelName(lang, c);
    const switches = c.status === "active" || c.status === "inactive";
    return h(
      "li",
      { class: "studio-ab-row", "data-channel": c.id, "data-status": c.status },
      h(
        "div",
        { class: "studio-ab-head" },
        h("span", { class: "studio-insp-label" }, name),
        h("span", { class: "tag", "data-channel-status": c.status }, t(STATUS[c.status])),
      ),
      h("p", { class: "studio-insp-hint" }, boardWord(lang, "channel", c.provider) ?? c.provider),
      c.status === "inactive" ? h("p", { class: "studio-insp-hint" }, t("rcChannelOffHint")) : null,
      switches
        ? toggle(
            ctx,
            c.id,
            c.status === "active",
            !!s.busy,
            "rcChannelUse",
            t("rcChannelUseHint"),
            (on) => void r.channel(c.id, on),
          )
        : null,
      h(
        "div",
        { class: "studio-mem-actions" },
        s.removing === c.id
          ? [
              h("span", { class: "studio-insp-hint" }, t("rcChannelRemoveAsk", { name })),
              reachButton(ctx, r, "rc-remove-cancel", "inspCancel", () => r.askRemove(undefined)),
              reachButton(
                ctx,
                r,
                "rc-channel-remove-yes",
                "rcChannelRemove",
                () => void r.removeChannel(c.id),
                " btn-danger",
              ),
            ]
          : [
              c.status === "pending" ? onWeb(ctx, f.agent.id, "channel", "rcChannelResume") : null,
              reachButton(ctx, r, "rc-channel-remove", "rcChannelRemove", () => r.askRemove(c.id)),
            ],
      ),
    );
  };
  return [
    h("p", { class: "studio-insp-hint" }, t("rcChannelIntro")),
    reachFailure(ctx, r),
    f.channels.length
      ? h("ul", { class: "studio-ab-list" }, f.channels.map(row))
      : h("p", { class: "studio-insp-hint", "data-none": "" }, t("rcChannelEmpty")),
    h("div", { class: "studio-ab-foot" }, onWeb(ctx, f.agent.id, "channel", "rcChannelAdd")),
  ];
}

export function livePart(ctx: ShellCtx, f: StudioAgentsFacetsResult, r: ReachControl): Child[] {
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const s = r.state();
  const live = f.settings?.live;
  const enabled = live?.enabled ?? f.agent.liveEnabled === true;
  const page = livePage(f.agent.slug);
  return [
    h("p", { class: "studio-insp-hint" }, t("rcLiveIntro")),
    live ? null : h("p", { class: "studio-insp-hint", "data-not-ready": "" }, t("rcLiveNotReady")),
    toggle(
      ctx,
      "live",
      enabled || s.publishing,
      !live || !!s.busy,
      "rcLiveSwitch",
      t(enabled ? "rcLiveOnHint" : "rcLiveOffHint"),
      (on) => (on ? r.publishing(true) : s.publishing ? r.publishing(false) : void r.live(false)),
    ),
    s.publishing && !enabled
      ? h(
          "div",
          { class: "studio-mem-add", role: "group", "data-ask": "live" },
          h("p", { class: "studio-insp-label" }, t("rcLivePublishAsk")),
          h("p", { class: "studio-insp-hint" }, t("rcLivePublishWarn")),
          h(
            "div",
            { class: "studio-insp-actions" },
            reachButton(ctx, r, "rc-live-cancel", "inspCancel", () => r.publishing(false)),
            reachButton(
              ctx,
              r,
              "rc-live-publish",
              "rcLivePublish",
              () => void r.live(true),
              " btn-primary",
            ),
          ),
        )
      : null,
    enabled
      ? h(
          "div",
          { class: "studio-insp-field", "data-live-address": "" },
          h("span", { class: "studio-insp-label" }, t("rcAddress")),
          h("code", { class: "studio-rc-code" }, page.replace(/^https:\/\//, "")),
          h(
            "div",
            { class: "studio-mem-actions" },
            copyButton(ctx, r, "live", "rcLiveCopy", page),
            h(
              "button",
              {
                class: "btn btn-xs",
                type: "button",
                "data-action": "rc-live-open",
                onClick: (e: MouseEvent) => void openPage(ctx, page, e).catch(() => undefined),
              },
              t("rcOpen"),
            ),
          ),
        )
      : null,
    reachFailure(ctx, r),
    h("div", { class: "studio-ab-foot" }, onWeb(ctx, f.agent.id, "live", "rcLiveMore")),
  ];
}

export function mcpPart(ctx: ShellCtx, f: StudioAgentsFacetsResult, r: ReachControl): Child[] {
  const t = (key: EndueKey, vars?: Vars) => text(ctx, key, vars);
  const s = r.state();
  const mcp = f.settings?.mcp;
  const enabled = mcp?.enabled ?? f.agent.mcpEnabled === true;
  const connectors = f.connectors.length;
  // The MCP server is the platform's: the invoke endpoint's origin, at /mcp.
  const address = f.apiEndpoint?.replace(/\/api\/public\/v1\/agents\/.*$/, "/mcp");
  const line = (label: EndueKey, value: string, what: string, copy: EndueKey) =>
    h(
      "div",
      { class: "studio-insp-field", "data-mcp": what },
      h("span", { class: "studio-insp-label" }, t(label)),
      h("code", { class: "studio-rc-code" }, value),
      h("div", { class: "studio-mem-actions" }, copyButton(ctx, r, what, copy, value)),
    );
  return [
    h("p", { class: "studio-insp-hint" }, t("rcMcpIntro")),
    mcp ? null : h("p", { class: "studio-insp-hint", "data-not-ready": "" }, t("rcMcpNotReady")),
    toggle(
      ctx,
      "mcp",
      enabled,
      !mcp || !!s.busy,
      "rcMcpRun",
      t("rcMcpRunHint"),
      (on) => void r.mcp(on),
    ),
    toggle(
      ctx,
      "mcp-assets",
      enabled && mcp?.assets === true,
      !mcp || !enabled || !!s.busy,
      "rcMcpAssets",
      connectors ? t("rcMcpAssetsHintCount", { n: connectors }) : t("rcMcpAssetsHint"),
      (on) => void r.assets(on),
    ),
    h("p", { class: "studio-insp-hint" }, t("rcMcpRead")),
    reachFailure(ctx, r),
    h(
      "section",
      { class: "studio-mem-group", "data-mcp-connect": "" },
      h("h3", { class: "studio-insp-label" }, t("rcMcpConnect")),
      address ? line("rcAddress", address, "mcp-address", "rcMcpCopyAddress") : null,
      line("rcMcpAgentId", f.agent.id, "agent-id", "rcMcpCopyAgentId"),
      h("div", { class: "studio-ab-foot" }, onWeb(ctx, f.agent.id, "mcp", "rcMcpConnectOpen")),
    ),
  ];
}
