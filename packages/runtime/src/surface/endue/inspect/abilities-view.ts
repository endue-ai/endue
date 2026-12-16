/**
 * The Trait, Built-in tools and Skills parts of the window's Studio inspector (ADR 0744), as
 * endue.ai's panels: each trait and each tool group endue AI offers the agent with its words and a
 * switch; the agent's skills with a switch and Remove after asking, and "+ Add" for the person's
 * installed skills not yet on the agent. Dream and each trait's own settings change on endue.ai.
 */
import type { StudioAgentsFacetsResult, StudioTraitKey } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { agentHome } from "../../../system/endue";
import { openPage } from "../../../system/endue-open";
import { boardWord } from "../board-copy";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { AbilitiesControl } from "./abilities-control";

const TRAITS: [key: StudioTraitKey | "dream", about: EndueKey][] = [
  ["personality", "abTraitPersonality"],
  ["self_evolving", "abTraitSelfEvolving"],
  ["dream", "abTraitDream"],
  ["self_config", "abTraitSelfConfig"],
  ["autonomy", "abTraitAutonomy"],
];

const TOOL_SUMMARIES: Record<string, EndueKey> = {
  artifact: "abToolArtifact",
  routine: "abToolRoutine",
  memory: "abToolMemory",
  project: "abToolProject",
  skill_meta: "abToolSkillMeta",
  visualize: "abToolVisualize",
  connector_cards: "abToolConnectorCards",
  web_fetch: "abToolWebFetch",
  utility: "abToolUtility",
  workspace: "abToolWorkspace",
  image: "abToolImage",
};

/** A row with a switch: its name, what it does, and whether it is on. */
function switchRow(
  key: string,
  name: string,
  about: string,
  on: boolean,
  o: { disabled: boolean; toggle?: (on: boolean) => void; extra?: Child },
): HTMLElement {
  return h(
    "li",
    { class: "studio-ab-row", "data-ability": key, ...(on ? { "data-on": "" } : {}) },
    h(
      "div",
      { class: "studio-ab-head" },
      h("span", { class: "studio-insp-label" }, name),
      h("input", {
        class: "desk-check",
        type: "checkbox",
        role: "switch",
        checked: on,
        "aria-label": name,
        "data-key": `ab-${key}`,
        "data-switch": key,
        ...(o.disabled || !o.toggle ? { disabled: true } : {}),
        onChange: (e: Event) => o.toggle?.((e.target as HTMLInputElement).checked),
      }),
    ),
    about ? h("p", { class: "studio-insp-hint" }, about) : null,
    o.extra ?? null,
  );
}

const failure = (ctx: ShellCtx, a: AbilitiesControl): Child =>
  a.state().failure
    ? h(
        "p",
        { class: "studio-insp-failed", role: "alert" },
        text(ctx, "inspFailed", { why: a.state().failure }),
      )
    : null;

const webButton = (ctx: ShellCtx, agentId: string, section: string) =>
  h(
    "button",
    {
      class: "btn btn-xs",
      type: "button",
      "data-action": `ab-web-${section}`,
      onClick: (e: MouseEvent) =>
        void openPage(ctx, `${agentHome(agentId)}/studio/${section}`, e).catch(() => undefined),
    },
    text(ctx, "abOpenWeb"),
  );

export function traitPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  a: AbilitiesControl,
): Child[] {
  const lang = ctx.store.get().lang;
  const on = new Map(f.traits.map((t) => [t.key, t.enabled]));
  const busy = !!a.state().busy;
  return [
    h("p", { class: "studio-insp-hint" }, text(ctx, "abTraitsIntro")),
    failure(ctx, a),
    h(
      "ul",
      { class: "studio-ab-list" },
      TRAITS.map(([key, about]) =>
        switchRow(
          key,
          boardWord(lang, "trait", key) ?? key,
          text(ctx, about),
          on.get(key) ?? false,
          {
            disabled: busy,
            ...(key === "dream"
              ? {
                  extra: h(
                    "p",
                    { class: "studio-insp-hint", "data-web": "" },
                    text(ctx, "abDreamWeb"),
                  ),
                }
              : { toggle: (next: boolean) => void a.trait(key, next) }),
          },
        ),
      ),
    ),
    h(
      "div",
      { class: "studio-ab-foot" },
      h("p", { class: "studio-insp-hint" }, text(ctx, "abTraitMore")),
      webButton(ctx, f.agent.id, "trait"),
    ),
  ];
}

