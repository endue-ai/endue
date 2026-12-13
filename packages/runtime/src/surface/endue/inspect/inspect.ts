/**
 * An endue agent's Studio inspector in its window (ADR 0742): which part is open, what the person
 * has written in it and not saved, and saving it to endue AI as endue.ai's inspector does. Profile,
 * Prompt, Model, Settings, Memory (ADR 0743), Trait, Built-in tools, Skills (ADR 0744), Connectors
 * and Devices (ADR 0745), Documents (ADR 0746), Channel, Live, API and MCP (ADR 0747), Character,
 * Wallpaper, Outputs and Workspace (ADR 0748) open here, the last ones with their own controls; any
 * other part still opens the Agents app's Studio. A draft
 * holds only the fields the person changed, so the rest show what endue AI has; a save sends only
 * those, then the agent and its facets are read again and the draft goes.
 */
import type { StudioAgent, StudioAgentsFacetsResult, StudioSwitch } from "@endue-ai/bridge";
import type { StudioAgentChange, StudioEditBridge } from "../../../bridge/types";

export type InspectPart =
  | "profile"
  | "prompt"
  | "model"
  | "settings"
  | "memory"
  | "trait"
  | "tools"
  | "skills"
  | "connectors"
  | "devices"
  | "knowledge"
  | "channel"
  | "live"
  | "api"
  | "mcp"
  | "character"
  | "wallpaper"
  | "artifacts"
  | "workspaces";

/** What the host changes beyond the agent's profile and settings. */
export interface InspectHost {
  memories?: boolean;
  abilities?: boolean;
  resources?: boolean;
  knowledge?: boolean;
  reach?: boolean;
  sheet?: boolean;
}

/**
 * The part a board section opens here, or undefined for one the Agents app still changes; Memory
 * only on a host that reads memories (ADR 0743), Trait, Built-in tools and Skills only on one that
 * changes them (ADR 0744), and so on for each part's own bridge.
 */
export function inspectPart(
  section: string | undefined,
  host: InspectHost = {},
): InspectPart | undefined {
  if (!section || section === "profile" || section === "identity") return "profile";
  if (section === "prompt" || section === "model" || section === "settings") return section;
  if (section === "memory" && host.memories) return "memory";
  if ((section === "trait" || section === "tools" || section === "skills") && host.abilities)
    return section;
  if ((section === "connectors" || section === "devices") && host.resources) return section;
  if (section === "knowledge" && host.knowledge) return "knowledge";
  if (
    (section === "channel" || section === "live" || section === "api" || section === "mcp") &&
    host.reach
  )
    return section;
  if (
    (section === "character" ||
      section === "wallpaper" ||
      section === "artifacts" ||
      section === "workspaces") &&
    host.sheet
  )
    return section;
  return undefined;
}

export interface InspectState {
  part?: InspectPart;
  /** The fields the person changed and has not saved, by field. */
  draft: Record<string, string>;
  busy: boolean;
  /** Why the last change did not go through; empty when it did. */
  failure: string;
  /** The last save went through and nothing has changed since. */
  saved: boolean;
  /** Delete Agent was pressed: the warning and its answer show. */
  deleting: boolean;
  models: { state: "reading" | "read" | "failed"; items: string[]; platform?: string };
}

export interface InspectControl {
  state(): InspectState;
  /** Open a board section here; false when the Agents app opens it instead. */
  open(section: string | undefined): boolean;
  close(): void;
  /** A field as the person types it; nothing is drawn again. */
  type(field: string, value: string): void;
  /** Whether the draft changes anything endue AI has. */
  changed(facets: StudioAgentsFacetsResult | undefined): boolean;
  save(facets: StudioAgentsFacetsResult | undefined): Promise<void>;
  restore(rev: number): Promise<void>;
  status(status: StudioSwitch): Promise<void>;
  deleting(on: boolean): void;
  remove(): Promise<void>;
}

/** The fields of the profile as endue AI has them, by the draft's field names. */
export function profileOf(f: StudioAgentsFacetsResult | undefined): Record<string, string> {
  return {
    name: f?.identity?.name ?? f?.agent.name ?? "",
    role: f?.identity?.role ?? "",
    description: f?.identity?.description ?? f?.agent.description ?? "",
    language: f?.identity?.languages[0] ?? "ko",
  };
}

