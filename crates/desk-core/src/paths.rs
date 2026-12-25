//! Bridge paths and patterns: lexical normalisation, glob matching and pattern containment.
//!
//! Paths use forward slashes and start at a root token: `/`, a drive (`C:`), `~` or `${...}`.
//! `${home}` is the same root as `~`.

/// Collapse `.`, `..` and empty segments. `None` when `..` would leave the root or there is no root,
/// for a path holding a NUL, and on Windows for one holding a backslash or a drive after its root
/// (`/x/C:y`): Windows reads a backslash as a separator and a drive as a root, so the path would
/// not name what it reads as.
pub fn normalize(path: &str) -> Option<String> {
    if path.contains('\0') || (cfg!(windows) && windows_escape(path)) {
        return None;
    }
    let (root, rest) = split_root(path)?;
    let mut segments: Vec<&str> = Vec::new();
    for segment in rest.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            other => segments.push(other),
        }
    }
    let mut out = root.to_owned();
    for segment in segments {
        if !out.ends_with('/') {
            out.push('/');
        }
        out.push_str(segment);
    }
    Some(out)
}

/// A backslash, or a segment after the root that Windows reads as a drive.
fn windows_escape(path: &str) -> bool {
    let drive = |segment: &str| {
        let bytes = segment.as_bytes();
        bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
    };
    path.contains('\\') || path.split('/').skip(1).any(drive)
}

fn split_root(path: &str) -> Option<(&str, &str)> {
    if let Some(rest) = path.strip_prefix('/') {
        return Some(("/", rest));
    }
    if path == "~" || path.starts_with("~/") {
        return Some(("~", &path[1..]));
    }
    if let Some(rest) = path.strip_prefix("${home}") {
        return (rest.is_empty() || rest.starts_with('/')).then_some(("~", rest));
    }
    if path.starts_with("${") {
        let end = path.find('}')?;
        let rest = &path[end + 1..];
        return (rest.is_empty() || rest.starts_with('/')).then_some((&path[..=end], rest));
    }
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Some((&path[..2], &path[2..]));
    }
    None
}

fn segments(path: &str) -> Vec<&str> {
    path.split('/').collect()
}

/// Glob match on normalised paths: `*` and `?` stay within a segment, `**` spans segments,
/// and `dir/**` also matches `dir` itself.
pub fn glob_match(pattern: &str, path: &str) -> bool {
    match (normalize(pattern), normalize(path)) {
        (Some(pattern), Some(path)) => match_segments(&segments(&pattern), &segments(&path)),
        _ => false,
    }
}

fn match_segments(pattern: &[&str], path: &[&str]) -> bool {
    match pattern.split_first() {
        None => path.is_empty(),
        Some((&"**", rest)) => {
            match_segments(rest, path) || (!path.is_empty() && match_segments(pattern, &path[1..]))
        }
        Some((first, rest)) => {
            !path.is_empty() && match_segment(first, path[0]) && match_segments(rest, &path[1..])
        }
    }
}

fn match_segment(pattern: &str, text: &str) -> bool {
    let (p, t): (Vec<char>, Vec<char>) = (pattern.chars().collect(), text.chars().collect());
    let (mut pi, mut ti, mut star, mut mark) = (0, 0, None, 0);
    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = Some(pi);
            mark = ti;
            pi += 1;
        } else if let Some(s) = star {
            pi = s + 1;
            mark += 1;
            ti = mark;
        } else {
            return false;
        }
    }
    p[pi..].iter().all(|&c| c == '*')
}

fn has_wildcard(pattern: &str) -> bool {
    pattern.contains(['*', '?'])
}

/// Whether every path matched by `scope` is also matched by `grant`. Conservative: when in doubt, no.
pub fn pattern_covers(grant: &str, scope: &str) -> bool {
    let (Some(grant), Some(scope)) = (normalize(grant), normalize(scope)) else {
        return false;
    };
    if !has_wildcard(&scope) {
        return glob_match(&grant, &scope);
    }
    if grant == scope {
        return true;
    }
    match grant.strip_suffix("/**") {
        Some(prefix) if !has_wildcard(prefix) => {
            scope.starts_with(&format!("{prefix}/")) || scope == format!("{prefix}/**")
        }
        _ => false,
    }
}

/// Whether `path` matches one of `patterns`, once its dots are folded away.
pub fn path_in(patterns: &[String], path: &str) -> bool {
    normalize(path).is_some_and(|path| patterns.iter().any(|p| glob_match(p, &path)))
}

