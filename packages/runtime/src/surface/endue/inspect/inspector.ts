/**
 * An endue agent's Studio inspector in its window (ADR 0742): a panel over the right of the Studio
 * tab, titled as endue.ai titles the part, with a close button (and Escape); the part's fields; and
 * a foot with Cancel and Save, Save offered only when something changed; the parts that change row
 * by row (memory, connectors, documents, how requests reach the agent) have no foot. It is drawn
 * from the facets the window read, so a save shows at once on the board too.
 */
import type { ShellCtx } from "../../../shell/context";
import { type Child, h, render } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import { agentHome, dropAgent, keepAgent } from "../../../system/endue";
import { openPage } from "../../../system/endue-open";
import { text } from "../parts";
import { type AbilitiesControl, abilitiesControl } from "./abilities-control";
import { skillsPart, toolsPart, traitPart } from "./abilities-view";
import { apiPart } from "./api-view";
import { type InspectControl, type InspectPart, inspectControl, savedOf } from "./inspect";
import { type KnowledgeControl, knowledgeControl } from "./knowledge-control";
import { knowledgePart } from "./knowledge-view";
import { type MemoryControl, memoryControl } from "./memory-control";
import { memoryPart } from "./memory-view";
import { ON_WEB, partTitle, REACH, ROWS } from "./part-list";
import { modelPart, profilePart, promptPart, settingsPart } from "./parts";
import { type ReachControl, reachControl } from "./reach-control";
import { channelPart, livePart, mcpPart } from "./reach-view";
import { type ResourcesControl, resourcesControl } from "./resources-control";
import { connectorsPart, devicesPart } from "./resources-view";
import { type SheetControl, sheetControl } from "./sheet-control";
import { characterPart, outputsPart, wallpaperPart, workspacesPart } from "./sheet-view";
import "./inspect.css";

export interface StudioInspector {
  el: HTMLElement;
  /** Open a board section here; false when the Agents app opens it instead. */
  open(section?: string): boolean;
  draw(): void;
}

