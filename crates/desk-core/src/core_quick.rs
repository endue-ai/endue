//! A short line for Eris takes the cheapest path first (ADR 0462, ADR 0472). brain.say offers the
//! person's own line, without attachments, to its turn; the turn asks here before the brain hears
//! it. First the person's own words about her memory, "기억해: …" or "그거 잊어" (ADR 0619,
//! eris_keep.rs). Zero: the person's own words for a shortcut they chose (ADR 0640). One: a small act
//! in everyday words (ADR 0985, core_everyday.rs), then desk-spoken's grammar, for the commands that
//! map to an agent command, the app that goes by the name a line only opens (ADR 0984,
//! core_quick_open.rs), the web page it only asks for (ADR 0987, core_page.rs) and what it only
//! presses (ADR 0977, core_press.rs); or several of those, one after the other (ADR 0992,
//! core_several.rs). At the desk an act in no app is done in the desk's own window (ADR 0999,
//! core_ours.rs). Two: the rules (desk-intent). Three: one call to endue AI's decision model, only
//! for a language with a scored set, and while another brain answers only when the person lets it be
//! (ADR 0805). A pick runs as the person's own act (core_quick_run.rs), or as hers in another app
//! (core_hers.rs); anything else is the brain's turn, with the same words. A line read while the
//! person still said it (ADR 0800, core_foresee.rs) is not asked again: its decision is taken, or
//! waited for within the deadline. The desk's log keeps why, never the line.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use desk_bridge::{BrainDesk, BrainName, LogLevel};
use desk_intent::{
    Asked, Catalogue, Decide, Decision, Facts, Hint, Own, Reason, Thresholds, UNSERVED, Way,
    ask_within, hint, questions, read, rules,
};
use desk_spoken::Context;
use serde_json::{Map, Value, json};

use crate::account::{Problem, State};
use crate::core_doing::{Doing, Went};
use crate::core_foresee::{Foresight, Taken};
use crate::core_press::Presses;
use crate::core_quick_open::Openable;
use crate::core_weather::Told;
use crate::core_wish::Wish;
use crate::decision_times::LastCall;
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

/// A line of the person's, and the desk as they saw it with it.
type Offer = (String, Option<BrainDesk>);

#[derive(Default)]
pub(crate) struct Quick {
    /// The person's lines brain.say offered their turns, not yet taken.
    offered: Mutex<Vec<Offer>>,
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
    ours: OnceLock<Vec<Own>>,
    thresholds: OnceLock<Thresholds>,
    /// What the decision model said of each turn's line that it picked nothing for (ADR 0730).
    hints: Mutex<HashMap<String, Hint>>,
    /// What it said of lines while the person still said them (ADR 0800).
    pub(crate) foresight: Foresight,
    pub(crate) last_call: LastCall,
    /// What a line's own press left for the rest of its turn (ADR 0977).
    pub(crate) presses: Presses,
    /// The weather she told last (ADR 1002).
    pub(crate) weather: Told,
}

impl Quick {
    /// brain.say hands `line`, said with `desk`, to a turn that may take it.
    pub(crate) fn offer(&self, line: &str, desk: Option<BrainDesk>) {
        self.lock().push((line.to_owned(), desk));
    }

    /// The offer of `line`, taken.
    fn take(&self, line: &str) -> Option<Offer> {
        let mut offered = self.lock();
        let at = offered.iter().position(|(offer, _)| offer == line)?;
        Some(offered.remove(at))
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
        self.presses.forget(turn);
        self.hints
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(turn);
    }

