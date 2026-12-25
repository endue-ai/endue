//! Which sessions the watch follows, and the runs their lines make (#869). A session's work is one
//! run from its first step until its turn ended and it was quiet for a minute, or it failed; work
//! after that is the session's next run. Work a run of agents.ask does is the desk's own and makes
//! none. Every run starts with the number after the board's last one for its session, so a desk
//! started again goes on with the open run it had rather than add another.

use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_bridge::LocalAgentId;

use super::marks::{self, Last, Line};
use super::session::{Current, Followed, Standing};
use super::{Board, Claim, FOLLOWED_MAX, Shared, Shown, State, millis};
use crate::local_agents::limits::RunLimit;
use crate::local_agents::{about, usage};

/// How long ago a session file last changed for the first look to read it.
const RECENT: Duration = Duration::from_secs(24 * 60 * 60);
/// The least time between two shows of a run whose only change is its last step (milliseconds).
const STEP_MS: i64 = 1000;

/// Follow the sessions at work when the watch starts: the files written in the last day, read from
/// their tails, the most recently active first. The board's other open runs are stopped.
pub(super) fn first_look(shared: &Shared, state: &mut State) {
    let Some(board) = state.board.clone() else {
        return;
    };
    let now = board.now();
    let archived = shared.codex_home.join("archived_sessions");
    let mut active = Vec::new();
    for found in usage::files(&shared.claude_home, &shared.codex_home) {
        let changed = UNIX_EPOCH + Duration::from_nanos(found.modified);
        let recent = now.duration_since(changed).unwrap_or_default() <= RECENT;
        if found.side || found.compressed || found.path.starts_with(&archived) || !recent {
            continue;
        }
        let Some(mut f) = Followed::of(found.agent, &found.path) else {
            continue;
        };
        read(shared, state, &mut f, false);
        let prior = board.last_run(&f.session);
        let at_work = f.standing(millis(now)).is_some_and(|s| !s.ended());
        if at_work || prior.is_some_and(|(_, open)| open) {
            active.push((f, prior));
        }
    }
    active.sort_by_key(|(f, _)| std::cmp::Reverse(f.heard.last_at));
    let kept: Vec<String> = active.iter().map(|(f, _)| f.session.clone()).collect();
    for (i, (mut f, prior)) in active.into_iter().enumerate() {
        if i >= FOLLOWED_MAX {
            state.counts.left_out += 1;
            board.left_out(f.agent, &f.session, &f.path);
            continue;
        }
        join(state, &board, &mut f, prior, millis(now));
        state.followed.push(f);
    }
    // A run still open on the board whose session is not at work now (its file quiet for a day,
    // or its program gone while the desk was off) will hear no line that ends it.
    board.stop_others(&kept);
}

/// Something changed at `path`, a session file of `agent`.
pub(super) fn changed(
    shared: &Shared,
    state: &mut State,
    agent: LocalAgentId,
    path: &std::path::Path,
) {
    let Some(board) = state.board.clone() else {
        return;
    };
    let now = millis(board.now());
    if let Some(i) = state.followed.iter().position(|f| f.path == path) {
        let mut f = state.followed.swap_remove(i);
        let began = read(shared, state, &mut f, true);
        settle(state, &board, &mut f, began, now);
        state.followed.push(f);
        return;
    }
    if !path.is_file() {
        return;
    }
    let Some(mut f) = Followed::of(agent, path) else {
        return;
    };
    read(shared, state, &mut f, false);
    let prior = board.last_run(&f.session);
    join(state, &board, &mut f, prior, now);
    make_room(state, &board);
    state.followed.push(f);
}

/// The minute's check: a run whose turn ended a minute ago is done, and one left mid-work is
/// stopped (`stale`).
pub(super) fn check(state: &mut State, now: i64) {
    let Some(board) = state.board.clone() else {
        return;
    };
    let limits = state.limits.clone();
    for f in &mut state.followed {
        let (Some(n), Some(mut standing)) = (f.open_run(), f.standing(now)) else {
            continue;
        };
        if stale(board.as_ref(), f, &standing, now) {
            f.heard.last = Last::Stopped;
            f.heard.open.clear();
            standing = Standing::Stopped;
        }
        show(&board, &limits, f, n, standing, false, now);
    }
}

