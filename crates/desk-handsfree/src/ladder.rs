//! A verb down its ladder: each deterministic path in turn, the kind that worked here before
//! first, every try scored. Past the last path the line goes to Eris.

use std::time::Instant;

use desk_computer::Control;
use desk_memory::learned::{Lessons, MemoryPathKind};
use desk_spoken::{Ladder, Path, Then};

use crate::act::{self, End};

fn kind(path: &Path) -> MemoryPathKind {
    match path {
        Path::Api { .. } => MemoryPathKind::Api,
        Path::Menu(_) => MemoryPathKind::Menu,
        Path::Element { .. } => MemoryPathKind::Element,
        Path::Keys(..) => MemoryPathKind::Keys,
    }
}

fn one(control: &Control, path: &Path, said: Option<&str>) -> End {
    match path {
        // No driver calls an app's own API yet: the next path stands in.
        Path::Api { .. } => End::NotFound("api".to_owned()),
        Path::Menu(titles) => act::menu(control, titles),
        Path::Element { title, role } => act::press(control, title, role.as_deref()),
        Path::Keys(chord, then) => {
            let end = act::keys(control, chord);
            let (End::Done, Some(said)) = (&end, said) else {
                return end;
            };
            match then {
                Then::Nothing => End::Done,
                Then::Type => act::text(control, said),
                Then::TypeEnter => match act::text(control, said) {
                    End::Done => act::keys(control, "enter"),
                    end => end,
                },
            }
        }
    }
}

/// Run `verb` in `app` (a bundle id, when one is in front) down `ladder`.
pub fn run(
    control: &Control,
    lessons: &dyn Lessons,
    app: Option<&str>,
    verb: &str,
    ladder: Ladder,
    said: Option<&str>,
) -> End {
    climb(control, lessons, app, verb, ladder, said).0
}

/// Run `verb` in `app` down `ladder`, as a spoken line does, and say which kind of path worked:
/// each deterministic path in turn, the kinds that did best here first, every try scored in
/// `lessons`. `End::Eris` when none did.
pub fn climb(
    control: &Control,
    lessons: &dyn Lessons,
    app: Option<&str>,
    verb: &str,
    ladder: Ladder,
    said: Option<&str>,
) -> (End, Option<MemoryPathKind>) {
    let mut paths = ladder.about(said).paths;
    let app = app.unwrap_or("-");
    // Kinds that were tried here come in the order they did best; the rest keep the ladder's.
    let ranking = lessons.ranking(app, verb).unwrap_or_default();
    paths.sort_by_key(|path| {
        ranking
            .iter()
            .position(|ranked| *ranked == kind(path))
            .unwrap_or(ranking.len())
    });
    for path in &paths {
        if matches!(path, Path::Api { .. }) {
            continue;
        }
        let started = Instant::now();
        let end = one(control, path, said);
        if end == End::Stopped {
            return (end, None);
        }
        let ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        // A score that cannot be written must not undo an act that was made.
        let _ = lessons.score(app, verb, kind(path), end == End::Done, ms);
        if end == End::Done {
            return (end, Some(kind(path)));
        }
    }
    (End::Eris, None)
}
