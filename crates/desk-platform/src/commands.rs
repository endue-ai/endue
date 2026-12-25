//! The / palette's skill commands (ADR 0752), as endue.ai's composer makes them from the agent's
//! skills as its runs resolve them: `/skill` for a skill with one command or none, `/skill command`
//! for each of several, each naming the tool endue AI advertises for it, so a line that names the
//! command makes the run call it. The names follow endue AI's tool mapper exactly: the same order,
//! the same cleaning and the same `_2` for a clash.

use std::collections::HashSet;

use desk_sys::net::Method;
use serde::Deserialize;

use crate::agents::agent_path;
use crate::wire::nullable;
use crate::{Platform, Result};

/// The longest tool name endue AI advertises.
const TOOL_MAX: usize = 64;

#[derive(Debug, Clone, Deserialize)]
struct ResolvedCommand {
    name: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    requires_confirmation: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct ResolvedSkill {
    skill_slug: String,
    #[serde(default)]
    skill_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    commands: Vec<ResolvedCommand>,
}

/// One entry of the / palette.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SkillCommand {
    /// What the person types: `/skill` or `/skill command`.
    pub label: String,
    /// The tool the run calls; none for a skill of instructions alone.
    pub tool: Option<String>,
    /// The skill's name.
    pub skill: String,
    /// What the command, else the skill, does.
    pub description: Option<String>,
    /// The command asks before it acts.
    pub confirms: bool,
}

/// A name as endue AI's tool mapper cleans it.
fn clean(raw: &str) -> String {
    let mut out = String::new();
    let mut gap = false;
    for c in raw.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-' {
            if gap {
                out.push('_');
                gap = false;
            }
            out.push(c);
        } else {
            gap = true;
        }
    }
    if gap && !out.is_empty() {
        out.push('_');
    }
    let trimmed = out.trim_matches(|c| c == '_' || c == '-');
    let name = if trimmed.is_empty() { "tool" } else { trimmed };
    name.chars().take(TOOL_MAX).collect()
}

/// `base`, or the first of `base_2`, `base_3`... not taken yet; taken from now on.
fn claim(used: &mut HashSet<String>, base: &str) -> String {
    let mut name = base.to_owned();
    let mut n = 2;
    while used.contains(&name) {
        let suffix = format!("_{n}");
        let keep = TOOL_MAX.saturating_sub(suffix.len());
        name = format!("{}{suffix}", base.chars().take(keep).collect::<String>());
        n += 1;
    }
    used.insert(name.clone());
    name
}

fn commands_of(skills: Vec<ResolvedSkill>) -> Vec<SkillCommand> {
    let mut used = HashSet::new();
    let mut out = Vec::new();
    for skill in skills {
        let named = skill
            .skill_name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| skill.skill_slug.clone());
        if skill.commands.is_empty() {
            claim(&mut used, &clean(&skill.skill_slug));
            out.push(SkillCommand {
                label: format!("/{}", skill.skill_slug),
                tool: None,
                skill: named,
                description: skill.description.clone(),
                confirms: false,
            });
            continue;
        }
        let several = skill.commands.len() > 1;
        for command in &skill.commands {
            let tool = claim(
                &mut used,
                &clean(&format!("{}__{}", skill.skill_slug, command.name)),
            );
            out.push(SkillCommand {
                label: if several {
                    format!("/{} {}", skill.skill_slug, command.name)
                } else {
                    format!("/{}", skill.skill_slug)
                },
                tool: Some(tool),
                skill: named.clone(),
                description: command
                    .description
                    .clone()
                    .or_else(|| skill.description.clone()),
                confirms: command.requires_confirmation,
            });
        }
    }
    out
}

impl Platform {
    /// The agent's / palette: its skills' commands, named as endue AI names their tools.
    pub fn skill_commands(&self, id: &str) -> Result<Vec<SkillCommand>> {
        let path = format!("{}/skills/resolved", agent_path(id));
        let skills: Vec<ResolvedSkill> =
            self.read(Method::Get, &path, None, "the agent's skills")?;
        Ok(commands_of(skills))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_follow_endue_ais_tool_mapper() {
        assert_eq!(clean("Mail Triage__Sort Inbox!"), "mail_triage__sort_inbox");
        assert_eq!(clean("--x--"), "x");
        assert_eq!(clean("!!!"), "tool");
        assert_eq!(clean(&"a".repeat(80)).len(), 64);
        let mut used = HashSet::new();
        assert_eq!(claim(&mut used, "news"), "news");
        assert_eq!(claim(&mut used, "news"), "news_2");
        assert_eq!(claim(&mut used, "news"), "news_3");
    }
}
