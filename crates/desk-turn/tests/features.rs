//! The features match the ones the model was trained on: Hugging Face's
//! `WhisperFeatureExtractor(chunk_length=8)` with `do_normalize=True`, computed by transformers
//! 4.57.3 for the line below (a rising 220 Hz tone over a 1375 Hz one, 2.5 s, zeros before it).

use desk_turn::{FRAMES, MELS, Mel};

fn line() -> Vec<f32> {
    let n = 40_000u32;
    (0..n)
        .map(|i| {
            let t = f64::from(i) / 16_000.0;
            let tau = std::f64::consts::TAU;
            let x = 0.3 * (tau * 220.0 * t).sin() * f64::from(i) / f64::from(n)
                + 0.1 * (tau * 1375.0 * t).sin();
            // As the reference rounds it to LINEAR16, then reads it back.
            let pcm = (32_767.0 * x).round();
            #[expect(
                clippy::cast_possible_truncation,
                reason = "within LINEAR16 by construction"
            )]
            let pcm = pcm as i16;
            f32::from(pcm) / 32_768.0
        })
        .collect()
}

/// (band, frame, value) as transformers computed them.
const REFERENCE: [(usize, usize, f32); 16] = [
    (0, 0, -0.148_860),
    (0, 799, 1.037_099),
    (5, 600, 1.503_404),
    (10, 700, 0.548_238),
    (20, 799, 0.659_207),
    (40, 650, -0.002_330),
    (79, 799, -0.148_860),
    (3, 100, -0.148_860),
    (45, 750, -0.148_860),
    (12, 560, -0.148_860),
    (2, 620, 0.782_800),
    (8, 780, 1.022_146),
    (15, 700, 0.076_978),
    (25, 650, -0.073_255),
    (30, 790, 0.373_518),
    (60, 720, -0.148_860),
];

#[test]
fn the_features_are_whispers_as_the_model_was_trained_on() {
    let features = Mel::new().features(&line());
    assert_eq!(features.len(), MELS * FRAMES);
    for (band, frame, want) in REFERENCE {
        let got = features[band * FRAMES + frame];
        assert!(
            (got - want).abs() < 2e-4,
            "band {band} frame {frame}: {got} != {want}"
        );
    }
    let top = features.iter().copied().fold(f32::MIN, f32::max);
    let floor = features.iter().copied().fold(f32::MAX, f32::min);
    let mean = features.iter().sum::<f32>() / 64_000.0;
    assert!((top - 1.851_14).abs() < 2e-4, "{top}");
    assert!((floor + 0.148_860).abs() < 2e-4, "{floor}");
    assert!((mean + 0.047_622).abs() < 2e-4, "{mean}");
}

#[test]
fn a_line_past_eight_seconds_is_heard_by_its_last_eight_and_a_short_one_after_silence() {
    let mel = Mel::new();
    let tail = line();
    let mut long = vec![0.25f32; 200_000];
    long.extend_from_slice(&tail);
    assert_eq!(
        mel.features(&long),
        mel.features(&long[long.len() - 128_000..])
    );
    let mut padded = vec![0.0f32; 128_000 - tail.len()];
    padded.extend_from_slice(&tail);
    assert_eq!(mel.features(&tail), mel.features(&padded));
    let quiet = mel.features(&[]);
    assert!(
        quiet
            .iter()
            .all(|v| v.is_finite() && (v - quiet[0]).abs() < 1e-6)
    );
}
