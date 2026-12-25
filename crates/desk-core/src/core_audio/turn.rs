//! When the person's line has ended, from how it was said (ADR 0880): audio.turn.check over the
//! injected line-end model (`Core::with_turn`: desk-turn's in the app, a fake in tests). It hears a
//! line, answers how likely it is complete, and keeps nothing.

use std::sync::Arc;

use desk_bridge::{AudioTurnCheckParams, AudioTurnCheckResult, BridgeError, ErrorCode};

use super::speaker::{samples, scope};
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

const REASON: &str = "hears when your line has ended";

/// What hears when a line has ended: a line-end model on this computer.
pub trait TurnModel: Send + Sync {
    /// How likely the line in `pcm` (16 kHz LINEAR16) is complete, from 0 to 1.
    fn ended(&self, pcm: &[i16]) -> Result<f32, TurnError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TurnError {
    /// No model on this computer.
    NoModel,
    /// The model would not load or run.
    Failed(String),
}

fn refused(e: TurnError) -> BridgeError {
    match e {
        TurnError::NoModel => error(
            ErrorCode::Unsupported,
            "the line-end model is not on this computer".to_owned(),
        ),
        TurnError::Failed(why) => error(ErrorCode::Internal, why),
    }
}

impl Core {
    /// What hears when a line has ended for audio.turn.check (ADR 0880); without one it is
    /// `unsupported`.
    pub fn with_turn(mut self, turn: Arc<dyn TurnModel>) -> Self {
        self.audio.turn = Some(turn);
        self
    }

    pub(crate) fn audio_turn_check(&self, caller: &str, params: AudioTurnCheckParams) -> Answer {
        self.check_or_ask(caller, &scope(), &Target::None, REASON)?;
        let model = self
            .audio
            .turn
            .clone()
            .ok_or_else(|| refused(TurnError::NoModel))?;
        let ended = model.ended(&samples(&params.pcm)?).map_err(refused)?;
        if !ended.is_finite() {
            return Err(refused(TurnError::Failed(
                "the line-end model answered no number".to_owned(),
            )));
        }
        json(AudioTurnCheckResult {
            ended: f64::from(ended.clamp(0.0, 1.0)),
        })
    }
}
