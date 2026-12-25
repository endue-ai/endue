//! The browser whose tabs `desk.browser.tabs` lists (ADR 0898): the one named, else the one in
//! front (behind the desk, when the desk is), else the only one open. And whom a script answers:
//! nobody but the person of a browser they keep to themselves (ADR 0896), and no agent of any app
//! while agents are kept to one window (ADR 0900), for a script reaches all the app has.

use desk_computer::apps::App as Running;
use desk_sys::scripting::{App, BROWSER_TABS, Consent, SAFARI_TABS, Script, Scripting};
use serde_json::{Map, Value, json};

use crate::eris_front::in_front;
use crate::handler::Core;

/// Who runs a command for the person: the desk itself.
pub(super) const DESK: &str = "desk";

/// The browsers, by the word a call names each with.
pub(super) const BROWSERS: [(&str, App); 7] = [
    ("safari", App::Safari),
    ("chrome", App::Chrome),
    ("edge", App::Edge),
    ("brave", App::Brave),
    ("arc", App::Arc),
    ("whale", App::Whale),
    ("vivaldi", App::Vivaldi),
];

/// The word of `app`, when it is a browser.
fn word(app: App) -> Option<&'static str> {
    let found = BROWSERS.iter().find(|(_, browser)| *browser == app);
    found.map(|(word, _)| *word)
}

/// The script that lists `browser`'s tabs, and where its answer is from.
pub(super) fn tabs_of(browser: App) -> (Script, &'static str) {
    let script = match browser {
        App::Safari => SAFARI_TABS,
        other => BROWSER_TABS.of(other),
    };
    (script, word(browser).unwrap_or("browser"))
}

/// The params `script` gets of a call's `args`: its own, without what only the desk reads, and which
/// browser it is for one that several answer.
pub(super) fn params(script: &Script, args: &Map<String, Value>) -> Value {
    let mut params = args.clone();
    params.remove("allow");
    if script.id == BROWSER_TABS.id {
        params.insert("bundle".to_owned(), json!(script.app.bundle()));
        params.insert("name".to_owned(), json!(script.app.name()));
    }
    params.remove("browser");
    Value::Object(params)
}

impl Core {
    /// The browser a call with `args` is about.
    pub(super) fn browser(
        &self,
        source: &dyn Scripting,
        args: &Map<String, Value>,
    ) -> Result<App, String> {
        let named = args.get("browser").and_then(Value::as_str);
        if let Some(named) = named {
            let found = BROWSERS.iter().find(|(word, _)| *word == named);
            return found
                .map(|(_, browser)| *browser)
                .ok_or_else(|| format!("{named} is no browser the desk can list the tabs of."));
        }
        if let Some(browser) = self.browser_in_front() {
            return Ok(browser);
        }
        let runs = |app: App| {
            let consent = source.consent(app, false);
            consent.is_ok_and(|consent| consent != Consent::NotRunning)
        };
        let open: Vec<App> = BROWSERS
            .iter()
            .map(|(_, app)| *app)
            .filter(|app| runs(*app))
            .collect();
        match open.as_slice() {
            [one] => Ok(*one),
            [] => Err(
                "No browser is open whose tabs the desk can list. Ask the person which one \
                they mean, or open it with endue.computer.open if they want you to."
                    .to_owned(),
            ),
            several => {
                let names: Vec<&str> = several.iter().filter_map(|app| word(*app)).collect();
                Err(format!(
                    "Several browsers are open: {}. Say which with browser.",
                    names.join(", ")
                ))
            }
        }
    }

    fn browser_in_front(&self) -> Option<App> {
        let computer = self.computer.computer().ok()?;
        let (front, _) = in_front(computer.as_ref())?;
        let bundle = front.bundle_id?;
        let found = BROWSERS.iter().find(|(_, app)| app.bundle() == bundle);
        found.map(|(_, browser)| *browser)
    }

    /// Why `caller` may not reach `app` with a script, if it may not. What the person runs
    /// themselves, the desk calls.
    pub(super) fn script_kept_from(&self, caller: &str, app: App) -> Result<(), String> {
        if caller == DESK {
            return Ok(());
        }
        self.only_whole(caller).map_err(|refused| refused.message)?;
        if word(app).is_none() {
            return Ok(());
        }
        let browser = Running {
            pid: 0,
            name: app.name().to_owned(),
            bundle_id: Some(app.bundle().to_owned()),
            path: None,
            active: false,
            hidden: false,
            regular: true,
        };
        self.may_look_into(caller, Some(&browser))
            .map_err(|refused| refused.message)
    }
}