/// Whether `path` is the folder `folder` or lies in it. Both are names as they are, not patterns.
pub fn folder_covers(folder: &str, path: &str) -> bool {
    let (Some(folder), Some(path)) = (normalize(folder), normalize(path)) else {
        return false;
    };
    path == folder
        || path
            .strip_prefix(&folder)
            .is_some_and(|rest| folder.ends_with('/') || rest.starts_with('/'))
}

/// Host match: exact (case-insensitive), or `*.domain` for any subdomain of `domain`.
pub fn host_match(pattern: &str, host: &str) -> bool {
    let (pattern, host) = (pattern.to_ascii_lowercase(), host.to_ascii_lowercase());
    match pattern.strip_prefix("*.") {
        Some(domain) => host.ends_with(&format!(".{domain}")),
        None => pattern == host,
    }
}

/// Whether every host matched by `scope` is also matched by `grant`.
pub fn host_covers(grant: &str, scope: &str) -> bool {
    match scope.strip_prefix("*.") {
        Some(domain) => grant.strip_prefix("*.").is_some_and(|g| {
            let domain = domain.to_ascii_lowercase();
            let g = g.to_ascii_lowercase();
            domain == g || domain.ends_with(&format!(".{g}"))
        }),
        None => host_match(grant, scope),
    }
}

/// `*` in `pattern` matches any run of characters, dots included; everything else is literal. A `*`
/// in `text` is literal too, so a grant of `desk.*` covers a scope of `desk.theme.*`.
pub fn star_match(pattern: &str, text: &str) -> bool {
    let parts: Vec<&str> = pattern.split('*').collect();
    let (first, last) = (parts[0], parts[parts.len() - 1]);
    if parts.len() == 1 {
        return pattern == text;
    }
    if !text.starts_with(first) || text.len() < first.len() + last.len() || !text.ends_with(last) {
        return false;
    }
    let mut rest = &text[first.len()..text.len() - last.len()];
    for part in &parts[1..parts.len() - 1] {
        match rest.find(part) {
            Some(at) => rest = &rest[at + part.len()..],
            None => return false,
        }
    }
    true
}

/// `owner/key` against a setting pattern: `*` matches within its own side of the `/`, as in
/// `star_match`, so `endue.eris/*` covers every Eris setting and `*/*` every setting.
pub fn setting_match(pattern: &str, setting: &str) -> bool {
    match (pattern.split_once('/'), setting.split_once('/')) {
        (Some((owner, key)), Some((asked_owner, asked_key))) => {
            star_match(owner, asked_owner) && star_match(key, asked_key)
        }
        _ => false,
    }
}

/// A `net:connect` host pattern against a host and port: the host as `host_match` judges it, and
/// the port when the pattern names one (`studio.local:5900`); a pattern without one covers every port.
pub fn endpoint_match(pattern: &str, host: &str, port: u16) -> bool {
    let (name, wanted) = split_port(pattern);
    wanted.is_none_or(|wanted| wanted == port) && host_match(name, host)
}

/// Whether every host and port `scope` matches is matched by `grant` too.
pub fn endpoint_covers(grant: &str, scope: &str) -> bool {
    let ((granted, granted_port), (asked, asked_port)) = (split_port(grant), split_port(scope));
    (granted_port.is_none() || granted_port == asked_port) && host_covers(granted, asked)
}

/// Whether a granted list covers an asked one, where an absent list means all: every asked entry is
/// matched by a granted one, and only an absent grant covers an absent scope.
pub fn narrows<T>(
    granted: Option<&[T]>,
    asked: Option<&[T]>,
    matches: impl Fn(&T, &T) -> bool,
) -> bool {
    match (granted, asked) {
        (None, _) => true,
        (Some(_), None) => false,
        (Some(granted), Some(asked)) => asked.iter().all(|a| granted.iter().any(|g| matches(g, a))),
    }
}

/// net:connect and db:connect: whether `granted` covers every host and port `asked` names.
pub fn endpoints_cover(granted: &[String], asked: &[String]) -> bool {
    asked
        .iter()
        .all(|a| granted.iter().any(|g| endpoint_covers(g, a)))
}

/// net:connect and db:connect: whether one of `hosts` matches `host` and `port`.
pub fn reaches(hosts: &[String], host: &str, port: u16) -> bool {
    hosts.iter().any(|h| endpoint_match(h, host, port))
}