export function studioInspector(
  ctx: ShellCtx,
  agentId: string,
  /** Whether the window shows its Studio tab. */
  shown: () => boolean,
): StudioInspector {
  const el = h("div", {
    class: "studio-inspector",
    role: "dialog",
    "aria-labelledby": `studio-insp-title-${agentId}`,
    "data-inspector": "",
    tabindex: "-1",
    hidden: true,
  });
  const edit = ctx.bridge.studio?.edit;
  let focusFirst = false;
  const control: InspectControl | undefined = edit
    ? inspectControl(edit, agentId, {
        kept: (agent) => keepAgent(ctx, agentId, agent),
        gone: () => dropAgent(ctx, agentId),
        changed: () => draw(),
      })
    : undefined;
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && control?.state().part) {
      e.preventDefault();
      e.stopPropagation();
      control.close();
    }
  });

  const facets = () => {
    const read = ctx.store.get().endue.facets[agentId];
    return read?.state === "ready" ? read.value : undefined;
  };

  /** Save follows whether the draft changes anything, without drawing again. */
  const typed = () => {
    const save = el.querySelector<HTMLButtonElement>("[data-action=inspect-save]");
    if (save && control) save.disabled = control.state().busy || !control.changed(facets());
    el.querySelector("[data-saved]")?.remove();
  };

  /** The Memory part's own control, while Memory is open (ADR 0743). */
  let memory: MemoryControl | undefined;
  const memoryOf = () => {
    if (!memory && edit?.memories) {
      memory = memoryControl(edit.memories, agentId, {
        kept: () => keepAgent(ctx, agentId),
        changed: () => draw(),
      });
      void memory.read();
    }
    return memory;
  };

  /** The Trait, Built-in tools and Skills parts' control (ADR 0744). */
  let abilities: AbilitiesControl | undefined;
  const abilitiesOf = () => {
    if (!abilities && edit?.abilities)
      abilities = abilitiesControl(edit, edit.abilities, agentId, {
        kept: () => keepAgent(ctx, agentId),
        changed: () => draw(),
      });
    return abilities;
  };

  /** The Connectors and Devices parts' control (ADR 0745). */
  let resources: ResourcesControl | undefined;
  const resourcesOf = () => {
    if (!resources && edit?.resources)
      resources = resourcesControl(edit.resources, agentId, {
        kept: () => keepAgent(ctx, agentId),
        changed: () => draw(),
      });
    return resources;
  };

  /** The Channel, Live, API and MCP parts' control, while one is open (ADR 0747). */
  let reach: ReachControl | undefined;
  let reachFor: InspectPart | undefined;
  const reachOf = () => {
    if (!reach && edit?.reach)
      reach = reachControl(edit, edit.reach, agentId, {
        kept: (agent) => keepAgent(ctx, agentId, agent),
        changed: () => draw(),
      });
    return reach;
  };

  /** The Wallpaper and Outputs parts' control, while one is open (ADR 0748). */
  let sheet: SheetControl | undefined;
  const sheetOf = () => {
    if (!sheet && edit?.sheet)
      sheet = sheetControl(edit.sheet, agentId, {
        kept: () => keepAgent(ctx, agentId),
        changed: () => draw(),
      });
    return sheet;
  };

  /** The Documents part's control, while it is open (ADR 0746). */
  let knowledge: KnowledgeControl | undefined;
  const knowledgeOf = () => {
    if (!knowledge && edit?.knowledge) {
      knowledge = knowledgeControl(edit.knowledge, agentId, () => draw());
      void knowledge.read();
    }
    return knowledge;
  };

  function body(part: InspectPart): Child[] {
    if (part === "knowledge") {
      const k = knowledgeOf();
      return k ? knowledgePart(ctx, k) : [];
    }
    if (part === "memory") {
      const m = memoryOf();
      return m ? memoryPart(ctx, m) : [];
    }
    const f = facets();
    if (part === "character" && f) return characterPart(ctx, f);
    if (part === "workspaces" && f) return workspacesPart(ctx, f);
    if ((part === "wallpaper" || part === "artifacts") && f) {
      const c = sheetOf();
      if (!c) return [];
      if (part === "wallpaper") return wallpaperPart(ctx, f, c);
      if (c.state().outputs.state === "idle") void c.readOutputs();
      return outputsPart(ctx, f.agent.id, c);
    }
    if (REACH.includes(part) && f) {
      const r = reachOf();
      if (!r) return [];
      if (part === "channel") return channelPart(ctx, f, r);
      if (part === "live") return livePart(ctx, f, r);
      return part === "api" ? apiPart(ctx, f, r) : mcpPart(ctx, f, r);
    }
    if ((part === "connectors" || part === "devices") && f) {
      const r = resourcesOf();
      if (!r) return [];
      return part === "connectors" ? connectorsPart(ctx, f, r) : devicesPart(ctx, f, r);
    }
    if ((part === "trait" || part === "tools" || part === "skills") && f) {
      const a = abilitiesOf();
      if (!a) return [];
      if (part === "trait") return traitPart(ctx, f, a);
      return part === "tools" ? toolsPart(ctx, f, a) : skillsPart(ctx, f, a);
    }
    if (!control || !f)
      return [h("p", { class: "studio-insp-hint", role: "status" }, text(ctx, "reading"))];
    const s = control.state();
    const host = { control, saved: savedOf(part, f), typed, busy: s.busy };
    switch (part) {
      case "profile":
        return profilePart(ctx, f, host);
      case "prompt":
        return promptPart(ctx, f, host);
      case "model":
        return modelPart(ctx, f, host);
      case "settings":
        return settingsPart(ctx, f, { ...host, name: f.agent.name });
      default:
        return [];
    }
  }

  /** What the inspector was last drawn from, the person's draft aside: typing never redraws it. */
  let drawnFrom: unknown[] = [];
  const same = (next: unknown[]) =>
    next.length === drawnFrom.length && next.every((v, i) => v === drawnFrom[i]);

  function draw() {
    const part = control?.state().part;
    el.hidden = !part || !shown();
    // Wide enough, the board makes room for the inspector instead of lying under it.
    el.parentElement?.classList.toggle("has-inspector", !el.hidden);
    if (part !== "memory" && memory) {
      memory.dispose();
      memory = undefined;
    }
    if (part !== "knowledge") knowledge = undefined;
    // A key's secret, shown once, goes when its part does: it is never drawn again.
    if (part !== reachFor) reach = undefined;
    reachFor = part;
    if (part !== "wallpaper" && part !== "artifacts") sheet = undefined;
    if (!part) {
      abilities = undefined;
      resources = undefined;
    }
    if (!part || !control) {
      drawnFrom = [];
      el.replaceChildren();
      return;
    }
    const s = control.state();
    const from = [
      part,
      part === "memory" ? memoryOf()?.state() : undefined,
      part === "trait" || part === "tools" || part === "skills"
        ? abilitiesOf()?.state()
        : undefined,
      part === "connectors" || part === "devices" ? resourcesOf()?.state() : undefined,
      part === "knowledge" ? knowledgeOf()?.state() : undefined,
      REACH.includes(part) ? reachOf()?.state() : undefined,
      part === "wallpaper" || part === "artifacts" ? sheetOf()?.state() : undefined,
      part === "character" ? ctx.store.get().endue.pictures[agentId] : undefined,
      s.busy,
      s.failure,
      s.saved,
      s.deleting,
      s.models,
      facets(),
      ctx.store.get().lang,
    ];
    if (!focusFirst && same(from)) return;
    drawnFrom = from;
    el.dataset.inspector = part;
    const doc = el.ownerDocument;
    const held = el.contains(doc.activeElement);
    render(el, () => [
      h(
        "header",
        { class: "studio-insp-head" },
        h(
          "h2",
          { class: "studio-insp-title", id: `studio-insp-title-${agentId}` },
          partTitle(ctx, part),
        ),
        h(
          "button",
          {
            class: "icon-button",
            type: "button",
            "aria-label": text(ctx, "inspClose"),
            "data-action": "inspect-close",
            "data-key": "inspect-close",
            onClick: () => control.close(),
          },
          icon("close", 16),
        ),
      ),
      h("div", { class: "studio-insp-body" }, body(part)),
      // Memory, traits, tools and skills change row by row: they have no Save.
      ROWS.includes(part)
        ? null
        : h(
            "footer",
            { class: "studio-insp-foot" },
            s.failure
              ? h(
                  "p",
                  { class: "studio-insp-failed", role: "alert" },
                  text(ctx, "inspFailed", { why: s.failure }),
                )
              : s.saved
                ? h(
                    "p",
                    { class: "studio-insp-saved", role: "status", "data-saved": "" },
                    text(ctx, "inspSaved"),
                  )
                : null,
            h(
              "div",
              { class: "studio-insp-actions" },
              h(
                "button",
                {
                  class: "btn btn-xs",
                  type: "button",
                  "data-action": "inspect-cancel",
                  onClick: () => control.close(),
                },
                text(ctx, "inspCancel"),
              ),
              h(
                "button",
                {
                  class: "btn btn-xs btn-primary",
                  type: "button",
                  "data-action": "inspect-save",
                  "data-key": "inspect-save",
                  disabled: s.busy || !control.changed(facets()),
                  onClick: () => void control.save(facets()),
                },
                text(ctx, s.busy ? "inspSaving" : "inspSave"),
              ),
            ),
          ),
    ]);
    // A control that went away or was turned off (Save, once saved) leaves the focus in the panel,
    // where Escape still closes it.
    if (held && !el.contains(doc.activeElement)) el.focus();
    if (focusFirst) {
      focusFirst = false;
      el.querySelector<HTMLElement>(
        "[data-first], .studio-insp-body input, .studio-insp-body button",
      )?.focus();
    }
  }

  return {
    el,
    open(section) {
      if (!control) return false;
      if (section && ON_WEB.includes(section) && edit?.sheet) {
        // endue.ai shows it, in the desk's Browser (ADR 0774): an open part closes, as for the Agents app.
        if (control.state().part) control.close();
        void openPage(ctx, `${agentHome(agentId)}/studio/${section}`).catch(() => undefined);
        return true;
      }
      const was = control.state().part;
      if (!control.open(section)) {
        // Another part opens in the Agents app: this one closes.
        if (was) control.close();
        return false;
      }
      focusFirst = was !== control.state().part;
      draw();
      return true;
    },
    draw,
  };
}
