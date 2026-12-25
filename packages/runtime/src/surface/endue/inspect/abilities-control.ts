/**
 * What an agent can do, changed in the window's Studio inspector (ADR 0744), without a DOM: a trait
 * or a built-in tool group switched, a skill switched, taken off after asking, and one of the
 * person's installed skills added. The values shown are the facets the window read; after each
 * change they are read again (keepAgent), so the board and the switches follow.
 */
import type {
  StudioAgentsFacetsResult,
  StudioInstalledSkill,
  StudioTraitKey,
} from "@endue-ai/bridge";
import type { StudioAbilitiesBridge, StudioEditBridge } from "../../../bridge/types";

export interface AbilitiesState {
  /** What is on its way: a trait's, a group's or a skill's key; empty when nothing is. */
  busy: string;
  /** Why the last change did not go through; empty when it did. */
  failure: string;
  /** The skill whose Remove was pressed: it asks before it goes. */
  removing?: string;
  /** "+ Add" was pressed: the person's installed skills show. */
  adding: boolean;
  installed: {
    state: "reading" | "read" | "failed";
    items: StudioInstalledSkill[];
    failure: string;
  };
}

export interface AbilitiesControl {
  state(): AbilitiesState;
  trait(key: StudioTraitKey, enabled: boolean): Promise<void>;
  /** Let the agent use a built-in tool group, or not: the whole list goes. */
  tool(facets: StudioAgentsFacetsResult, group: string, on: boolean): Promise<void>;
  skill(bindingId: string, enabled: boolean): Promise<void>;
  askRemove(bindingId: string | undefined): void;
  remove(bindingId: string): Promise<void>;
  adding(on: boolean): void;
  add(skillId: string): Promise<void>;
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

export function abilitiesControl(
  edit: StudioEditBridge,
  abilities: StudioAbilitiesBridge,
  agentId: string,
  host: { kept(): Promise<void>; changed(): void },
): AbilitiesControl {
  let s: AbilitiesState = {
    busy: "",
    failure: "",
    adding: false,
    installed: { state: "reading", items: [], failure: "" },
  };
  const set = (next: Partial<AbilitiesState>) => {
    s = { ...s, ...next };
    host.changed();
  };

  async function run(
    key: string,
    send: () => Promise<unknown>,
    after: Partial<AbilitiesState> = {},
  ) {
    if (s.busy) return;
    set({ busy: key, failure: "" });
    try {
      await send();
      await host.kept();
      set({ busy: "", ...after });
    } catch (reason) {
      set({ busy: "", failure: why(reason) });
    }
  }

  async function readInstalled() {
    set({ installed: { ...s.installed, state: "reading", failure: "" } });
    try {
      set({ installed: { state: "read", items: await abilities.installed(), failure: "" } });
    } catch (reason) {
      set({ installed: { state: "failed", items: [], failure: why(reason) } });
    }
  }

  return {
    state: () => s,
    trait: (key, enabled) => run(`trait:${key}`, () => abilities.trait(agentId, key, enabled)),
    tool(facets, group, on) {
      const disabled = new Set(facets.settings?.disabledToolGroups ?? []);
      if (on) disabled.delete(group);
      else disabled.add(group);
      return run(`tool:${group}`, () =>
        edit.update(agentId, { disabledToolGroups: [...disabled].sort() }),
      );
    },
    skill: (bindingId, enabled) =>
      run(`skill:${bindingId}`, () => abilities.skill(agentId, bindingId, enabled)),
    askRemove: (bindingId) => set({ removing: bindingId, failure: "" }),
    remove: (bindingId) =>
      run(`skill:${bindingId}`, () => abilities.removeSkill(agentId, bindingId), {
        removing: undefined,
      }),
    adding(on) {
      set({ adding: on, failure: "" });
      if (on) void readInstalled();
    },
    add: (skillId) =>
      run(`add:${skillId}`, () => abilities.addSkill(agentId, skillId), { adding: false }),
  };
}