/// How long a run at work may be silent once no process of its program works in its folder.
const GONE_MS: i64 = 30 * 60_000;
/// How long a run at work may be silent at all: no step of a program's turn takes six hours.
const SILENT_MS: i64 = 6 * 60 * 60_000;
/// How long a run that waits for the person may be silent once its program is not seen.
const WAITING_GONE_MS: i64 = 24 * 60 * 60_000;

/// Whether `f`'s open run was left mid-work: its program was closed, killed or crashed before its
/// turn ended, so no line will end it. A process table that cannot be read stops only the silent.
fn stale(board: &dyn Board, f: &Followed, standing: &Standing, now: i64) -> bool {
    let Some(last_at) = f.heard.last_at else {
        return false;
    };
    let quiet = now - last_at;
    let alive = || board.alive(f.agent, f.heard.cwd.as_deref());
    match standing {
        Standing::Running => quiet >= SILENT_MS || (quiet >= GONE_MS && alive() == Some(false)),
        Standing::Answer(_) | Standing::Approval(_) => {
            quiet >= WAITING_GONE_MS && alive() != Some(true)
        }
        Standing::Done | Standing::Failed { .. } | Standing::Stopped => false,
    }
}

/// Read what `f` appended into what it heard; whether new work began. `live` ends the run going on
/// when new work begins in what was read, as it was before the work began.
fn read(shared: &Shared, state: &mut State, f: &mut Followed, live: bool) -> bool {
    let limit = limit_of(&state.limits, f.agent);
    let is_limit = |said: &str| limit.as_ref().is_some_and(|l| l(said).is_some());
    let board = state.board.clone();
    let limits = state.limits.clone();
    let mut skipped = 0;
    let mut began = false;
    let read = f.read(&shared.probe, &mut |f, line| {
        let before = (f.heard.last.clone(), f.heard.last_at);
        match marks::hear(f.agent, line, &mut f.heard, &is_limit) {
            Line::Broken => skipped += 1,
            Line::Began(_) => {
                if live && let Some(board) = &board {
                    end_before(board, &limits, f, before);
                }
                began = true;
            }
            Line::Work | Line::Quiet => {}
        }
    });
    state.counts.skipped += skipped + read.unwrap_or(0);
    began
}

/// New work began in `f`: its open run ends as it stood before (`before`: what the last step said,
/// and when).
fn end_before(
    board: &Arc<dyn Board>,
    limits: &Limits,
    f: &mut Followed,
    before: (Last, Option<i64>),
) {
    let Some(n) = f.open_run() else { return };
    let standing = match before.0 {
        Last::Error(why) => Standing::Failed { why, limit: false },
        Last::Limit(why) => Standing::Failed { why, limit: true },
        Last::Stopped => Standing::Stopped,
        Last::Work | Last::TurnEnd => Standing::Done,
    };
    let Some((mut last, _)) = f.shown.clone() else {
        return;
    };
    let at = before.1.unwrap_or(last.active_at);
    last.resets_at = resets(limits, f.agent, &standing);
    last.standing = standing;
    last.active_at = at;
    last.ended_at = Some(at);
    board.show(&last, false);
    f.shown = Some((last, at));
    f.current = Current::Run { n, ended: true };
}

/// After a read of a followed session: show its run, or start the next one when work began.
fn settle(state: &State, board: &Arc<dyn Board>, f: &mut Followed, began: bool, now: i64) {
    let Some(standing) = f.standing(now) else {
        return;
    };
    match f.current {
        Current::Run { n, ended: false } if !began => {
            show(board, &state.limits, f, n, standing, false, now);
        }
        Current::Run { n, .. } if began => start(state, board, f, n + 1, standing, now),
        Current::Desk | Current::None if began || !standing.ended() => {
            let n = board.last_run(&f.session).map_or(0, |(n, _)| n);
            start(state, board, f, n + 1, standing, now);
        }
        _ => {}
    }
}

