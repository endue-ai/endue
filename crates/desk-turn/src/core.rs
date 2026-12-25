//! The model on this computer, as desk-core's line-end model for audio.turn.check (feature
//! `core`, which desk-boot turns on).

use desk_core::{TurnError, TurnModel};

use crate::{Error, Installed};

impl TurnModel for Installed {
    fn ended(&self, pcm: &[i16]) -> Result<f32, TurnError> {
        let refused = |e: Error| match e {
            Error::NoModel | Error::NotPinned => TurnError::NoModel,
            Error::Model(why) => TurnError::Failed(why),
        };
        let (_, turn) = self.turn().map_err(refused)?;
        turn.ended(pcm).map_err(refused)
    }
}
