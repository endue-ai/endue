//! The choices (`catalogue.json`): per row an agent command and its arguments, one English
//! sentence saying when to choose it, the values it needs, what Eris says once it ran, and example
//! lines with the answer expected. The examples are the scored set, per language; `chat` holds lines
//! that must go to the brain.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// A value a row needs before it runs. `App` may be left out of the command when `optional`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Need {
    App { optional: bool },
    On,
    Number,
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

/// One choice. `args` holds `$app`, `$app?`, `$on` and `$number` where a value goes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Row {
    pub key: String,
    pub command: String,
    pub args: Map<String, Value>,
    pub when: String,
    #[serde(default)]
    pub needs: Vec<String>,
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
                _ => None,
            })
            .collect()
    }

    /// The command's arguments with the values put in: an optional app that is `None` is left out.
    pub fn fill(
        &self,
        app: Option<&str>,
        on: Option<bool>,
        number: Option<u32>,
    ) -> Map<String, Value> {
        let mut out = Map::new();
        for (name, value) in &self.args {
            let filled = match value.as_str() {
                Some("$app") | Some("$app?") => app.map(|a| Value::String(a.to_owned())),
                Some("$on") => on.map(Value::Bool),
                Some("$number") => number.map(Value::from),
                _ => Some(value.clone()),
            };
            if let Some(filled) = filled {
                out.insert(name.clone(), filled);
            }
        }
        out
    }

    /// What Eris says once it ran, in `lang`.
    pub fn said(&self, lang: &str) -> &str {
        self.said
            .get(lang)
            .or_else(|| self.said.get("en"))
            .map_or("Done.", String::as_str)
    }
}
