use crate::core_studio::invalid;
use desk_bridge::*;
pub(super) fn status_filter(value: StudioWorkStatusFilter) -> &'static str {
    match value {
        StudioWorkStatusFilter::Active => "active",
        StudioWorkStatusFilter::All => "all",
    }
}
pub(super) fn room_filter(value: StudioWorkRoomFilter) -> &'static str {
    match value {
        StudioWorkRoomFilter::All => "all",
        StudioWorkRoomFilter::Active => "active",
        StudioWorkRoomFilter::None => "none",
    }
}
pub(super) fn command_kind(value: StudioWorkCommandKind) -> &'static str {
    match value {
        StudioWorkCommandKind::Pause => "pause",
        StudioWorkCommandKind::Resume => "resume",
        StudioWorkCommandKind::Cancel => "cancel",
        StudioWorkCommandKind::Conclude => "conclude",
    }
}
pub(super) fn new_run_reason(value: StudioWorkNewRunReason) -> &'static str {
    match value {
        StudioWorkNewRunReason::Retry => "retry",
        StudioWorkNewRunReason::Revise => "revise",
        StudioWorkNewRunReason::Amend => "amend",
        StudioWorkNewRunReason::NarrowScope => "narrow_scope",
    }
}
pub(super) fn deliverable_kind(value: StudioWorkDeliverableKind) -> &'static str {
    match value {
        StudioWorkDeliverableKind::Document => "document",
        StudioWorkDeliverableKind::Report => "report",
        StudioWorkDeliverableKind::Findings => "findings",
        StudioWorkDeliverableKind::TicketDraft => "ticket_draft",
        StudioWorkDeliverableKind::Dataset => "dataset",
    }
}
pub(super) fn attention_state(value: StudioWorkAttentionState) -> &'static str {
    match value {
        StudioWorkAttentionState::Open => "open",
        StudioWorkAttentionState::Resolved => "resolved",
        StudioWorkAttentionState::Dismissed => "dismissed",
        StudioWorkAttentionState::Expired => "expired",
    }
}
pub(super) fn page(number: u64, limit: u64) -> Result<(), BridgeError> {
    if number == 0 || !(1..=100).contains(&limit) {
        Err(invalid("Choose a valid page and size."))
    } else {
        Ok(())
    }
}
pub(super) fn key(s: &str) -> Result<(), BridgeError> {
    if !(8..=120).contains(&s.len()) {
        Err(invalid("Use a valid request ID."))
    } else {
        Ok(())
    }
}
pub(super) fn id(s: &str) -> Result<(), BridgeError> {
    super::super::spaces::id_of(s)
        .map(|_| ())
        .ok_or_else(|| invalid("Choose a valid resource ID."))
}