/** What endue AI has for each field a part edits. */
export function savedOf(
  part: InspectPart | undefined,
  f: StudioAgentsFacetsResult | undefined,
): Record<string, string> {
  switch (part) {
    case "profile":
      return profileOf(f);
    case "prompt":
      return { content: f?.prompt?.content ?? "" };
    case "model":
      return { model: f?.settings?.model.default ?? "" };
    case "settings":
      return { visibility: f?.settings?.visibility ?? "private" };
    default:
      return {};
  }
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

/** The change a part's draft makes, as studio.agents.update takes it. */
function changeOf(part: InspectPart, draft: Record<string, string>): StudioAgentChange {
  const out: StudioAgentChange = {};
  for (const [field, value] of Object.entries(draft)) {
    if (part === "profile" && field === "name") out.name = value.trim();
    if (part === "profile" && field === "role") out.role = value.trim();
    if (part === "profile" && field === "description") out.description = value.trim();
    if (part === "profile" && field === "language") out.languages = [value];
    if (part === "model" && field === "model") out.model = value;
    if (part === "settings" && field === "visibility")
      out.visibility = value as StudioAgentChange["visibility"];
  }
  return out;
}

export interface InspectChanges {
  /** The agent changed on endue AI: keep it and read its facets again (keepAgent). */
  kept(agent?: StudioAgent): Promise<void>;
  /** The agent was deleted (dropAgent). */
  gone(): void;
  changed(): void;
}

export function inspectControl(
  edit: StudioEditBridge,
  agentId: string,
  host: InspectChanges,
): InspectControl {
  const fresh = (): InspectState => ({
    draft: {},
    busy: false,
    failure: "",
    saved: false,
    deleting: false,
    models: { state: "reading", items: [] },
  });
  let s: InspectState = fresh();
  const set = (next: Partial<InspectState>) => {
    s = { ...s, ...next };
    host.changed();
  };

  async function readModels() {
    const read = await edit.models(agentId).then(
      (m) => ({
        state: "read" as const,
        items: m.models,
        ...(m.default ? { platform: m.default } : {}),
      }),
      () => ({ state: "failed" as const, items: [] }),
    );
    if (s.part === "model") set({ models: read });
  }

  /** Run a change; on success read the agent again and leave the draft behind. */
  async function run(change: () => Promise<StudioAgent | undefined>) {
    if (s.busy) return;
    set({ busy: true, failure: "", saved: false });
    try {
      const agent = await change();
      await host.kept(agent);
      set({ busy: false, draft: {}, saved: true });
    } catch (reason) {
      set({ busy: false, failure: why(reason) });
    }
  }

  const control: InspectControl = {
    state: () => s,
    open(section) {
      const part = inspectPart(section, {
        memories: !!edit.memories,
        abilities: !!edit.abilities,
        resources: !!edit.resources,
        knowledge: !!edit.knowledge,
        reach: !!edit.reach,
        sheet: !!edit.sheet,
      });
      if (!part) return false;
      if (part !== s.part) set({ ...fresh(), part });
      if (part === "model" && s.models.state !== "read") void readModels();
      return true;
    },
    close() {
      s = fresh();
      host.changed();
    },
    type(field, value) {
      s = { ...s, draft: { ...s.draft, [field]: value }, saved: false };
    },
    changed(facets) {
      const was = savedOf(s.part, facets);
      return Object.entries(s.draft).some(([field, value]) => (was[field] ?? "") !== value);
    },
    async save(facets) {
      const part = s.part;
      if (!part || !control.changed(facets)) return;
      const was = savedOf(part, facets);
      const draft = Object.fromEntries(
        Object.entries(s.draft).filter(([field, value]) => (was[field] ?? "") !== value),
      );
      if (part === "prompt") {
        const content = draft.content ?? "";
        await run(async () => {
          await edit.prompt(agentId, { content });
          return undefined;
        });
        return;
      }
      await run(() => edit.update(agentId, changeOf(part, draft)));
    },
    restore: (rev) =>
      run(async () => {
        await edit.prompt(agentId, { restore: rev });
        return undefined;
      }),
    status: (status) => run(() => edit.status(agentId, status)),
    deleting: (on) => set({ deleting: on, failure: "" }),
    async remove() {
      if (s.busy) return;
      set({ busy: true, failure: "" });
      try {
        await edit.remove(agentId);
      } catch (reason) {
        set({ busy: false, failure: why(reason) });
        return;
      }
      s = fresh();
      host.gone();
      host.changed();
    },
  };
  return control;
}