/// Whether a computer scope's apps hold `app`; one without a list holds every app and none.
pub fn app_in(apps: &Option<Vec<String>>, app: Option<&str>) -> bool {
    apps.as_ref()
        .is_none_or(|apps| app.is_some_and(|app| apps.iter().any(|a| a == app)))
}

/// A host pattern's name and its port, when it ends in one.
fn split_port(pattern: &str) -> (&str, Option<u16>) {
    match pattern.rsplit_once(':') {
        Some((name, port)) => port
            .parse()
            .map_or((pattern, None), |port| (name, Some(port))),
        None => (pattern, None),
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn a_path_with_a_nul_never_normalizes_and_windows_separators_count_on_windows() {
        assert_eq!(normalize("/a\0b"), None);
        assert!(super::windows_escape("~/a\\..\\b"));
        assert!(super::windows_escape("/x/C:y"));
        assert!(!super::windows_escape("C:/Users/me"));
        assert!(!super::windows_escape("~/Notes/Re: plan.md"));
    }

    use super::*;

    #[test]
    fn endpoints_match_a_port_when_the_pattern_names_one() {
        assert!(endpoint_match("studio.local:5900", "studio.local", 5900));
        assert!(!endpoint_match("studio.local:5900", "studio.local", 5901));
        assert!(endpoint_match("studio.local", "Studio.Local", 22));
        assert!(endpoint_match("*.example.com", "a.example.com", 5900));
        assert!(!endpoint_match("192.0.2.10", "192.0.2.11", 5900));
        assert!(endpoint_covers("studio.local", "studio.local:5900"));
        assert!(endpoint_covers("studio.local:5900", "studio.local:5900"));
        assert!(!endpoint_covers("studio.local:5900", "studio.local"));
        assert!(!endpoint_covers("studio.local:5900", "studio.local:22"));
        assert!(endpoint_covers("*.example.com", "*.a.example.com:5900"));
    }

    #[test]
    fn normalizes_roots_and_dots() {
        assert_eq!(normalize("~/a/./b/../c").as_deref(), Some("~/a/c"));
        assert_eq!(normalize("${home}/a").as_deref(), Some("~/a"));
        assert_eq!(normalize("/a//b/").as_deref(), Some("/a/b"));
        assert_eq!(normalize("C:/x/../y").as_deref(), Some("C:/y"));
        assert_eq!(normalize("~/..").as_deref(), None);
        assert_eq!(normalize("relative/path"), None);
    }

    #[test]
    fn globs_match_within_and_across_segments() {
        assert!(glob_match("~/Documents/*.md", "~/Documents/a.md"));
        assert!(!glob_match("~/Documents/*.md", "~/Documents/x/a.md"));
        assert!(glob_match("~/Documents/**", "~/Documents/x/a.md"));
        assert!(glob_match("~/Documents/**", "~/Documents"));
        assert!(!glob_match("~/Documents/**", "~/Desktop/a"));
    }

    #[test]
    fn containment_is_conservative() {
        assert!(pattern_covers("~/**", "~/Documents/**"));
        assert!(!pattern_covers("~/Documents/notes/**", "~/Documents/**"));
        assert!(pattern_covers("~/Documents/*.md", "~/Documents/a.md"));
        assert!(!pattern_covers("~/Documents/*.md", "~/Documents/*.txt"));
    }

    #[test]
    fn a_folder_covers_itself_and_what_is_in_it() {
        assert!(folder_covers("~/Project/desk", "~/Project/desk"));
        assert!(folder_covers("~/Project/desk/", "~/Project/desk/a/../b"));
        assert!(!folder_covers("~/Project/desk", "~/Project/desk-old"));
        assert!(!folder_covers("~/Project/desk", "~/Project"));
        assert!(!folder_covers("~/Project/desk", "~/Project/desk/../x"));
        assert!(
            !folder_covers("~/Project/*", "~/Project/desk"),
            "a name, not a pattern"
        );
        assert!(folder_covers("~/[id]", "~/[id]/page.tsx"));
    }

    #[test]
    fn hosts_match_exactly_or_by_subdomain() {
        assert!(host_match("*.example.com", "a.b.example.com"));
        assert!(!host_match("*.example.com", "example.com"));
        assert!(host_covers("*.example.com", "*.api.example.com"));
        assert!(!host_covers("api.example.com", "*.example.com"));
    }
}
