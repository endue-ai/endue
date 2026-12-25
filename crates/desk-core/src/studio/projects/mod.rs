//! Project and ticket actions by the signed-in shell. The gateway determines per-item rights.
mod fields;
use crate::{
    core_studio::{failed, invalid},
    handler::{Answer, Core, json},
};
use desk_bridge::{
    StudioProjectChange, StudioProjectFilterKind, StudioProjectTicketKind,
    StudioProjectTicketState, StudioProjectsAssignTicketParams, StudioProjectsCloseParams,
    StudioProjectsCloseTicketParams, StudioProjectsCreateParams, StudioProjectsCreateTicketParams,
    StudioProjectsDisputeParams, StudioProjectsEventsParams, StudioProjectsGetParams,
    StudioProjectsListParams, StudioProjectsQueueParams, StudioProjectsSetPlanParams,
    StudioProjectsSetQueueParams, StudioProjectsStartTicketParams, StudioProjectsTicketParams,
    StudioProjectsTicketsParams, StudioProjectsUpdateParams,
};
use desk_platform::wire_spaces::projects as wire;

impl Core {
    pub(crate) fn projects_list(&self, caller: &str, p: StudioProjectsListParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(api.space_projects(&p.space_id).map_err(failed)?)
    }
    pub(crate) fn projects_get(&self, caller: &str, p: StudioProjectsGetParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(api.space_project(&p.space_id, &p.code).map_err(failed)?)
    }
    pub(crate) fn projects_create(&self, caller: &str, p: StudioProjectsCreateParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(
            api.create_space_project(&p.space_id, &fields::create(p.draft)?)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_update(&self, caller: &str, p: StudioProjectsUpdateParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(
            api.edit_space_project(&p.space_id, &p.code, &fields::edit(p.edit)?)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_close(&self, caller: &str, p: StudioProjectsCloseParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(
            api.close_space_project(&p.space_id, &p.code, p.revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_tickets(&self, caller: &str, p: StudioProjectsTicketsParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        let query = wire::TicketQuery {
            state: match p.state {
                StudioProjectTicketState::Open => wire::TicketState::Open,
                StudioProjectTicketState::Closed => wire::TicketState::Closed,
            },
            kind: p.kind.map(|kind| match kind {
                StudioProjectTicketKind::Child => wire::TicketKind::Child,
                StudioProjectTicketKind::Thread => wire::TicketKind::Thread,
                StudioProjectTicketKind::Ticket => wire::TicketKind::Ticket,
            }),
            limit: p
                .limit
                .map(|n| u32::try_from(n).map_err(|_| invalid("Invalid page size.")))
                .transpose()?,
            cursor: p.cursor,
        };
        json(
            api.project_tickets(&p.space_id, &p.code, &query)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_ticket(&self, caller: &str, p: StudioProjectsTicketParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(api.space_ticket(&p.space_id, &p.key).map_err(failed)?)
    }
    pub(crate) fn projects_create_ticket(
        &self,
        caller: &str,
        p: StudioProjectsCreateTicketParams,
    ) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(
            api.create_project_ticket(&p.space_id, &p.code, &fields::ticket(p.draft)?)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_start_ticket(
        &self,
        caller: &str,
        p: StudioProjectsStartTicketParams,
    ) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        api.start_space_ticket(&p.space_id, &p.key, p.revision)
            .map_err(failed)?;
        json(StudioProjectChange { updated: true })
    }
    pub(crate) fn projects_close_ticket(
        &self,
        caller: &str,
        p: StudioProjectsCloseTicketParams,
    ) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        api.close_space_ticket(&p.space_id, &p.key, p.revision)
            .map_err(failed)?;
        json(StudioProjectChange { updated: true })
    }
    pub(crate) fn projects_assign_ticket(
        &self,
        caller: &str,
        p: StudioProjectsAssignTicketParams,
    ) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        let assignee = p.assignee.map(fields::assignee);
        api.assign_space_ticket(&p.space_id, &p.key, p.revision, assignee.as_ref())
            .map_err(failed)?;
        json(StudioProjectChange { updated: true })
    }
    pub(crate) fn projects_events(&self, caller: &str, p: StudioProjectsEventsParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        let filter = match p.filter {
            StudioProjectFilterKind::Project => wire::EventFilter::Project(&p.target),
            StudioProjectFilterKind::Ticket => wire::EventFilter::Ticket(&p.target),
        };
        json(
            api.ticket_events(
                &p.space_id,
                filter,
                p.after.as_deref(),
                p.limit
                    .map(|n| u32::try_from(n).map_err(|_| invalid("Invalid event count.")))
                    .transpose()?,
            )
            .map_err(failed)?,
        )
    }
    pub(crate) fn projects_queue(&self, caller: &str, p: StudioProjectsQueueParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(api.project_queue(&p.space_id, &p.code).map_err(failed)?)
    }
    pub(crate) fn projects_set_queue(
        &self,
        caller: &str,
        p: StudioProjectsSetQueueParams,
    ) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(
            api.set_project_queue(&p.space_id, &p.code, p.revision, &p.waiting)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_set_plan(&self, caller: &str, p: StudioProjectsSetPlanParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        let plan = wire::EditPlan {
            expected_plan_revision: p.plan.expected_plan_revision,
            order: p.plan.order,
            deps: p.plan.deps,
        };
        json(
            api.set_ticket_plan(&p.space_id, &p.key, &plan)
                .map_err(failed)?,
        )
    }
    pub(crate) fn projects_dispute(&self, caller: &str, p: StudioProjectsDisputeParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(
            api.dispute_ticket_assumption(&p.space_id, &p.key, &p.assumption_id)
                .map_err(failed)?,
        )
    }
}
