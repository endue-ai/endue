//! Native shell calls under the current account. The gateway checks membership on each operation.
mod fields;
use crate::{
    core_studio::{failed, invalid, words},
    handler::{Answer, Core, json},
};
use desk_bridge::*;
use desk_platform::space_work::{Narrowing, NewRun, Resolution};
use fields::*;
impl Core {
    pub(crate) fn work_access(&self, caller: &str, p: StudioWorkAccessParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;

        json(api.work_access(&p.space_id).map_err(failed)?)
    }
    pub(crate) fn work_list(&self, caller: &str, p: StudioWorkListParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        page(p.page, p.limit)?;
        json(
            api.work_items(
                &p.space_id,
                p.page,
                p.limit,
                status_filter(p.status),
                room_filter(p.rooms),
            )
            .map_err(failed)?,
        )
    }
    pub(crate) fn work_get(&self, caller: &str, p: StudioWorkGetParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.item_id))?;

        json(api.work_item(&p.space_id, &p.item_id).map_err(failed)?)
    }
    pub(crate) fn work_create(&self, caller: &str, p: StudioWorkCreateParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        key(&p.request_id)?;
        let goal = words(&p.goal, "goal", 2000)?;
        json(
            api.create_work_item(
                &p.space_id,
                &p.request_id,
                p.title.as_deref(),
                &goal,
                deliverable_kind(p.kind),
            )
            .map_err(failed)?,
        )
    }
    pub(crate) fn work_start(&self, caller: &str, p: StudioWorkStartParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.item_id))?;
        key(&p.request_id)?;
        let narrowed = (p.excluded_criteria.is_some() || p.excluded_deliverables.is_some())
            .then_some(Narrowing {
                excluded_criteria: p.excluded_criteria,
                excluded_deliverables: p.excluded_deliverables,
            });
        let draft = NewRun {
            client_request_id: p.request_id,
            reason: new_run_reason(p.reason).into(),
            instruction: p.instruction,
            narrowed,
        };
        json(
            api.start_work_run(&p.space_id, &p.item_id, &draft)
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_run(&self, caller: &str, p: StudioWorkRunParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.run_id))?;

        json(api.work_run(&p.space_id, &p.run_id).map_err(failed)?)
    }
    pub(crate) fn work_command(&self, caller: &str, p: StudioWorkCommandParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.run_id))?;

        json(
            api.command_work_run(&p.space_id, &p.run_id, command_kind(p.command), p.revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_cost(&self, caller: &str, p: StudioWorkCostParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.run_id))?;

        json(api.work_run_cost(&p.space_id, &p.run_id).map_err(failed)?)
    }
    pub(crate) fn work_history(&self, caller: &str, p: StudioWorkHistoryParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.item_id))?;

        json(api.work_history(&p.space_id, &p.item_id).map_err(failed)?)
    }
    pub(crate) fn work_attention(&self, caller: &str, p: StudioWorkAttentionParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;

        json(
            api.work_attention(&p.space_id, attention_state(p.state))
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_resolve(&self, caller: &str, p: StudioWorkResolveParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.attention_id))?;
        let draft = Resolution {
            expected_revision: p.revision,
            option_key: p.option_key,
            input: p.input,
            excluded_criteria: p.excluded_criteria,
            excluded_deliverables: p.excluded_deliverables,
        };
        json(
            api.resolve_work_attention(&p.space_id, &p.attention_id, &draft)
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_results(&self, caller: &str, p: StudioWorkResultsParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        page(p.page, p.limit)?;
        if let Some(room) = &p.room_id {
            id(room)?;
        }
        json(
            api.work_results(&p.space_id, p.page, p.limit, p.room_id.as_deref())
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_result(&self, caller: &str, p: StudioWorkResultParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.result_id))?;

        json(api.work_result(&p.space_id, &p.result_id).map_err(failed)?)
    }
    pub(crate) fn work_version(&self, caller: &str, p: StudioWorkVersionParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.result_id))?;
        key(&p.request_id)?;
        id(&p.base_version_id)?;
        id(&p.artifact_id)?;
        json(
            api.add_work_version(
                &p.space_id,
                &p.result_id,
                &p.request_id,
                &p.base_version_id,
                &p.artifact_id,
            )
            .map_err(failed)?,
        )
    }
    pub(crate) fn work_accept(&self, caller: &str, p: StudioWorkAcceptParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.result_id))?;
        id(&p.version_id)?;
        json(
            api.accept_work_version(&p.space_id, &p.result_id, Some(&p.version_id), p.revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_clear(&self, caller: &str, p: StudioWorkClearParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.result_id))?;

        json(
            api.accept_work_version(&p.space_id, &p.result_id, None, p.revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn work_analytics(&self, caller: &str, p: StudioWorkAnalyticsParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        if !matches!(p.days, 7 | 30 | 90) {
            return Err(invalid("Choose 7, 30 or 90 days."));
        }
        json(api.work_analytics(&p.space_id, p.days).map_err(failed)?)
    }
    pub(crate) fn work_audit(&self, caller: &str, p: StudioWorkAuditParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        page(1, p.limit)?;
        json(
            api.work_audit(&p.space_id, p.limit, p.cursor.as_deref())
                .map_err(failed)?,
        )
    }
}
