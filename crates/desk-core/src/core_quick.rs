//! A short line for Eris takes the cheapest path first (ADR 0462, ADR 0472). brain.say offers the
//! person's own line, without attachments, to its turn; the turn asks here before the brain hears
//! it. First the person's own words about her memory, "기억해: …" or "그거 잊어" (ADR 0619,
//! eris_keep.rs). Zero: the person's own words for a shortcut they chose (ADR 0640). One:
//! desk-spoken's grammar, for the commands that map to an agent command. Two: the rules
//! (desk-intent). Three: one call to endue AI's decision model, only for a language with a scored
//! set, and while another brain answers only when the person lets it be (ADR 0805). A pick runs
//! as the person's own act (core_quick_run.rs); anything else is the brain's turn, with the same
//! words. A line read while the person still said it (ADR 0800, core_foresee.rs) is
//! not asked again: its decision is taken, or waited for within the deadline. The desk's log keeps
//! why, never the line.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use desk_bridge::{BrainName, LogLevel};
use desk_intent::{
    Asked, Catalogue, Decide, Decision, Facts, Hint, Pick, Reason, Thresholds, UNSERVED, Way,
    ask_within, hint, language_of, questions, read, rules,
};
use desk_spoken::{App, Command, Context, Lang, Parsed, SystemOp, WindowOp, parse};
use serde_json::{Map, Value, json};

use crate::account::{Problem, State};
use crate::core_foresee::{Foresight, Taken};
use crate::handler::Core;

/// How long the decision model may take before the line goes to the brain (ADR 0798): the relay
/// gives the model 500 ms, and the way there and back fits in the rest.
pub(crate) const DEADLINE: Duration = Duration::from_millis(600);

/// How long an endue AI that answered it serves no decision relay is left alone (#1679): lines go
/// straight to the brain meanwhile, and once the relay is served it is asked again on its own.
const UNSERVED_FOR: Duration = Duration::from_secs(600);

/// The desk's settings (owner `desk`) that let the decision model be asked while another brain
/// answers (ADR 0805), and that keep every turn on this computer, which wins.
const OWNER: &str = "desk";
const ENDUE_DECISIONS: &str = "brain.endue-decisions";
const LOCAL_ONLY: &str = "brain.local-only";

#[derive(Default)]
pub(crate) struct Quick {
    /// The person's lines brain.say offered their turns, not yet taken.
    offered: Mutex<Vec<String>>,
    /// The decision client and thresholds a test gives, asked as a signed-in desk on endue AI's
    /// brain would ask; otherwise the account's platform and the committed thresholds.
    given: Option<(Arc<dyn Decide>, Thresholds)>,
    /// The test's desk answers on another brain than endue AI's (ADR 0805).
    beside: bool,
    /// endue AI answered `notice`: the account has not acknowledged it, until the desk restarts.
    unnoticed: AtomicBool,
    /// When endue AI last answered it serves no relay (`UNSERVED`).
    unserved: Mutex<Option<Instant>>,
    catalogue: OnceLock<Catalogue>,
    thresholds: OnceLock<Thresholds>,
    /// What the decision model said of each turn's line that it picked nothing for (ADR 0730).
    hints: Mutex<HashMap<String, Hint>>,
    /// What it said of lines while the person still said them (ADR 0800).
    pub(crate) foresight: Foresight,
}

impl Quick {
    /// brain.say hands `line` to a turn that may take it.
    pub(crate) fn offer(&self, line: &str) {
        self.lock().push(line.to_owned());
    }

    /// Whether `line` was offered, taking the offer.
    fn take(&self, line: &str) -> bool {
        let mut offered = self.lock();
        let at = offered.iter().position(|l| l == line);
        at.map(|at| offered.remove(at)).is_some()
    }

    /// What the decision model said of turn `turn`'s line, if it was asked and picked nothing.
    pub(crate) fn hint_of(&self, turn: &str) -> Option<Hint> {
        self.hints
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(turn)
            .cloned()
    }

    /// Turn `turn` ended: what was said of its line goes.
    pub(crate) fn forget(&self, turn: &str) {
        self.hints
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(turn);
    }

