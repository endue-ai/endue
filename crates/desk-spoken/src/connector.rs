//! App connectors: one declarative YAML file per app says, for each verb, the paths to try, and
//! this module orders them into the ladder: the app's API, a menu bar item, a screen element,
//! a shortcut. An app without a connector gets the general ladder; past the last path, Eris.

use std::collections::BTreeMap;
use std::fmt;

use serde::Deserialize;

use crate::grammar::App;
use crate::tier::{Tier, verb_tier};

/// One deterministic way to do a verb in an app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Path {
    /// A call the driver knows by name (an Apple Event, a URL scheme, a system framework).
    Api {
        /// The call's name, such as `history.back`.
        name: String,
        /// Its arguments.
        args: BTreeMap<String, String>,
    },
    /// A menu bar item, by the titles down to it.
    Menu(Vec<String>),
    /// An element on screen, by title and optionally role.
    Element {
        /// The title it shows.
        title: String,
        /// The accessibility role it must have.
        role: Option<String>,
    },
    /// A key or chord, such as `cmd+t`, and what follows it.
    Keys(String, Then),
}

impl Path {
    fn rank(&self) -> u8 {
        match self {
            Self::Api { .. } => 0,
            Self::Menu(_) => 1,
            Self::Element { .. } => 2,
            Self::Keys(..) => 3,
        }
    }
}

/// What follows a chord: nothing, or what the verb was said about, typed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Then {
    /// Nothing.
    #[default]
    Nothing,
    /// Type what was said.
    Type,
    /// Type what was said, then Return.
    TypeEnter,
}

/// The paths to try for a verb, in order, and what the verb waits for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ladder {
    /// The paths, the most direct first.
    pub paths: Vec<Path>,
    /// What the act waits for.
    pub tier: Tier,
}

impl Ladder {
    /// The ladder with what the verb was said about put where an api argument says `{}`.
    /// Paths that need words (`{}`, or typing after a chord) are dropped when there are none.
    pub fn about(mut self, said: Option<&str>) -> Self {
        self.paths.retain_mut(|path| match path {
            Path::Api { args, .. } => {
                let wants = args.values().any(|value| value.contains("{}"));
                if let Some(said) = said {
                    for value in args.values_mut() {
                        *value = value.replace("{}", said);
                    }
                }
                said.is_some() || !wants
            }
            Path::Keys(_, then) => said.is_some() || *then == Then::Nothing,
            Path::Menu(_) | Path::Element { .. } => true,
        });
        self
    }
}

/// Where a verb goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resolution {
    /// Try these paths; when the last fails, hand the line to Eris.
    Ladder(Ladder),
    /// No deterministic path is known: hand the line to Eris.
    Eris,
}

/// Why a connector file was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectorError(pub String);

impl fmt::Display for ConnectorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ConnectorError {}

