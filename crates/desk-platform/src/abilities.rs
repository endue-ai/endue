//! What an agent can do, changed in its window's Studio inspector (ADR 0744), as endue.ai's Trait,
//! Built-in tools and Skills panels change it: a trait turned on or off with its settings kept, a
//! skill turned on or off or taken off, the person's installed skills, and one of them bound to the
//! agent. The built-in tool groups the agent may not use go with `update_settings`.

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::agents::agent_path;
use crate::http::encode;
use crate::wire::{SkillBinding, Trait};
use crate::{ErrorKind, Platform, PlatformError, Result};

/// The traits endue turns on or off.
pub const TRAIT_KEYS: [&str; 5] = [
    "personality",
    "self_evolving",
    "dream",
    "self_config",
    "autonomy",
];

/// One of the person's installed skills, as the inspector offers it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledSkill {
    /// The registry skill's id: what binds it to an agent.
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub icon: Option<String>,
}

#[derive(Deserialize)]
struct Installation {
    #[serde(default)]
    skill: Option<Registered>,
}

#[derive(Deserialize)]
struct Registered {
    id: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    icon: Option<String>,
}

#[derive(Deserialize)]
struct TraitAnswer {
    #[serde(rename = "trait")]
    one: Trait,
}

impl Platform {
    /// Turn a trait on or off, keeping its settings: the params read with it go back whole.
    pub fn set_trait(&self, id: &str, key: &str, enabled: bool) -> Result<Trait> {
        if !TRAIT_KEYS.contains(&key) {
            return Err(PlatformError::new(ErrorKind::Invalid, "Choose a trait"));
        }
        let params = self
            .traits(id)?
            .into_iter()
            .find(|t| t.trait_key == key)
            .and_then(|t| t.params)
            .filter(Value::is_object)
            .unwrap_or_else(|| json!({}));
        let path = format!("{}/traits/{}", agent_path(id), encode(key));
        let answer: TraitAnswer = self.read(
            Method::Put,
            &path,
            Some(&json!({ "enabled": enabled, "params": params })),
            "the trait",
        )?;
        Ok(answer.one)
    }

    /// Turn a skill bound to the agent on or off.
    pub fn set_skill(&self, id: &str, binding: &str, enabled: bool) -> Result<SkillBinding> {
        let path = format!("{}/skills/{}", agent_path(id), encode(binding));
        self.read(
            Method::Patch,
            &path,
            Some(&json!({ "enabled": enabled })),
            "the skill",
        )
    }

    /// Take a skill off the agent; the person keeps it installed.
    pub fn remove_skill(&self, id: &str, binding: &str) -> Result<()> {
        let path = format!("{}/skills/{}", agent_path(id), encode(binding));
        self.send(Method::Delete, &path, None)
    }

    /// The person's installed skills whose registry skill is still there, by display name.
    pub fn installed_skills(&self) -> Result<Vec<InstalledSkill>> {
        let rows: Vec<Installation> = self.read(
            Method::Get,
            "/api/v1/me/skills",
            None,
            "the installed skills",
        )?;
        let mut skills: Vec<InstalledSkill> = rows
            .into_iter()
            .filter_map(|row| row.skill)
            .map(|s| InstalledSkill {
                name: s
                    .display_name
                    .filter(|n| !n.trim().is_empty())
                    .or(s.name)
                    .unwrap_or_else(|| s.id.clone()),
                description: s.description.filter(|d| !d.trim().is_empty()),
                icon: s.icon.filter(|i| !i.trim().is_empty()),
                id: s.id,
            })
            .collect();
        skills.sort_by_key(|s| s.name.to_lowercase());
        Ok(skills)
    }

    /// Bind one of the person's installed skills to the agent, by its registry skill's id.
    pub fn add_skill(&self, id: &str, registry_skill_id: &str) -> Result<SkillBinding> {
        let path = format!("{}/skills/register-from-registry", agent_path(id));
        self.read(
            Method::Post,
            &path,
            Some(&json!({ "registry_skill_id": registry_skill_id })),
            "the skill",
        )
    }
}
