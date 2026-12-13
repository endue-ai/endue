//! What an agent can do, changed in its window's Studio inspector (ADR 0744), as endue.ai's Trait
//! and Skills panels change it: a trait turned on or off with its settings kept
//! (`studio.agents.trait`), a skill turned on or off (`studio.skills.update`) or taken off
//! (`.remove`), the person's installed skills (`.installed`) and one bound to the agent (`.add`).
//! The built-in tool groups go with `studio.agents.update`.

use desk_bridge::{
    StudioAgentsTraitParams, StudioAgentsTraitResult, StudioInstalledSkill,
    StudioSkillBindingParams, StudioSkillsAddParams, StudioSkillsAddResult,
    StudioSkillsInstalledParams, StudioSkillsInstalledResult, StudioSkillsRemoveResult,
    StudioSkillsUpdateParams, StudioSkillsUpdateResult, StudioTraitKey,
};

use super::map;
use super::spaces::id_of;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

const fn trait_name(key: StudioTraitKey) -> &'static str {
    match key {
        StudioTraitKey::Personality => "personality",
        StudioTraitKey::SelfEvolving => "self_evolving",
        StudioTraitKey::SelfConfig => "self_config",
        StudioTraitKey::Autonomy => "autonomy",
    }
}

fn agent_of(id: &str) -> Result<String, desk_bridge::BridgeError> {
    id_of(id).ok_or_else(|| invalid("Choose an agent ID."))
}

fn binding_of(id: &str) -> Result<String, desk_bridge::BridgeError> {
    id_of(id).ok_or_else(|| invalid("Choose a skill."))
}

impl Core {
    pub(crate) fn studio_agents_trait(
        &self,
        caller: &str,
        params: StudioAgentsTraitParams,
    ) -> Answer {
        let agent = agent_of(&params.agent_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let set = platform
            .set_trait(&agent, trait_name(params.key), params.enabled)
            .map_err(failed)?;
        json(StudioAgentsTraitResult {
            r#trait: map::trait_of(set),
        })
    }

    pub(crate) fn studio_skills_update(
        &self,
        caller: &str,
        params: StudioSkillsUpdateParams,
    ) -> Answer {
        let agent = agent_of(&params.agent_id)?;
        let binding = binding_of(&params.binding_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let skill = platform
            .set_skill(&agent, &binding, params.enabled)
            .map_err(failed)?;
        json(StudioSkillsUpdateResult {
            skill: map::skill(skill),
        })
    }

    pub(crate) fn studio_skills_remove(
        &self,
        caller: &str,
        params: StudioSkillBindingParams,
    ) -> Answer {
        let agent = agent_of(&params.agent_id)?;
        let binding = binding_of(&params.binding_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        platform.remove_skill(&agent, &binding).map_err(failed)?;
        json(StudioSkillsRemoveResult { removed: true })
    }

    pub(crate) fn studio_skills_installed(
        &self,
        caller: &str,
        params: StudioSkillsInstalledParams,
    ) -> Answer {
        let platform = self.platform_for(caller, params.scope)?;
        let skills = platform
            .installed_skills()
            .map_err(failed)?
            .into_iter()
            .filter(|s| id_of(&s.id).is_some())
            .map(|s| StudioInstalledSkill {
                id: s.id,
                name: s.name,
                description: s.description,
                icon: s.icon,
            })
            .collect();
        json(StudioSkillsInstalledResult { skills })
    }

    pub(crate) fn studio_skills_add(&self, caller: &str, params: StudioSkillsAddParams) -> Answer {
        let agent = agent_of(&params.agent_id)?;
        let skill = id_of(&params.skill_id).ok_or_else(|| invalid("Choose a skill."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let bound = platform.add_skill(&agent, &skill).map_err(failed)?;
        json(StudioSkillsAddResult {
            skill: map::skill(bound),
        })
    }
}
