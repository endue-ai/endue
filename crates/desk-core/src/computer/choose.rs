//! computer.choose (ADR 0976): which control of a window a step of Eris's means, where none is called
//! just that. The computer app's tools ask, with the window's controls; endue AI's decision model picks
//! one (`which_control`, ADR 0971), and only a pick as sure as the scored threshold goes back. Where the
//! controls are more than one question takes and no pick is, it is asked once more among the likeliest
//! (ADR 1007). Asked for Eris on endue AI's own brain alone, which is told of the same window in its
//! turn: another agent's screen, or another brain's, is not sent there (ADR 0805). The desk's log keeps
//! how many controls there were, how sure the model was each time and how long it took, never the step or
//! a control's name.

use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use desk_bridge::{
    ComputerChooseParams, ComputerChooseResult, ComputerChooseWhy as Why, ErrorCode, LogLevel,
    Permission,
};
use desk_intent::{
    Asked, ControlThresholds, Decide, Decision, DecisionRequest, Scored, ask_within,
    picked_control, which_control, which_control_again,
};
use serde_json::{Map, json};

use super::only::PAGE;
use crate::handler::{Answer, Core, error, json as answer};
use crate::perm::Target;

/// Whose steps are asked about.
const ERIS: &str = "agent:eris";
/// How long a step waits for the pick, asked about once or twice: her brain takes over four seconds for
/// the same, so a call that has to open its connection first is still worth waiting for.
const WAIT: Duration = Duration::from_millis(1_500);

/// The thresholds a pick is held to, by the question and the language (`control-thresholds.json`).
#[derive(Default)]
pub(crate) struct Choosing {
    given: Option<ControlThresholds>,
    scored: OnceLock<ControlThresholds>,
}

impl Choosing {
    fn thresholds(&self) -> &ControlThresholds {
        match &self.given {
            Some(given) => given,
            None => self.scored.get_or_init(ControlThresholds::builtin),
        }
    }
}

/// What the model made of a step: the control's place, or why there is none.
struct Chosen {
    at: Result<usize, Why>,
    /// How sure each of its answers was of the control it picked, if it picked one, as they came.
    sure: Vec<Option<f64>>,
}

impl Chosen {
    fn none(why: Why) -> Self {
        Self {
            at: Err(why),
            sure: Vec::new(),
        }
    }

    /// Take what `decision` picks of the `count` controls, where it is as sure as `scored` asks.
    fn hear(&mut self, decision: &Decision, count: usize, scored: &Scored) {
        let picked = picked_control(decision, count);
        let enough = scored.threshold_for(decision.model().unwrap_or_default());
        let sure = picked.filter(|picked| picked.sure >= enough);
        self.at = sure.map(|picked| picked.at).ok_or(Why::Unsure);
        self.sure.push(picked.map(|picked| picked.sure));
    }
}

impl Core {
    /// Hold the picks of controls to `thresholds`, not the committed ones. For tests, beside
    /// `with_decisions`, whose client is asked.
    pub fn with_control_thresholds(mut self, thresholds: impl Into<ControlThresholds>) -> Self {
        self.computer.choosing.given = Some(thresholds.into());
        self
    }

    /// Whether the decision model picks the controls of a step in some language.
    pub(crate) fn chooses_controls(&self) -> bool {
        self.computer.choosing.thresholds().any()
    }

    pub(crate) fn computer_choose(&self, caller: &str, params: ComputerChooseParams) -> Answer {
        if !self.trusted_builtin(caller, PAGE) {
            let page = "only the computer app asks which control a step means";
            return Err(error(ErrorCode::PermissionDenied, page.to_owned()));
        }
        let scope = Permission::ComputerSee(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        // A press that may go by a name alone asks nobody what its words mean (ADR 0977).
        let named = |turn: &String| self.quick.presses.by_name(turn);
        let hers =
            asker.filter(|asker| asker.agent == ERIS && !asker.turn.as_ref().is_some_and(named));
        if hers.is_none() || !self.facts().endue_brain {
            return answer(ComputerChooseResult {
                chosen: None,
                why: Some(Why::Off),
            });
        }
        let started = Instant::now();
        let around = params.around.as_deref().unwrap_or_default();
        let chosen = self.chosen(&params.step, around, &params.controls);
        self.chosen_log(&chosen, params.controls.len(), started.elapsed());
        answer(ComputerChooseResult {
            chosen: chosen.at.ok().and_then(|at| u64::try_from(at).ok()),
            why: chosen.at.err(),
        })
    }

    fn chosen(&self, step: &str, around: &str, controls: &[String]) -> Chosen {
        let (lang, count) = (self.line_language(step), controls.len());
        let thresholds = self.computer.choosing.thresholds();
        let Some(scored) = thresholds.first(lang, count) else {
            return Chosen::none(Why::Off);
        };
        let Ok(decide) = self.asker(step) else {
            return Chosen::none(Why::Off);
        };
        let until = Instant::now() + WAIT;
        let Some(first) = self.decision(&decide, which_control(step, around, controls), until)
        else {
            return Chosen::none(Why::Late);
        };
        let mut chosen = Chosen::none(Why::Unsure);
        chosen.hear(&first, count, scored);
        if chosen.at.is_err()
            && let Some(scored) = thresholds.again.of(lang)
            && let Some(request) = which_control_again(step, around, controls, &first)
        {
            match self.decision(&decide, request, until) {
                Some(second) => chosen.hear(&second, count, scored),
                None => chosen.at = Err(Why::Late),
            }
        }
        chosen
    }

    /// What the model decides about `request`; `None` where no decision came by `until`.
    fn decision(
        &self,
        decide: &Arc<dyn Decide>,
        request: DecisionRequest,
        until: Instant,
    ) -> Option<Decision> {
        let wait = until.saturating_duration_since(Instant::now());
        let Asked::Came(Ok(decision)) = ask_within(decide, request, wait) else {
            return None;
        };
        self.heard(&decision);
        decision.model().is_some().then_some(decision)
    }

    fn chosen_log(&self, chosen: &Chosen, controls: usize, took: Duration) {
        let mut fields = Map::new();
        fields.insert("controls".to_owned(), json!(controls));
        // How sure the last answer was; `before` it, the one about all the controls.
        let mut sure = chosen.sure.iter().rev();
        fields.insert("sure".to_owned(), json!(sure.next().copied().flatten()));
        if let Some(before) = sure.next() {
            fields.insert("before".to_owned(), json!(before));
        }
        let ms = u64::try_from(took.as_millis()).unwrap_or(u64::MAX);
        fields.insert("ms".to_owned(), json!(ms));
        let message = match chosen.at {
            Ok(_) => "the decision model chose a step's control".to_owned(),
            Err(why) => format!("no control was chosen for a step: {why:?}"),
        };
        self.append("brain", LogLevel::Debug, message, Some(fields));
    }
}