    fn keep(&self, turn: &str, hint: Hint) {
        let mut hints = self.hints.lock().unwrap_or_else(|e| e.into_inner());
        hints.insert(turn.to_owned(), hint);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<String>> {
        self.offered.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(crate) fn catalogue(&self) -> &Catalogue {
        self.catalogue.get_or_init(Catalogue::builtin)
    }

    fn thresholds(&self) -> &Thresholds {
        match &self.given {
            Some((_, given)) => given,
            None => self.thresholds.get_or_init(Thresholds::builtin),
        }
    }
}

/// The catalogue row a grammar command means, with its app and on or off; `None` for a command no
/// row does (brighter, a restart...), which goes on down the steps.
fn row_of(command: &Command) -> Option<(&'static str, Option<String>, Option<bool>)> {
    let row = |key| Some((key, None, None));
    match command {
        Command::System(op) => match op {
            SystemOp::VolumeUp => row("system.volume.up"),
            SystemOp::VolumeDown => row("system.volume.down"),
            SystemOp::Mute => row("system.mute"),
            SystemOp::DarkMode(true) => row("system.dark"),
            SystemOp::DarkMode(false) => row("system.light"),
            SystemOp::Lock => row("system.lock"),
            SystemOp::Screenshot => row("system.screenshot"),
            SystemOp::DoNotDisturb(on) => Some(("system.focus", None, Some(*on))),
            _ => None,
        },
        Command::OpenApp(app) | Command::SwitchApp(app) => {
            Some(("computer.open", Some(app.name.clone()), None))
        }
        Command::Window(WindowOp::LeftHalf) => row("computer.place.left-half"),
        Command::Window(WindowOp::RightHalf) => row("computer.place.right-half"),
        Command::Window(WindowOp::Full) => row("computer.place.fill"),
        _ => None,
    }
}

impl Core {
    /// A desk whose decisions come from `decide` with `thresholds`, as a signed-in desk on endue
    /// AI's brain would ask them. For tests; the desk's own asks the account's platform.
    pub fn with_decisions(mut self, decide: Arc<dyn Decide>, thresholds: Thresholds) -> Self {
        self.quick.given = Some((decide, thresholds));
        self
    }

    /// As `with_decisions`, on a desk whose turns go to another brain than endue AI's: step three
    /// is asked only as the person's settings let it be (ADR 0805). For tests.
    pub fn with_decisions_beside(
        mut self,
        decide: Arc<dyn Decide>,
        thresholds: Thresholds,
    ) -> Self {
        self.quick.beside = true;
        self.with_decisions(decide, thresholds)
    }

    /// Whether the decision model is sure turn `turn`'s line needs words alone (ADR 0799).
    pub(crate) fn words_alone(&self, turn: &str) -> bool {
        self.quick.hint_of(turn).is_some_and(|hint| hint.words)
    }

    /// Steps one to three for the person's line of turn `turn`: `true` when a pick ran and the
    /// turn is over, `false` when the brain hears the line.
    pub(crate) fn quick_line(&self, turn: &str, line: &str) -> bool {
        if !self.quick.take(line) {
            return false;
        }
        if self.memory_line(turn, line) {
            return true;
        }
        let lang = language_of(line);
        let apps = self.running_apps();
        let picked = self.shortcut_pick(line, lang);
        let way = match picked.or_else(|| self.grammar(line, lang, &apps)) {
            Some(pick) => Way::Pick(pick),
            None => self.decided(turn, line, lang, &apps),
        };
        match way {
            Way::Pick(pick) => {
                self.run_pick(turn, &pick, lang);
                true
            }
            Way::Brain(reason) => {
                self.quick_log(turn, &reason);
                false
            }
        }
    }

    /// Step one: a grammar command that maps to a row.
    fn grammar(&self, line: &str, lang: &str, apps: &[String]) -> Option<Pick> {
        let apps = apps.iter().map(|name| App {
            bundle: name.clone(),
            names: vec![name.clone()],
        });
        let context = Context {
            apps: apps.collect(),
            ..Context::default()
        };
        let spoken = if lang == "ko" { Lang::Ko } else { Lang::En };
        let Parsed::Command(command) = parse(line, spoken, &context) else {
            return None;
        };
        let (key, app, on) = row_of(&command)?;
        let row = self.quick.catalogue().row(key)?;
        Some(Pick {
            key: row.key.clone(),
            command: row.command.clone(),
            args: row.fill(app.as_deref(), on, None),
            said: row.said(lang).to_owned(),
        })
    }

    /// Step two, and whom step three asks: why the decision model is not asked about `line` in
    /// `lang`, or its client.
    pub(crate) fn quick_asker(&self, line: &str, lang: &str) -> Result<Arc<dyn Decide>, Reason> {
        if let Some(reason) = rules(line, self.facts()) {
            return Err(reason);
        }
        let unserved = *self
            .quick
            .unserved
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if unserved.is_some_and(|at| at.elapsed() < UNSERVED_FOR) {
            return Err(Reason::Unserved);
        }
        let decide = self.decide().ok_or(Reason::NoClient)?;
        if self.quick.thresholds().of(lang).is_none() {
            return Err(Reason::Unscored);
        }
        Ok(decide)
    }

    /// Steps two and three.
    fn decided(&self, turn: &str, line: &str, lang: &str, apps: &[String]) -> Way {
        let decide = match self.quick_asker(line, lang) {
            Ok(decide) => decide,
            Err(reason) => return Way::Brain(reason),
        };
        let (catalogue, thresholds) = (self.quick.catalogue(), self.quick.thresholds());
        let start = Instant::now();
        // Read while the person said it (ADR 0800): that answer, with the apps it named.
        let (decision, apps) = match self.quick.foresight.take(line, start + DEADLINE) {
            Taken::Came(decision, named) => {
                self.foreseen_log(turn, start.elapsed());
                (decision, named)
            }
            Taken::Late => return Way::Brain(Reason::Late),
            // Waited for only until the deadline; the call goes on so its connection stays warm.
            Taken::Not => match ask_within(&decide, questions(catalogue, line, apps), DEADLINE) {
                Asked::Came(Ok(decision)) => (decision, apps.to_vec()),
                Asked::Came(Err(_)) => return Way::Brain(Reason::Failed),
                Asked::Late => return Way::Brain(Reason::Late),
            },
        };
        self.heard(&decision);
        // Whatever it picks, what it says of the line shapes the brain's turn if one follows.
        if let Some(hint) = hint(&decision, catalogue) {
            self.quick.keep(turn, hint);
        }
        read(
            &decision,
            catalogue,
            thresholds,
            line,
            &apps,
            start.elapsed(),
            DEADLINE,
        )
    }

    /// What an undecided answer says of the account or the relay: `notice` holds until the desk
    /// restarts, `UNSERVED` for `UNSERVED_FOR`.
    pub(crate) fn heard(&self, decision: &Decision) {
        let Decision::Undecided(no) = decision else {
            return;
        };
        match no.reason.as_str() {
            "notice" => self.quick.unnoticed.store(true, Ordering::SeqCst),
            UNSERVED => {
                let mut at = self
                    .quick
                    .unserved
                    .lock()
                    .unwrap_or_else(|e| e.into_inner());
                *at = Some(Instant::now());
            }
            _ => {}
        }
    }

    /// What the desk knows now, for step two (desk-intent's rules).
    pub(crate) fn facts(&self) -> Facts {
        let noticed = !self.quick.unnoticed.load(Ordering::SeqCst);
        let endue_decisions = self.endue_decisions();
        if self.quick.given.is_some() {
            let given = Facts {
                signed_in: true,
                online: true,
                endue_brain: !self.quick.beside,
                endue_decisions,
                noticed,
                attached: false,
            };
            return given;
        }
        let status = self.account.as_ref().map(|account| account.status());
        let signed_in = status.as_ref().is_some_and(|s| s.state == State::SignedIn);
        let offline = status.is_some_and(|s| s.problem == Some(Problem::Offline));
        let chosen = self.talking().and_then(|picked| picked.chosen);
        Facts {
            signed_in,
            online: !offline,
            endue_brain: chosen == Some(BrainName::Endue),
            endue_decisions,
            noticed,
            attached: false,
        }
    }

    /// Whether the person lets the decision model on endue AI be asked while another brain
    /// answers (ADR 0805): `brain.endue-decisions` on, and not every turn kept on this computer.
    fn endue_decisions(&self) -> bool {
        let on = |key| self.setting_in_force(OWNER, key).and_then(|v| v.as_bool()) == Some(true);
        on(ENDUE_DECISIONS) && !on(LOCAL_ONLY)
    }

    fn decide(&self) -> Option<Arc<dyn Decide>> {
        if let Some((decide, _)) = &self.quick.given {
            return Some(Arc::clone(decide));
        }
        let platform = self.studio.platform(self.account.as_ref())?;
        Some(platform as Arc<dyn Decide>)
    }

    /// The names of the ordinary apps running, as the decision model may see them.
    pub(crate) fn running_apps(&self) -> Vec<String> {
        let Ok(computer) = self.computer.computer() else {
            return Vec::new();
        };
        let apps = computer.apps().unwrap_or_default().into_iter();
        let names = apps.filter(|app| app.regular).map(|app| app.name);
        names.filter(|name| !name.trim().is_empty()).collect()
    }

    /// Why the line went to the brain, in the desk's log (channel `brain`), with the way and depth
    /// the decision model gave it (ADR 0799); never the line.
    fn quick_log(&self, turn: &str, reason: &Reason) {
        let why = format!("{reason:?}");
        let mut fields = Map::new();
        fields.insert("quickTurn".to_owned(), json!(turn));
        fields.insert("reason".to_owned(), Value::String(why.clone()));
        if let Some(hint) = self.quick.hint_of(turn) {
            fields.insert("words".to_owned(), json!(hint.words));
            let depth = hint.depth.map(|depth| depth.key());
            fields.insert("depth".to_owned(), json!(depth));
        }
        let message = format!("a line went to the brain: {why}");
        self.append("brain", LogLevel::Debug, message, Some(fields));
    }

    /// The line's decision was made while the person said it; `waited` at its end, if at all.
    fn foreseen_log(&self, turn: &str, waited: Duration) {
        let mut fields = Map::new();
        fields.insert("quickTurn".to_owned(), json!(turn));
        let waited = u64::try_from(waited.as_millis()).unwrap_or(u64::MAX);
        fields.insert("waitedMs".to_owned(), json!(waited));
        let message = "a line's decision was made while it was said".to_owned();
        self.append("brain", LogLevel::Debug, message, Some(fields));
    }
}
