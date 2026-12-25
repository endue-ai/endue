use std::sync::atomic::{AtomicUsize, Ordering};

use super::*;
use crate::core_audio::SpeakerError;

/// A model whose every print is `print`, by `version`; each run counted. Under `least_ms` of
/// samples it is short.
struct Fixed {
    version: &'static str,
    print: Mutex<Vec<f32>>,
    runs: AtomicUsize,
}

impl SpeakerModel for Fixed {
    fn print(&self, pcm: &[i16], least_ms: usize) -> Result<(String, Vec<f32>), SpeakerError> {
        self.runs.fetch_add(1, Ordering::SeqCst);
        if pcm.len() < least_ms * 16 {
            return Err(SpeakerError::Short);
        }
        Ok((self.version.to_owned(), lock(&self.print).clone()))
    }

    fn threshold(&self) -> f32 {
        0.4
    }
}

fn model(version: &'static str, print: [f32; 2]) -> Arc<Fixed> {
    Arc::new(Fixed {
        version,
        print: Mutex::new(print.to_vec()),
        runs: AtomicUsize::new(0),
    })
}

/// The person's voice is [1, 0].
fn check(model: &Arc<Fixed>) -> CutVoice {
    let model: Arc<dyn SpeakerModel> = model.clone();
    CutVoice::new(model, "v1".to_owned(), vec![1.0, 0.0], None)
}

const SECOND: usize = 16_000;

#[test]
fn a_voice_well_under_the_threshold_is_anothers() {
    for (score, other) in [
        (0.0, true),
        (0.24, true),
        (0.26, false),
        (0.4, false),
        (0.9, false),
    ] {
        let m = model("v1", [score, (1.0f32 - score * score).sqrt()]);
        assert_eq!(
            check(&m).other(&[1; SECOND], SECOND),
            other,
            "score {score}"
        );
    }
}

#[test]
fn a_check_that_cannot_tell_leaves_the_cut() {
    // Under a second of speech.
    let m = model("v1", [0.0, 1.0]);
    assert!(!check(&m).other(&[1; SECOND - 1], SECOND - 1));
    // A voice learned by another model.
    let m = model("v2", [0.0, 1.0]);
    assert!(!check(&m).other(&[1; SECOND], SECOND));
}

#[test]
fn anothers_voice_is_checked_again_as_more_of_it_is_heard() {
    let m = model("v1", [0.0, 1.0]);
    let cut = check(&m);
    assert!(cut.other(&[1; SECOND], SECOND));
    // Less than 300 ms more: the last verdict stands, without running the model.
    assert!(cut.other(&[1; SECOND + 16 * 299], SECOND + 16 * 299));
    assert_eq!(m.runs.load(Ordering::SeqCst), 1);
    // The person's voice, once more of it is heard, cuts her.
    *lock(&m.print) = vec![0.9, 0.436];
    assert!(!cut.other(&[1; SECOND + 16 * 300], SECOND + 16 * 300));
    assert_eq!(m.runs.load(Ordering::SeqCst), 2);
    // Past the kept second and a half, how much was heard in all still counts.
    *lock(&m.print) = vec![0.0, 1.0];
    let cut = check(&m);
    assert!(cut.other(&[1; 24_000], 40_000));
    assert!(cut.other(&[1; 24_000], 40_000 + 16 * 299));
    assert_eq!(m.runs.load(Ordering::SeqCst), 3);
    assert!(cut.other(&[1; 24_000], 40_000 + 16 * 300));
    assert_eq!(m.runs.load(Ordering::SeqCst), 4);
    // A new near voice, shorter than the last, is checked anew.
    assert!(cut.other(&[1; SECOND], SECOND));
    assert_eq!(m.runs.load(Ordering::SeqCst), 5);
}