/// A session joins the watch: it goes on with the board's open run, or starts a run when at work.
fn join(
    state: &State,
    board: &Arc<dyn Board>,
    f: &mut Followed,
    prior: Option<(u32, bool)>,
    now: i64,
) {
    let Some(standing) = f.standing(now) else {
        return;
    };
    match prior {
        Some((n, true)) => {
            f.current = Current::Run { n, ended: false };
            show(board, &state.limits, f, n, standing, false, now);
        }
        _ if standing.ended() => {}
        _ => start(
            state,
            board,
            f,
            prior.map_or(1, |(n, _)| n + 1),
            standing,
            now,
        ),
    }
}

/// Start the session's `n`th run, unless a run of agents.ask does this work.
fn start(
    state: &State,
    board: &Arc<dyn Board>,
    f: &mut Followed,
    n: u32,
    standing: Standing,
    now: i64,
) {
    let began = f.heard.began_at.unwrap_or(i64::MIN);
    let desks = match board.claim(&f.session) {
        Claim::No => false,
        Claim::Open => true,
        Claim::EndedAt(at) => began <= at,
    };
    if desks {
        f.current = Current::Desk;
        return;
    }
    f.shown = None;
    f.current = Current::Run { n, ended: false };
    show(board, &state.limits, f, n, standing, true, now);
}

/// Put the run on the board when what it shows changed; a change of its last step alone waits a
/// second, and the minute's check shows what waited.
fn show(
    board: &Arc<dyn Board>,
    limits: &Limits,
    f: &mut Followed,
    n: u32,
    standing: Standing,
    new: bool,
    now: i64,
) {
    let heard = &f.heard;
    let Some(active_at) = heard.last_at else {
        return;
    };
    let ended = standing.ended();
    let shown = Shown {
        agent: f.agent,
        session: f.session.clone(),
        n,
        title: heard.title.clone().or_else(|| heard.asked.clone()),
        cwd: heard.cwd.clone(),
        branch: heard.branch.clone(),
        resets_at: resets(limits, f.agent, &standing),
        said: heard.said.clone(),
        standing,
        started_at: heard.began_at.unwrap_or(active_at),
        active_at,
        ended_at: ended.then_some(active_at),
    };
    if let Some((before, at)) = &f.shown {
        let only_step = Shown {
            active_at: before.active_at,
            ended_at: before.ended_at,
            ..shown.clone()
        } == *before;
        if *before == shown || (only_step && !new && now - at < STEP_MS) {
            return;
        }
    }
    board.show(&shown, new);
    f.shown = Some((shown, now));
    if ended {
        f.current = Current::Run { n, ended: true };
    }
}

/// Make room for one more session: the least recently active one without an open run goes, else
/// the least recently active one, which the log names.
fn make_room(state: &mut State, board: &Arc<dyn Board>) {
    while state.followed.len() >= FOLLOWED_MAX {
        let oldest = |open: bool| {
            state
                .followed
                .iter()
                .enumerate()
                .filter(|(_, f)| open || f.open_run().is_none())
                .min_by_key(|(_, f)| f.heard.last_at)
                .map(|(i, _)| i)
        };
        let (i, quiet) = match oldest(false) {
            Some(i) => (i, true),
            None => match oldest(true) {
                Some(i) => (i, false),
                None => return,
            },
        };
        let f = state.followed.swap_remove(i);
        if !quiet {
            state.counts.left_out += 1;
            board.left_out(f.agent, &f.session, &f.path);
        }
    }
}

pub(super) type Limits = Vec<(LocalAgentId, RunLimit)>;

fn limit_of(limits: &Limits, agent: LocalAgentId) -> Option<RunLimit> {
    limits
        .iter()
        .find(|(a, _)| *a == agent)
        .map(|(_, l)| l.clone())
}

/// When the limit a run failed on resets, as #864 reads it for a run.
fn resets(limits: &Limits, agent: LocalAgentId, standing: &Standing) -> Option<String> {
    let Standing::Failed { why, limit: true } = standing else {
        return None;
    };
    limit_of(limits, agent)?(why)?.resets_at
}

/// A run's title when its lines named none: the program and the folder it works in, in no
/// language ("Codex · api"), so runs of different folders tell apart.
pub(crate) fn untitled(agent: LocalAgentId, place: Option<&str>) -> String {
    let program = about(agent).0;
    match place.map(str::trim).filter(|p| !p.is_empty()) {
        Some(place) => format!("{program} · {place}"),
        None => program.to_owned(),
    }
}

#[cfg(test)]
mod tests;
