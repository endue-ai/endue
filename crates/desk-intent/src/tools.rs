//! Which tool of the app in front a line means. What a person says of the window before them ("이 메일
//! 보관해 줘", "scroll down a bit") is often one tool its app offers agents ("Archive the open message"),
//! or one of the app that Eris is at work in. The brain picks it in an answer of some seconds; the
//! decision model is asked here: the line, where it was said and the tools, each in a line. It picks one
//! or none. The desk does not ask it yet: `tools.json` says first how often it is right, also on the
//! words heard so far, since the line's end is what an act waits for.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::among::{Among, Picked};
use crate::questions::MOST_CRITERION;
use crate::read::Scored;
use crate::score::{MAX_FALSE_ACTS, threshold_of};
use crate::wire::{Decision, DecisionRequest};

const TOOLS: Among = Among {
    name: "tool",
    key: 't',
    // The app with the most tools has 61: one question, so that they are weighed against one another.
    each: 63,
    instructions: "Which of these things the desk can do `message` asks for, said with the app in \
                   `context` in front",
    none: "`message` asks for none of these: it is talk or an opinion, is for another app, asks for \
           more than one thing, or says not to do something",
};
/// The most tools asked about at once.
pub const MOST_TOOLS: usize = TOOLS.most();
/// How many tools a line may still mean where the model is not sure of one.
const LIKELY: usize = 3;

/// One tool of an app as the model is told of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tool {
    pub id: String,
    /// Its title and what it does, in the whole sentences a criterion has room for.
    pub what: String,
}

impl Tool {
    pub fn of(id: &str, title: &str, description: &str) -> Self {
        let mut what: String = title.trim().chars().take(MOST_CRITERION).collect();
        let mut between = ": ";
        for sentence in description.trim().split_inclusive(". ") {
            let more = format!("{what}{between}{}", sentence.trim_end());
            if more.chars().count() > MOST_CRITERION {
                // A first sentence too long for it still says the most of its beginning.
                if between == ": " {
                    what = more.chars().take(MOST_CRITERION).collect();
                }
                break;
            }
            (what, between) = (more, " ");
        }
        Self {
            id: id.to_owned(),
            what,
        }
    }

    /// The tools an app's manifest (`app.json`) offers agents, in its order.
    pub fn offered_by(manifest: &Value) -> Vec<Self> {
        let commands = manifest["contributes"]["commands"].as_array();
        let offered = commands.into_iter().flatten();
        let offered = offered.filter(|command| command["agent"] == Value::Bool(true));
        let tools = offered.filter_map(|command| {
            let title = command["title"].as_str()?;
            let description = command["description"].as_str().unwrap_or_default();
            Some(Self::of(command["id"].as_str()?, title, description))
        });
        tools.collect()
    }
}

/// Which of `tools` the line asks for, said where `around` tells: the app in front, its window, what
/// Eris is at. Those past [`MOST_TOOLS`] are not asked about.
pub fn which_tool(line: &str, around: &str, tools: &[Tool]) -> DecisionRequest {
    let told = tools.iter().map(|tool| tool.what.clone());
    TOOLS.request(line, around, told)
}

/// The tool `decision` picked of the `count` asked about; `None` when it picked none, or said not how
/// sure it is.
pub fn picked_tool(decision: &Decision, count: usize) -> Option<Picked> {
    TOOLS.picked(decision, count)
}

/// The places of the likeliest of the `count` tools asked about, three at most and the likeliest first:
/// what a brain that takes the line has to choose from.
pub fn likely_tools(decision: &Decision, count: usize) -> Vec<usize> {
    let likely = TOOLS.likely(decision, count);
    likely.iter().take(LIKELY).map(|one| one.at).collect()
}

/// The windows and lines the picking of tools is scored on (`tools.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToolSet {
    pub windows: BTreeMap<String, ToolWindow>,
    pub examples: Vec<ToolExample>,
}

/// Where a line is said.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToolWindow {
    pub around: String,
    /// Whose tools are asked about, by their folders in `apps/`: the app in front, then the one that
    /// Eris is at work in.
    pub apps: Vec<String>,
}

/// A line said in one of the windows, and the tools that do what it asks, any of them; no tool where it
/// has to be left to the brain.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToolExample {
    pub lang: String,
    pub window: String,
    pub line: String,
    pub expect: Vec<String>,
}

impl ToolSet {
    /// The desk's own set.
    pub fn builtin() -> Self {
        // A test reads the file; a broken one fails it before any desk starts.
        serde_json::from_str(include_str!("../tools.json")).unwrap_or(Self {
            windows: BTreeMap::new(),
            examples: Vec::new(),
        })
    }

    /// The window `example` is in.
    pub fn window(&self, example: &ToolExample) -> Option<&ToolWindow> {
        self.windows.get(&example.window)
    }
}

/// One example's answer as the relay gave it, and the tools it stands for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecordedTool {
    #[serde(flatten)]
    pub example: ToolExample,
    /// The tool it picked and how sure it was; none where it picked none.
    pub picked: Option<(String, f64)>,
    /// The tools it holds likeliest, the likeliest first.
    pub likely: Vec<String>,
    pub answer: Decision,
}

impl RecordedTool {
    /// What `answer` says of `example`, of which `tools` were asked about.
    pub fn of(example: &ToolExample, tools: &[Tool], answer: Decision) -> Self {
        let id = |at: usize| tools.get(at).map(|tool| tool.id.clone());
        let picked = picked_tool(&answer, tools.len());
        let likely = likely_tools(&answer, tools.len());
        Self {
            example: example.clone(),
            picked: picked.and_then(|its| Some((id(its.at)?, its.sure))),
            likely: likely.into_iter().filter_map(id).collect(),
            answer,
        }
    }

    /// Whether the tool it picked does what the line asks; `None` where it picked none.
    pub fn right(&self) -> Option<bool> {
        let (id, _) = self.picked.as_ref()?;
        Some(self.example.expect.contains(id))
    }
}

/// The scored set of `lang` from its recorded answers, as `score` makes one for the catalogue: a false
/// act is a tool run that does not do what the line asks.
pub fn score_tools(lang: &str, recorded: &[RecordedTool]) -> Option<Scored> {
    let of = || recorded.iter().filter(|its| its.example.lang == lang);
    let acts = of().filter_map(|its| Some((its.picked.as_ref()?.1, !its.right()?)));
    let model = of().find_map(|its| its.answer.model())?.to_owned();
    let acts: Vec<(f64, bool)> = acts.collect();
    Some(threshold_of(&acts, of().count(), model, MAX_FALSE_ACTS))
}
