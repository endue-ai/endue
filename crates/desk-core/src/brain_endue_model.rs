//! The model endue AI is asked with (ADR 0884): the runtime's `brain.endue-model`, read each turn
//! and handed to the endue brain, which asks endue AI's model API with it. Empty or unset is
//! `DEFAULT_ENDUE_MODEL`.

use std::sync::Arc;

use crate::brain_choice::Brains;
use crate::handler::Core;

/// endue AI's model when the runtime's `brain.endue-model` names none.
pub const DEFAULT_ENDUE_MODEL: &str = "anthropic/claude-sonnet-5.5";

/// The runtime's setting that names it.
const ENDUE_MODEL: &str = "brain.endue-model";

/// Sets the model the endue brain asks endue AI with.
pub type EndueModels = Arc<dyn Fn(&str) + Send + Sync>;

impl Brains {
    /// Let the runtime's `brain.endue-model` name endue AI's model, handed over each turn.
    pub fn with_endue_model(mut self, set: EndueModels) -> Self {
        self.endue_model = Some(set);
        self
    }
}

impl Core {
    /// Hand the endue brain the model the runtime's setting names now.
    pub(crate) fn hand_endue_model(&self, brains: &Brains) {
        let Some(set) = &brains.endue_model else {
            return;
        };
        let model = self
            .setting_in_force("desk", ENDUE_MODEL)
            .and_then(|value| value.as_str().map(str::trim).map(str::to_owned))
            .filter(|model| !model.is_empty())
            .unwrap_or_else(|| DEFAULT_ENDUE_MODEL.to_owned());
        set(&model);
    }
}
