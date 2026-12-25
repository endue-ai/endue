//! An app window's key (ADR 0212). An app's first window is keyed by the app id; a file
//! opener that opens each file in a window of its own keys the later ones `<app>@<n>`, which the
//! desk page reports as the surface's app. desk-wm and the compositor seat and look up each
//! window by its key; the app is read from it where the app itself counts: a pane's app in
//! the snapshot, and in the shell its manifest and its native process.
//! `packages/runtime/src/instances.ts` makes the keys.

/// The app window `key` belongs to: the app id before `@<n>` when `key` is a later window's,
/// else `key` whole (an agent's view, such as `endue-agent:ana@home`, keeps its `@`).
pub fn app_of(key: &str) -> &str {
    let Some((app, n)) = key.rsplit_once('@') else {
        return key;
    };
    let number =
        n.starts_with(|c: char| ('1'..='9').contains(&c)) && n.bytes().all(|b| b.is_ascii_digit());
    let part = |part: &str| {
        part.starts_with(|c: char| c.is_ascii_lowercase())
            && (part.bytes()).all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    };
    let id = app.contains('.') && app.split('.').all(part);
    if number && id { app } else { key }
}

#[cfg(test)]
mod tests {
    use super::app_of;

    #[test]
    fn a_later_window_belongs_to_the_app_before_its_number() {
        assert_eq!(app_of("endue.images@2"), "endue.images");
        assert_eq!(app_of("example.hello-ui@12"), "example.hello-ui");
        assert_eq!(app_of("endue.images"), "endue.images");
    }

    #[test]
    fn any_other_id_stays_whole() {
        for id in [
            "endue-agent:ana@home",
            "agent:x@2",
            "keys",
            "endue.images@x",
            "endue.images@0",
            "endue.images@",
            "a@2",
            "Endue.images@2",
        ] {
            assert_eq!(app_of(id), id, "{id}");
        }
    }
}
