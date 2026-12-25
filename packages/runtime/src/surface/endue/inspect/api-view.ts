/**
 * The API part of the window's Studio inspector (ADR 0747), as endue.ai's API panel: the endpoint
 * the agent is called at, a curl example to paste, the key just issued shown this once with the
 * example filled in, the agent's own keys with when each was last used and expires and Revoke after
 * asking, and "Issue key" with a name and an expiry of none, 30, 90 or 365 days.
 */
import type { StudioAgentsFacetsResult, StudioApiKey } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { boardText } from "../board-copy";
import { keyState } from "../board-rows";
import { type EndueKey, endueLocale } from "../copy";
import { text } from "../parts";
import { when } from "../thread/model";
import type { ReachControl } from "./reach-control";
import { copyButton, reachButton, reachFailure } from "./reach-view";

/** The expiries endue AI offers, in days; 0 is none. */
const EXPIRIES = [0, 30, 90, 365];

/** A call to paste and run: with the key just issued, else a placeholder for one. */
export function curlExample(endpoint: string, secret: string | undefined, input: string): string {
  return [
    `curl -X POST ${endpoint} \\`,
    `  -H "Authorization: Bearer ${secret ?? "sk_..."}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '${JSON.stringify({ input })}'`,
  ].join("\n");
}

