/**
 * What an agent can do on the browser stub (ADR 0744; fixtures and the dev page, never shipped), as
 * the core's studio.agents.trait and studio.skills.* answer: a trait turned on or off, a skill
 * turned on or off or taken off, the person's installed skills, and one of them bound to an agent.
 * The person has two skills installed; no agent has one bound until a test or the page binds it.
 */
import {
  StubError,
  type StubHandlers,
  type StudioInstalledSkill,
  type StudioSkill,
} from "@endue-ai/bridge";
import type { StudioRecord } from "./studio-fixtures";

export function sampleInstalled(): StudioInstalledSkill[] {
  return [
    {
      id: "sk_triage",
      name: "Mail triage",
      description: "Sorts the inbox and flags what needs a reply.",
    },
    {
      id: "sk_brief",
      name: "Morning brief",
      description: "Sums up the day ahead from the calendar and mail.",
    },
  ];
}

export function abilityHandlers(
  find: (agentId: string) => StudioRecord,
  installed: StudioInstalledSkill[],
  gate: (caller: string | undefined) => void,
  at: () => string,
): StubHandlers {
  const binding = (record: StudioRecord, bindingId: string): StudioSkill => {
    const found = record.skills?.find((s) => s.id === bindingId);
    if (!found) throw new StubError("not_found", "binding not found");
    return found;
  };
  let bound = 0;
  return {
    "studio.agents.trait": ({ agentId, key, enabled }, caller) => {
      gate(caller);
      const record = find(agentId);
      const traits = record.traits ?? [{ key: "personality", enabled: true }];
      const one = { key, enabled, updatedAt: at() };
      record.traits = [...traits.filter((t) => t.key !== key), one];
      return { trait: structuredClone(one) };
    },
    "studio.skills.update": ({ agentId, bindingId, enabled }, caller) => {
      gate(caller);
      const skill = binding(find(agentId), bindingId);
      skill.enabled = enabled;
      return { skill: structuredClone(skill) };
    },
    "studio.skills.remove": ({ agentId, bindingId }, caller) => {
      gate(caller);
      const record = find(agentId);
      binding(record, bindingId);
      record.skills = (record.skills ?? []).filter((s) => s.id !== bindingId);
      return { removed: true };
    },
    "studio.skills.installed": (_params, caller) => {
      gate(caller);
      return { skills: structuredClone(installed) };
    },
    "studio.skills.add": ({ agentId, skillId }, caller) => {
      gate(caller);
      const record = find(agentId);
      const skill = installed.find((s) => s.id === skillId);
      if (!skill) throw new StubError("not_found", "skill is not installed");
      if (record.skills?.some((s) => s.registrySkillId === skillId))
        throw new StubError("already_exists", "skill already bound");
      bound += 1;
      const made: StudioSkill = {
        id: `bind_sample${bound}`,
        skillId: `local_${skillId}`,
        name: skill.name,
        registrySkillId: skillId,
        enabled: true,
      };
      record.skills = [...(record.skills ?? []), made];
      return { skill: structuredClone(made) };
    },
  };
}
