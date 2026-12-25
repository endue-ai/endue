//! The acts of system.act (ADR 0465): each one's group, its name, and which of them end the person's
//! work.

use desk_bridge::{SystemAct, SystemGroup};

/// The group of each act (#1097): the displays, the session, the power. open-settings takes its
/// pane's group (`core_system_more`).
pub(crate) fn group_of(act: SystemAct) -> SystemGroup {
    match act {
        SystemAct::SleepDisplay | SystemAct::Screenshot | SystemAct::Record => SystemGroup::Display,
        SystemAct::Lock | SystemAct::LogOut => SystemGroup::Session,
        SystemAct::Sleep | SystemAct::Restart | SystemAct::ShutDown => SystemGroup::Power,
        SystemAct::KeepAwake | SystemAct::AllowSleep | SystemAct::OpenSettings => {
            SystemGroup::Power
        }
        SystemAct::PlayPause | SystemAct::Next | SystemAct::Previous => SystemGroup::Sound,
    }
}

/// The acts an agent waits for the person on: what ends the person's work.
pub(crate) fn irreversible(act: SystemAct) -> bool {
    matches!(
        act,
        SystemAct::Restart | SystemAct::ShutDown | SystemAct::LogOut
    )
}

pub(crate) fn name_of(act: SystemAct) -> &'static str {
    match act {
        SystemAct::SleepDisplay => "sleep-display",
        SystemAct::Lock => "lock",
        SystemAct::Sleep => "sleep",
        SystemAct::Restart => "restart",
        SystemAct::ShutDown => "shut-down",
        SystemAct::LogOut => "log-out",
        SystemAct::Screenshot => "screenshot",
        SystemAct::Record => "record",
        SystemAct::KeepAwake => "keep-awake",
        SystemAct::AllowSleep => "allow-sleep",
        SystemAct::OpenSettings => "open-settings",
        SystemAct::PlayPause => "play-pause",
        SystemAct::Next => "next",
        SystemAct::Previous => "previous",
    }
}

/// The acts of ADR 0471, served by `core_system_more`.
pub(crate) fn more_act(act: SystemAct) -> bool {
    matches!(
        act,
        SystemAct::KeepAwake | SystemAct::AllowSleep | SystemAct::OpenSettings
    )
}
