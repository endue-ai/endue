//! The model the person said yes to, as desk-core's speaker model for audio.speaker.* (feature
//! `core`, which desk-boot turns on).

use desk_core::{SpeakerError, SpeakerModel};

use crate::{Error, Installed, THRESHOLD};

fn refused(e: Error) -> SpeakerError {
    match e {
        Error::NoModel => SpeakerError::NoModel,
        Error::Short => SpeakerError::Short,
        Error::Model(why) => SpeakerError::Failed(why),
    }
}

impl SpeakerModel for Installed {
    fn print(&self, pcm: &[i16], least_ms: usize) -> Result<(String, Vec<f32>), SpeakerError> {
        let (version, speaker) = self.speaker().map_err(refused)?;
        Ok((version, speaker.print(pcm, least_ms).map_err(refused)?))
    }

    fn threshold(&self) -> f32 {
        THRESHOLD
    }
}
