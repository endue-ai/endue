//! The choices (`catalogue.json`): per row an agent command and its arguments, one English
//! sentence saying when to choose it, the values it needs, what Eris says once it ran, and example
//! lines with the answer expected. The examples are the scored set, per language; `chat` holds lines
//! that must go to the brain. A row that needs a site is a choice for a line that names one (ADR
//! 0988), and its sentence tells of that.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The row that opens an app.
pub const OPEN: &str = "computer.open";
/// The row that opens a site, or the app of its name.
pub const SITE: &str = "web.open";

/// A value a row needs before it runs. `App` may be left out of the command when `optional`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Need {
    App { optional: bool },
    On,
    Number,
    Site,
}

/// What a line gives a row: the values it needs, and the person's own words.
#[derive(Debug, Clone, Copy, Default)]
pub struct Values<'a> {
    pub app: Option<&'a str>,
    pub on: Option<bool>,
    pub number: Option<u32>,
    /// The first page of the site it names.
    pub site: Option<&'a str>,
    pub line: &'a str,
}

/// An example line and the answer it expects: the row's key, and its values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Example {
    pub lang: String,
    pub line: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    /// `on` or `off`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub number: Option<u32>,
}

/// One choice. `args` holds `$app`, `$app?`, `$on`, `$number` and `$site` where a value goes, and
/// `$line`, at any depth, where the person's own words do.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Row {
    pub key: String,
    pub command: String,
    pub args: Map<String, Value>,
    /// Told to the decision model, `$site` being the site the line names.
    pub when: String,
    #[serde(default)]
    pub needs: Vec<String>,
    /// Eris's act and not the person's own, in an app that is not the desk's: what it costs asks
    /// them, and "stop" ends it (ADR 0977, ADR 0985).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hers: bool,
    /// What Eris says once it ran, by language; English when the language has none.
    pub said: BTreeMap<String, String>,
    pub examples: Vec<Example>,
}

/// Every row, and the lines that are `chat`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Catalogue {
    pub rows: Vec<Row>,
    pub chat: Vec<Example>,
}

impl Catalogue {
    /// The desk's own catalogue.
    pub fn builtin() -> Self {
        // A test reads the file; a broken one fails it before any desk starts.
        serde_json::from_str(include_str!("../catalogue.json")).unwrap_or(Self {
            rows: Vec::new(),
            chat: Vec::new(),
        })
    }

    pub fn row(&self, key: &str) -> Option<&Row> {
        self.rows.iter().find(|row| row.key == key)
    }

    /// Whether any row needs `need` (an optional app counts as an app).
    pub fn wants(&self, need: Need) -> bool {
        self.rows.iter().any(|row| {
            row.needs().iter().any(|n| match (n, need) {
                (Need::App { .. }, Need::App { .. }) => true,
                (a, b) => *a == b,
            })
        })
    }
}

impl Row {
    pub fn needs(&self) -> Vec<Need> {
        self.needs
            .iter()
            .filter_map(|need| match need.as_str() {
                "app" => Some(Need::App { optional: false }),
                "app?" => Some(Need::App { optional: true }),
                "on" => Some(Need::On),
                "number" => Some(Need::Number),
                "site" => Some(Need::Site),
                _ => None,
            })
            .collect()
    }

    /// What the decision model is told of it for a line that names `site`, if any: nothing where it
    /// needs one and the line names none. Nor is it asked whether an app is to be opened where the
    /// line names a site: the row that opens the site opens the app of its name too, and of two choices
    /// for one thing it would be sure of neither.
    pub fn told(&self, site: Option<&str>) -> Option<String> {
        match (self.needs().contains(&Need::Site), site) {
            (true, None) => None,
            (true, Some(site)) => Some(self.when.replace("$site", site)),
            (false, Some(_)) if self.key == OPEN => None,
            (false, _) => Some(self.when.clone()),
        }
    }

    /// The command's arguments with what a line gives put in: an optional app that it does not is
    /// left out.
    pub fn fill(&self, values: Values<'_>) -> Map<String, Value> {
        let mut out = Map::new();
        for (name, value) in &self.args {
            let filled = match value.as_str() {
                Some("$app") | Some("$app?") => values.app.map(Value::from),
                Some("$on") => values.on.map(Value::Bool),
                Some("$number") => values.number.map(Value::from),
                Some("$site") => values.site.map(Value::from),
                _ => Some(said_in(value, values.line)),
            };
            if let Some(filled) = filled {
                out.insert(name.clone(), filled);
            }
        }
        out
    }

    /// What Eris says once it ran, in `lang`.
    pub fn said(&self, lang: &str) -> &str {
        said_by(&self.said, lang).unwrap_or("Done.")
    }
}

/// What `said` has in `lang`, or else in English.
pub(crate) fn said_by<'a>(said: &'a BTreeMap<String, String>, lang: &str) -> Option<&'a str> {
    said.get(lang)
        .or_else(|| said.get("en"))
        .map(String::as_str)
}

/// `value` with the person's own `line` in place of each `$line`, however deep.
fn said_in(value: &Value, line: &str) -> Value {
    match value {
        Value::String(text) if text == "$line" => Value::from(line),
        Value::Array(all) => all.iter().map(|value| said_in(value, line)).collect(),
        Value::Object(all) => {
            let filled = all
                .iter()
                .map(|(key, value)| (key.clone(), said_in(value, line)));
            Value::Object(filled.collect())
        }
        _ => value.clone(),
    }
}
