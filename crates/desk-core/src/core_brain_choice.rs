//! The core's side of choosing Eris's brain (ADR 0094, ADR 0712): the brains it chooses from, the
//! conversation a turn goes to now as the runtime's settings say, and where tool calls go.

use std::sync::{Arc, Weak};

use crate::brain_choice::{BrainChoice, Brains, DEFAULT_LOCAL_MODEL, Picked};
use crate::brain_roles::Roles;
use crate::conversation::Tools;
use crate::handler::Core;

/// The runtime's settings that choose the brain: the owner and the keys.
const OWNER: &str = "desk";
const MODEL: &str = "brain.model";
const CLAUDE_MODEL: &str = "brain.claude-model";

impl Core {
    /// Let the runtime's setting choose Eris's brain among `brains` for every turn (ADR 0094).
    pub fn with_brains(mut self, brains: Brains) -> Self {
        for file in [
            "brain.json",
            "brain-echo.json",
            "brain-claude.json",
            "brain-codex.json",
        ] {
            if let Some(folder) = &brains.folder {
                self.screen_state(&folder.join(file), crate::sessions::readable);
            }
        }
        if let Some(folder) = &brains.folder {
            let history = folder.join(crate::brain_history::FILE);
            self.screen_state(&history, crate::brain_history::readable);
        }
        self.choice = Some(Arc::new(BrainChoice::new(brains, self.events().clone())));
        self
    }

    /// The conversation a turn goes to now: the desk's one brain, or the one the setting chooses.
    pub(crate) fn talking(&self) -> Option<Picked> {
        if let Some(conversation) = &self.conversation {
            return Some(Picked {
                conversation: Arc::clone(conversation),
                fallback: None,
                chosen: None,
            });
        }
        let roles = self.brain_roles();
        let choice = self.choice.as_ref()?;
        self.hand_endue_model(choice.brains());
        let model = self
            .setting_in_force(OWNER, MODEL)
            .and_then(|value| value.as_str().map(str::trim).map(str::to_owned))
            .filter(|model| !model.is_empty())
            .unwrap_or_else(|| DEFAULT_LOCAL_MODEL.to_owned());
        let claude_model = self
            .setting_in_force(OWNER, CLAUDE_MODEL)
            .and_then(|value| value.as_str().map(str::trim).map(str::to_owned))
            .unwrap_or_default();
        choice.pick(&roles, &model, &claude_model)
    }

    /// Eris's brains as the runtime's settings say now; what names nothing is said once.
    pub(crate) fn brain_roles(&self) -> Roles {
        let roles = Roles::read(|key| self.setting_in_force(OWNER, &format!("brain.{key}")));
        if !roles.wrong.is_empty() {
            self.tell_wrong_brains(&roles.wrong);
        }
        roles
    }

    /// Route the brains' tool calls through this core (agent_tools.rs).
    pub(crate) fn route_choice(&self, tools: Weak<dyn Tools>) {
        if let Some(choice) = &self.choice {
            choice.route(tools);
        }
    }
}