export function toolsPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  a: AbilitiesControl,
): Child[] {
  const lang = ctx.store.get().lang;
  const disabled = new Set(f.settings?.disabledToolGroups ?? []);
  const groups = f.settings?.availableToolGroups ?? [];
  const busy = !!a.state().busy;
  return [
    h("p", { class: "studio-insp-hint" }, text(ctx, "abToolsIntro")),
    failure(ctx, a),
    h(
      "ul",
      { class: "studio-ab-list" },
      groups.map((group) => {
        const summary = TOOL_SUMMARIES[group];
        return switchRow(
          group,
          boardWord(lang, "tool", group) ?? group,
          summary ? text(ctx, summary) : "",
          !disabled.has(group),
          { disabled: busy, toggle: (next) => void a.tool(f, group, next) },
        );
      }),
    ),
  ];
}

export function skillsPart(
  ctx: ShellCtx,
  f: StudioAgentsFacetsResult,
  a: AbilitiesControl,
): Child[] {
  const s = a.state();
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
  const bound = new Set(f.skills.flatMap((b) => [b.registrySkillId, b.name].filter(Boolean)));
  const offered = s.installed.items.filter((i) => !bound.has(i.id) && !bound.has(i.name));
  return [
    h(
      "div",
      { class: "studio-mem-top" },
      h("p", { class: "studio-insp-hint" }, text(ctx, "abSkillsIntro")),
      s.adding ? null : button("ab-skill-add", "abSkillAdd", () => a.adding(true)),
    ),
    failure(ctx, a),
    s.adding
      ? h(
          "section",
          {
            class: "studio-mem-add",
            "data-form": "skills",
            "aria-label": text(ctx, "abSkillPick"),
          },
          h("h3", { class: "studio-insp-label" }, text(ctx, "abSkillPick")),
          s.installed.state === "reading"
            ? h("p", { class: "studio-insp-hint", role: "status" }, text(ctx, "reading"))
            : s.installed.state === "failed"
              ? h(
                  "p",
                  { class: "studio-insp-failed", role: "alert" },
                  text(ctx, "sideUnread", { why: s.installed.failure }),
                )
              : offered.length
                ? h(
                    "ul",
                    { class: "studio-ab-list" },
                    offered.map((skill) =>
                      h(
                        "li",
                        { class: "studio-ab-row", "data-installed": skill.id },
                        h(
                          "div",
                          { class: "studio-ab-head" },
                          h("span", { class: "studio-insp-label" }, skill.name),
                          button("ab-skill-add-one", "abSkillAddOne", () => void a.add(skill.id)),
                        ),
                        skill.description
                          ? h("p", { class: "studio-insp-hint" }, skill.description)
                          : null,
                      ),
                    ),
                  )
                : h(
                    "p",
                    { class: "studio-insp-hint", "data-none": "" },
                    text(ctx, "abSkillMineEmpty"),
                  ),
          h(
            "div",
            { class: "studio-insp-actions" },
            button("ab-skill-add-cancel", "inspCancel", () => a.adding(false)),
          ),
        )
      : null,
    f.skills.length
      ? h(
          "ul",
          { class: "studio-ab-list" },
          f.skills.map((skill) => {
            const name = skill.name || skill.slug || skill.skillId;
            return switchRow(skill.id, name, "", skill.enabled, {
              disabled: busy,
              toggle: (next) => void a.skill(skill.id, next),
              extra: h(
                "div",
                { class: "studio-mem-actions" },
                s.removing === skill.id
                  ? [
                      h(
                        "span",
                        { class: "studio-insp-hint" },
                        text(ctx, "abSkillRemoveAsk", { name }),
                      ),
                      button("ab-skill-remove-cancel", "inspCancel", () => a.askRemove(undefined)),
                      button(
                        "ab-skill-remove-yes",
                        "abSkillRemove",
                        () => void a.remove(skill.id),
                        " btn-danger",
                      ),
                    ]
                  : button("ab-skill-remove", "abSkillRemove", () => a.askRemove(skill.id)),
              ),
            });
          }),
        )
      : h("p", { class: "studio-insp-hint", "data-none": "" }, text(ctx, "abSkillsEmpty")),
  ];
}
