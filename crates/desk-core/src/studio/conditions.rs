//! A request's conditions in an endue AI agent's composer (ADR 0730): the models the agent may use
//! (`studio.agents.models`), the conversation's approval level changed by the person
//! (`studio.conversations.approval`, the shell alone), and the conditions a line carries, turned
//! into what the platform takes.

use desk_bridge::{
    StudioAgentsModelsParams, StudioAgentsModelsResult, StudioApprovalLevel,
    StudioConversationsApprovalParams, StudioConversationsApprovalResult, StudioEnvironment,
    StudioOutputFormat,
};
use desk_platform::{ApprovalLevel, Conditions, Environment};

use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

pub(crate) fn level_in(level: StudioApprovalLevel) -> ApprovalLevel {
    match level {
        StudioApprovalLevel::Ask => ApprovalLevel::Ask,
        StudioApprovalLevel::Auto => ApprovalLevel::Auto,
        StudioApprovalLevel::AllowAll => ApprovalLevel::AllowAll,
    }
}

pub(crate) fn level_out(level: ApprovalLevel) -> StudioApprovalLevel {
    match level {
        ApprovalLevel::Ask => StudioApprovalLevel::Ask,
        ApprovalLevel::Auto => StudioApprovalLevel::Auto,
        ApprovalLevel::AllowAll => StudioApprovalLevel::AllowAll,
    }
}

/// The conditions of a line, as the platform takes them; a model or device the desk cannot name is
/// refused.
pub(crate) fn conditions(
    model: Option<&str>,
    environment: Option<StudioEnvironment>,
    device: Option<&str>,
    format: Option<StudioOutputFormat>,
) -> Result<Conditions, desk_bridge::BridgeError> {
    let model = model
        .map(|m| {
            let m = m.trim();
            if m.is_empty() || m.len() > 200 || m.chars().any(char::is_whitespace) {
                return Err(invalid("Choose one of the agent's models."));
            }
            Ok(m.to_owned())
        })
        .transpose()?;
    let device_id = device
        .map(|d| id_of(d).ok_or_else(|| invalid("Choose one of the agent's devices.")))
        .transpose()?;
    Ok(Conditions {
        model,
        environment: environment.map(|e| match e {
            StudioEnvironment::Workspace => Environment::Workspace,
            StudioEnvironment::Chrome => Environment::Chrome,
        }),
        device_id,
        output_format: format.map(|f| {
            match f {
                StudioOutputFormat::Document => "document",
                StudioOutputFormat::Presentation => "presentation",
                StudioOutputFormat::Spreadsheet => "spreadsheet",
                StudioOutputFormat::App => "app",
                StudioOutputFormat::Word => "word",
                StudioOutputFormat::Pdf => "pdf",
            }
            .to_owned()
        }),
        attachments: Vec::new(),
        invoked_tool: None,
    })
}

impl Core {
    pub(crate) fn studio_agents_models(
        &self,
        caller: &str,
        params: StudioAgentsModelsParams,
    ) -> Answer {
        let agent_id = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let models = platform.agent_models(&agent_id).map_err(failed)?;
        json(StudioAgentsModelsResult {
            models: models.models,
            default: models.default,
        })
    }

    pub(crate) fn studio_conversations_approval(
        &self,
        caller: &str,
        params: StudioConversationsApprovalParams,
    ) -> Answer {
        shell_only(caller)?;
        let id =
            id_of(&params.conversation_id).ok_or_else(|| invalid("Choose a conversation ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let wanted = level_in(params.approval_level);
        let now = platform
            .set_approval_level(&id, wanted)
            .map_err(failed)?
            .unwrap_or(wanted);
        json(StudioConversationsApprovalResult {
            approval_level: level_out(now),
        })
    }
}