/// One app's connector.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Connector {
    /// The app's bundle id.
    pub app: String,
    /// The names the app answers to.
    pub names: Vec<String>,
    verbs: BTreeMap<String, Ladder>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    app: String,
    #[serde(default)]
    names: Vec<String>,
    verbs: BTreeMap<String, VerbFile>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct VerbFile {
    tier: Option<Tier>,
    paths: Vec<PathFile>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PathFile {
    api: Option<String>,
    #[serde(default)]
    args: BTreeMap<String, String>,
    menu: Option<Vec<String>>,
    element: Option<String>,
    role: Option<String>,
    keys: Option<String>,
    then: Option<Then>,
}

const MAX_PATHS: usize = 8;

impl Connector {
    /// Read a connector file. Anything it does not say exactly is refused, with the reason.
    pub fn parse(yaml: &str) -> Result<Self, ConnectorError> {
        let file: File = yaml_serde::from_str(yaml).map_err(|e| refuse(e.to_string()))?;
        if !file.app.contains('.') || file.app.chars().any(char::is_whitespace) {
            return Err(refuse(format!("`{}` is not a bundle id", file.app)));
        }
        if file.verbs.is_empty() {
            return Err(refuse("a connector names at least one verb"));
        }
        let mut verbs = BTreeMap::new();
        for (verb, said) in file.verbs {
            let named =
                |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-';
            if verb.is_empty() || !verb.chars().all(named) {
                return Err(refuse(format!("`{verb}` is not a verb name")));
            }
            if said.paths.is_empty() || said.paths.len() > MAX_PATHS {
                return Err(refuse(format!("`{verb}` needs 1 to {MAX_PATHS} paths")));
            }
            let mut paths = said
                .paths
                .into_iter()
                .map(|path| read_path(&verb, path))
                .collect::<Result<Vec<_>, _>>()?;
            paths.sort_by_key(Path::rank);
            // A file may ask for more care than the shared table, never for less.
            let tier = match (verb_tier(&verb), said.tier) {
                (Some(shared), Some(own)) => shared.max(own),
                (Some(shared), None) => shared,
                (None, own) => own.unwrap_or(Tier::Confirm),
            };
            verbs.insert(verb, Ladder { paths, tier });
        }
        Ok(Self {
            app: file.app,
            names: file.names,
            verbs,
        })
    }

    /// The verbs this connector knows.
    pub fn verbs(&self) -> impl Iterator<Item = &str> {
        self.verbs.keys().map(String::as_str)
    }
}

fn read_path(verb: &str, path: PathFile) -> Result<Path, ConnectorError> {
    let kinds = [
        path.api.is_some(),
        path.menu.is_some(),
        path.element.is_some(),
        path.keys.is_some(),
    ];
    if kinds.iter().filter(|set| **set).count() != 1 {
        return Err(refuse(format!(
            "a path of `{verb}` is one of api, menu, element or keys"
        )));
    }
    if path.api.is_none() && !path.args.is_empty()
        || path.element.is_none() && path.role.is_some()
        || path.keys.is_none() && path.then.is_some()
    {
        return Err(refuse(format!(
            "a path of `{verb}` has a field its kind does not take"
        )));
    }
    if let Some(name) = path.api {
        let named = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_');
        if name.is_empty() || !name.chars().all(named) {
            return Err(refuse(format!("`{name}` is not an api name")));
        }
        return Ok(Path::Api {
            name,
            args: path.args,
        });
    }
    if let Some(titles) = path.menu {
        if titles.is_empty() || titles.iter().any(|title| title.trim().is_empty()) {
            return Err(refuse(format!(
                "a menu path of `{verb}` names every title down to the item"
            )));
        }
        return Ok(Path::Menu(titles));
    }
    if let Some(title) = path.element {
        if title.trim().is_empty() {
            return Err(refuse(format!("an element path of `{verb}` needs a title")));
        }
        return Ok(Path::Element {
            title,
            role: path.role,
        });
    }
    let chord = path.keys.unwrap_or_default();
    if !crate::keys::well_formed(&chord) {
        return Err(refuse(format!("`{chord}` is not a chord")));
    }
    Ok(Path::Keys(chord, path.then.unwrap_or_default()))
}

fn refuse(why: impl Into<String>) -> ConnectorError {
    ConnectorError(why.into())
}

/// Every connector on this computer, by app.
#[derive(Debug, Clone, Default)]
pub struct Connectors {
    by_app: BTreeMap<String, Connector>,
}

impl Connectors {
    /// No connector yet.
    pub fn new() -> Self {
        Self::default()
    }

    /// Add a connector; one for the same app is replaced.
    pub fn add(&mut self, connector: Connector) {
        self.by_app.insert(connector.app.clone(), connector);
    }

    /// The apps the connectors name, for the grammar's [`crate::Context`].
    pub fn apps(&self) -> Vec<App> {
        self.by_app
            .values()
            .filter(|connector| !connector.names.is_empty())
            .map(|connector| App {
                bundle: connector.app.clone(),
                names: connector.names.clone(),
            })
            .collect()
    }

    /// Every verb `front` answers to, by name: its connector's, and the general ladder's it does
    /// not override.
    pub fn verbs(&self, front: Option<&str>) -> BTreeMap<String, Ladder> {
        let mut verbs: BTreeMap<String, Ladder> = GENERAL
            .iter()
            .filter_map(|verb| match self.resolve(None, verb) {
                Resolution::Ladder(ladder) => Some(((*verb).to_owned(), ladder)),
                Resolution::Eris => None,
            })
            .collect();
        if let Some(connector) = front.and_then(|app| self.by_app.get(app)) {
            verbs.extend(connector.verbs.clone());
        }
        verbs
    }

    /// Whether `app` has a connector that says how `verb` is done in it: the general ladder's chord may
    /// do something else there (`cmd+r` replies in a mail app).
    pub fn has(&self, app: &str, verb: &str) -> bool {
        let own = self.by_app.get(app);
        own.is_some_and(|connector| connector.verbs.contains_key(verb))
    }

    /// Where `verb` goes in the app in front (`front` is its bundle id).
    pub fn resolve(&self, front: Option<&str>, verb: &str) -> Resolution {
        let own = front
            .and_then(|app| self.by_app.get(app))
            .and_then(|connector| connector.verbs.get(verb));
        if let Some(ladder) = own {
            return Resolution::Ladder(ladder.clone());
        }
        match (general(verb), verb_tier(verb)) {
            (Some((chord, then)), Some(tier)) => Resolution::Ladder(Ladder {
                paths: vec![Path::Keys(chord.to_owned(), then)],
                tier,
            }),
            _ => Resolution::Eris,
        }
    }
}

/// The verbs of the general ladder.
const GENERAL: [&str; 9] = [
    "tab.new",
    "tab.close",
    "tab.next",
    "tab.previous",
    "back",
    "forward",
    "reload",
    "new",
    "find",
];

/// The shortcut most Mac apps share for a verb: the general ladder.
fn general(verb: &str) -> Option<(&'static str, Then)> {
    let chord = match verb {
        "tab.new" => "cmd+t",
        "tab.close" => "cmd+w",
        "tab.next" => "ctrl+tab",
        "tab.previous" => "ctrl+shift+tab",
        "back" => "cmd+[",
        "forward" => "cmd+]",
        "reload" => "cmd+r",
        "new" => "cmd+n",
        "find" => return Some(("cmd+f", Then::Type)),
        _ => return None,
    };
    Some((chord, Then::Nothing))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verbs_lists_the_apps_own_and_the_general_ladder() {
        let mut connectors = Connectors::new();
        let yaml = "app: com.example.Player\nverbs:\n  next:\n    paths:\n      - keys: cmd+right\n  new:\n    paths:\n      - menu: [File, New Playlist]\n";
        connectors.add(Connector::parse(yaml).unwrap());
        let own = connectors.verbs(Some("com.example.Player"));
        assert_eq!(
            own["next"].paths,
            [Path::Keys("cmd+right".into(), Then::Nothing)]
        );
        assert_eq!(
            own["new"].paths,
            [Path::Menu(vec!["File".into(), "New Playlist".into()])]
        );
        assert_eq!(
            own["back"].paths,
            [Path::Keys("cmd+[".into(), Then::Nothing)]
        );
        assert_eq!(own.len(), GENERAL.len() + 1);
        let other = connectors.verbs(Some("com.example.Other"));
        assert_eq!(other.len(), GENERAL.len());
        assert!(!other.contains_key("next"));
        assert!(connectors.has("com.example.Player", "new"));
        assert!(!connectors.has("com.example.Player", "back") && other.contains_key("back"));
        assert!(!connectors.has("com.example.Other", "new"));
        assert_eq!(
            other["find"].paths,
            [Path::Keys("cmd+f".into(), Then::Type)]
        );
    }
}