    fn keep(&self, turn: &str, hint: Hint) {
        let mut hints = self.hints.lock().unwrap_or_else(|e| e.into_inner());
        hints.insert(turn.to_owned(), hint);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<Offer>> {
        self.offered.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(crate) fn catalogue(&self) -> &Catalogue {
        self.catalogue.get_or_init(Catalogue::builtin)
    }

    /// What the desk does with its own windows where a line asks for `act` (ADR 0999).
    pub(crate) fn own(&self, act: &str) -> Option<&Own> {
        let mut ours = self.ours.get_or_init(Own::builtin).iter();
        ours.find(|own| own.is_for(act))
    }

    fn thresholds(&self) -> &Thresholds {
        match &self.given {
            Some((_, given)) => given,
            None => self.thresholds.get_or_init(Thresholds::builtin),
        }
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
    /// turn is over, `false` when the brain hears the line. A spoken line with a word the
    /// recogniser was unsure of runs nothing first (ADR 0876).
    pub(crate) fn quick_line(&self, turn: &str, line: &str) -> bool {
        let Some((_, desk)) = self.quick.take(line) else {
            return false;
        };
        if self.heard_unsure(turn, line) {
            return false;
        }
        if self.memory_line(turn, line) {
            return true;
        }
        let lang = self.line_language(line);
        let mut doing = Doing::new(self, turn, line);
        let went = match self.shortcut_pick(line, lang) {
            Some(pick) => self.run_pick(&mut doing, &pick, lang),
            None => self.in_its_words(&mut doing, (line, lang), desk.as_ref()),
        };
        let went = doing.ends(went);
        if let Err(reason) = &went {
            self.quick_log(turn, reason);
        }
        went.is_ok()
    }

    /// What `line`, said with `desk`, asks for by what it says, done: one thing or several (ADR 0992), or
    /// what the decision model picks. Or why it is the brain's.
    fn in_its_words(
        &self,
        doing: &mut Doing<'_>,
        (line, lang): (&str, &str),
        desk: Option<&BrainDesk>,
    ) -> Result<Went, Reason> {
        let windows = self.windows_seen(desk);
        let mut running = self.apps_called();
        if let Some(windows) = &windows {
            running.retain(|app| !windows.go_by_its(app));
        }
        let context = Context {
            apps: running,
            ..Context::default()
        };
        let (context, apps) = (&context, &Openable::new(self, &context.apps, windows));
        if let Some(wish) = self.wish(line, self.spoken_language(), context, apps) {
            if matches!(&wish, Wish::Page(page) if page.words.is_some())
                && self.searches_a_wish(line, context, apps)
            {
                return Err(Reason::Ambiguous);
            }
            return self.do_wish(doing, line, &wish, apps);
        }
        match self.wishes(line, context, apps) {
            Some(wishes) => self.do_all(doing, line, &wishes, apps),
            None => self.ask_or_press(doing, (line, lang), context, apps),
        }
    }

    /// Step two, and whom step three asks: why the decision model is not asked about `line` in
    /// `lang`, or its client.
    pub(crate) fn quick_asker(&self, line: &str, lang: &str) -> Result<Arc<dyn Decide>, Reason> {
        let decide = self.asker(line)?;
        match self.quick.thresholds().of(lang) {
            Some(_) => Ok(decide),
            None => Err(Reason::Unscored),
        }
    }

    /// The decision model's client, or why it is not asked about `line` now, whatever the question.
    pub(crate) fn asker(&self, line: &str) -> Result<Arc<dyn Decide>, Reason> {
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
        self.decide().ok_or(Reason::NoClient)
    }

    /// The decision model's client, where it would be asked about a line in some language now, or
    /// about a control for a step in one.
    pub(crate) fn asker_of_any(&self) -> Option<Arc<dyn Decide>> {
        let scored = self.quick.thresholds().any() || self.chooses_controls();
        self.asker("").ok().filter(|_| scored)
    }

    /// Steps two and three, `apps` being those the line may call by name.
    pub(crate) fn decided(&self, turn: &str, line: &str, lang: &str, apps: &Openable<'_>) -> Way {
        let decide = match self.quick_asker(line, lang) {
            Ok(decide) => decide,
            Err(reason) => return Way::Brain(reason),
        };
        let (catalogue, thresholds) = (self.quick.catalogue(), self.quick.thresholds());
        let start = Instant::now();
        // Read while the person said it (ADR 0800): that answer, with what its question told of.
        let (decision, there, took) = match self.quick.foresight.take(line, start + DEADLINE) {
            Taken::Came(answer) => {
                let (decision, there) = *answer;
                let waited = start.elapsed();
                self.foreseen_log(turn, waited);
                (decision, there, waited)
            }
            Taken::Late => return Way::Brain(Reason::Late),
            // Waited for only until the deadline; the call goes on so its connection stays warm.
            Taken::Not => {
                let there = apps.there(line, lang);
                let start = Instant::now();
                match ask_within(&decide, questions(catalogue, line, &there), DEADLINE) {
                    Asked::Came(Ok(decision)) => (decision, there, start.elapsed()),
                    Asked::Came(Err(_)) => return Way::Brain(Reason::Failed),
                    Asked::Late => return Way::Brain(Reason::Late),
                }
            }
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
            (line, lang),
            &there,
            took,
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
        let client = match &self.quick.given {
            Some((decide, _)) => Arc::clone(decide),
            None => self.studio.platform(self.account.as_ref())? as Arc<dyn Decide>,
        };
        Some(self.timed(client))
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
