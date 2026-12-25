//! Which commands a turn names when not all of them fit (ADR 0495, ADR 0975), and in what order. Every
//! tool named is read again with each request of the turn, so a turn names what the line calls for
//! and the first commands of the app in front, whose window "this" may be, and no more: `desk-tools`
//! finds the rest. A pair of characters two words happen to share is not a call for a command.

use std::collections::{HashMap, HashSet};

use desk_bridge::{BrainDesk, CommandInfo};

use super::computer;
use crate::desk_context;
use crate::handler::Core;

/// What a command earns where its app is: the focused one, another app on the desk, the desk.
const FOCUSED: u32 = 4;
const ON_DESK: u32 = 3;
const THE_DESK: u32 = 3;
/// The provider of the runtime's own commands.
const DESK: &str = "desk";
/// A line calls for a command it bears on at least one part in this many of what it bears on the
/// command it bears on most.
const PART: u32 = 2;
/// The most commands a line calls for.
const MANY: usize = 20;
/// The first commands a line bears on at all come even when it plainly calls for fewer.
const FEW: usize = 8;
/// The first commands of the app in front come whatever the line says.
const FRONT: usize = 8;

impl Core {
    /// The commands a turn on `line` names, by index, the first to name first: those the line calls
    /// for and the first of the focused app on `desk`. Each earns its score for the line and what
    /// its place earns (its app focused, on the desk, or the desk's own); a tie goes by place (the
    /// focused app, the other apps on the desk front to back, the desk, the rest) and then
    /// registration. No model chooses, so the same line on the same desk gives the same order.
    pub(crate) fn turn_order(
        &self,
        commands: &[CommandInfo],
        desk: Option<&BrainDesk>,
        line: &str,
    ) -> Vec<usize> {
        let apart = computer::apart(line);
        let scores: HashMap<usize, u32> = self
            .ranked(commands, line, apart.as_deref())
            .into_iter()
            .collect();
        let mut places = desk.map(desk_context::apps).unwrap_or_default();
        places.push(DESK.to_owned());
        let focused = desk.is_some_and(|d| d.windows.iter().any(|w| w.focused == Some(true)));
        let place = |info: &CommandInfo| places.iter().position(|p| *p == info.provider);
        let in_front =
            |info: &CommandInfo| focused && info.provider != DESK && place(info) == Some(0);
        let earns = |info: &CommandInfo| match place(info) {
            None => 0,
            Some(_) if info.provider == DESK => THE_DESK,
            Some(_) if in_front(info) => FOCUSED,
            Some(_) => ON_DESK,
        };
        let score = |n: &usize| scores.get(n).copied().unwrap_or(0);
        let mut order: Vec<(u32, usize, usize)> = (commands.iter().enumerate())
            .filter(|(n, info)| score(n) > 0 || in_front(info))
            .map(|(n, info)| {
                let at = place(info).unwrap_or(places.len());
                (score(&n) + earns(info), at, n)
            })
            .collect();
        order.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
        let order: Vec<usize> = order.into_iter().map(|(_, _, n)| n).collect();
        let most = scores.values().copied().max().unwrap_or(0);
        let borne = || order.iter().filter(|n| score(n) > 0);
        let named: HashSet<usize> = borne()
            .filter(|n| score(n) * PART >= most)
            .take(MANY)
            .chain(borne().take(FEW))
            .chain(
                (order.iter())
                    .filter(|n| commands.get(**n).is_some_and(in_front))
                    .take(FRONT),
            )
            .copied()
            .collect();
        order.into_iter().filter(|n| named.contains(n)).collect()
    }
}