export function apiPart(ctx: ShellCtx, f: StudioAgentsFacetsResult, r: ReachControl): Child[] {
  const lang = ctx.store.get().lang;
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const s = r.state();
  const now = ctx.wall();
  const endpoint = f.apiEndpoint ?? "";
  const example = curlExample(endpoint, s.issued?.secret, t("rcApiSample"));
  const day = (iso: string) => new Date(iso).toLocaleDateString(endueLocale(lang));

  const row = (k: StudioApiKey) => {
    const life = keyState(k, now);
    const meta = [
      k.lastUsedAt ? t("rcApiLastUsed", { when: when(lang, k.lastUsedAt, now) }) : t("rcApiNoUse"),
      k.expiresAt ? t("rcApiExpires", { when: day(k.expiresAt) }) : "",
    ].filter(Boolean);
    return h(
      "li",
      { class: "studio-ab-row", "data-key-row": k.id, "data-state": life },
      h(
        "div",
        { class: "studio-ab-head" },
        h("span", { class: "studio-insp-label" }, k.name),
        life === "active"
          ? null
          : h("span", { class: "tag", "data-tone": life }, boardText(lang, life)),
      ),
      h("p", { class: "studio-insp-hint" }, meta.join(" · ")),
      h(
        "div",
        { class: "studio-mem-actions" },
        s.removing === k.id
          ? [
              reachButton(
                ctx,
                r,
                "rc-key-revoke-yes",
                "rcApiRevokeYes",
                () => void r.revoke(k.id),
                " btn-danger",
              ),
              reachButton(ctx, r, "rc-remove-cancel", "inspCancel", () => r.askRemove(undefined)),
            ]
          : [reachButton(ctx, r, "rc-key-revoke", "rcApiRevoke", () => r.askRemove(k.id))],
      ),
    );
  };

  const form = h(
    "form",
    {
      class: "studio-mem-add",
      "data-form": "api-key",
      "aria-label": t("rcApiIssueKey"),
      onSubmit: (e: Event) => {
        e.preventDefault();
        void r.issue();
      },
    },
    h(
      "div",
      { class: "studio-insp-field" },
      h("label", { class: "studio-insp-label", for: `rc-key-name-${f.agent.id}` }, t("rcApiName")),
      h("input", {
        class: "input",
        type: "text",
        id: `rc-key-name-${f.agent.id}`,
        maxlength: "100",
        value: s.draft.name,
        placeholder: t("rcApiNamePlaceholder"),
        "data-field": "rc-key-name",
        onInput: (e: Event) => r.type("name", (e.target as HTMLInputElement).value),
      }),
    ),
    h(
      "div",
      { class: "studio-insp-field" },
      h(
        "label",
        { class: "studio-insp-label", for: `rc-key-days-${f.agent.id}` },
        t("rcApiExpiry"),
      ),
      h(
        "select",
        {
          class: "input desk-select",
          id: `rc-key-days-${f.agent.id}`,
          "data-field": "rc-key-days",
          onChange: (e: Event) => r.type("days", (e.target as HTMLSelectElement).value),
        },
        EXPIRIES.map((days) =>
          h(
            "option",
            { value: String(days), ...(s.draft.days === days ? { selected: true } : {}) },
            days ? t("rcApiExpiryDays", { n: days }) : t("rcApiExpiryNone"),
          ),
        ),
      ),
    ),
    h(
      "div",
      { class: "studio-insp-actions" },
      reachButton(ctx, r, "rc-key-cancel", "inspCancel", () => r.issuing(false)),
      h(
        "button",
        {
          class: "btn btn-xs btn-primary",
          type: "submit",
          "data-action": "rc-key-issue",
          ...(s.busy ? { disabled: true } : {}),
        },
        t("rcApiIssue"),
      ),
    ),
  );

  return [
    h("p", { class: "studio-insp-hint" }, t("rcApiIntro")),
    endpoint
      ? h(
          "div",
          { class: "studio-insp-field", "data-endpoint": "" },
          h(
            "div",
            { class: "studio-ab-head" },
            h("span", { class: "tag" }, "POST"),
            copyButton(ctx, r, "endpoint", "rcApiCopyEndpoint", endpoint),
          ),
          h("code", { class: "desk-code is-wrap" }, endpoint),
          h("pre", { class: "desk-code studio-rc-example" }, example),
          h(
            "div",
            { class: "studio-mem-actions" },
            copyButton(ctx, r, "example", "rcApiCopyExample", example),
          ),
          h(
            "p",
            { class: "studio-insp-hint" },
            h("code", {}, '"stream": true'),
            t("rcApiHintStream"),
            h("code", {}, "conversation_id"),
            t("rcApiHintThread"),
          ),
        )
      : null,
    s.issued
      ? h(
          "div",
          { class: "studio-mem-add", role: "status", "data-issued": "" },
          h("p", { class: "studio-insp-label" }, t("rcApiIssued", { name: s.issued.name })),
          h("p", { class: "studio-insp-hint" }, t("rcApiIssuedNote")),
          h("input", {
            class: "input",
            type: "text",
            readonly: true,
            value: s.issued.secret,
            "aria-label": t("rcApiSecret"),
            "data-field": "rc-key-secret",
            onFocus: (e: Event) => (e.target as HTMLInputElement).select(),
          }),
          h(
            "div",
            { class: "studio-insp-actions" },
            copyButton(ctx, r, "secret", "rcApiCopyKey", s.issued.secret),
            h(
              "button",
              {
                class: "btn btn-xs",
                type: "button",
                "data-action": "rc-key-close",
                onClick: () => r.closeIssued(),
              },
              t("inspClose"),
            ),
          ),
        )
      : null,
    s.revoked ? h("p", { class: "studio-insp-saved", role: "status" }, t("rcApiRevoked")) : null,
    reachFailure(ctx, r),
    h(
      "section",
      { class: "studio-mem-group", "data-keys": "" },
      h("h3", { class: "studio-insp-label" }, t("rcApiKeys")),
      h("p", { class: "studio-insp-hint" }, t("rcApiKeysHint")),
      f.apiKeys.length
        ? h("ul", { class: "studio-ab-list" }, f.apiKeys.map(row))
        : h("p", { class: "studio-insp-hint", "data-none": "" }, t("rcApiEmpty")),
    ),
    s.issuing
      ? form
      : h(
          "div",
          { class: "studio-ab-foot" },
          reachButton(ctx, r, "rc-key-add", "rcApiIssueKey", () => r.issuing(true)),
        ),
  ];
}
