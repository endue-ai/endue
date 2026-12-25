use super::*;

const FRAME: usize = 320;

/// A voice-like 20 ms frame: a 140 Hz buzz with two overtones, at 16 kHz.
fn voiced(k: usize, gain: f32) -> Vec<i16> {
    (0..FRAME)
        .map(|i| {
            let t = (k * FRAME + i) as f32 / 16_000.0;
            let tau = std::f32::consts::TAU * 140.0 * t;
            (gain * 8_000.0 * (tau.sin() + 0.5 * (2.0 * tau).sin() + 0.25 * (3.0 * tau).sin()))
                as i16
        })
        .collect()
}

fn noise(seed: &mut u32, gain: f32) -> Vec<i16> {
    (0..FRAME)
        .map(|_| {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 17;
            *seed ^= *seed << 5;
            ((*seed as f32 / u32::MAX as f32 * 2.0 - 1.0) * gain * 12_000.0) as i16
        })
        .collect()
}

/// Feed `frames` (frame, gate open, dB the canceller took out of it, at -30 dBFS after it); the
/// frame number each hold was told on.
fn run(hold: &mut Hold, frames: impl IntoIterator<Item = (Vec<i16>, bool, f32)>) -> Vec<usize> {
    frames
        .into_iter()
        .enumerate()
        .filter_map(|(k, (frame, open, taken))| {
            hold.frame(&frame, open, -30.0 + taken, -30.0).then_some(k)
        })
        .collect()
}

#[test]
fn a_voice_is_periodic_and_noise_and_silence_are_not() {
    assert!(periodicity(&[], &[]) == 0.0);
    let half = |frame: &[i16]| -> Vec<f32> {
        frame
            .chunks(2)
            .map(|p| (f32::from(p[0]) + f32::from(p[1])) / 2.0)
            .collect()
    };
    let buzz = periodicity(&half(&voiced(0, 1.0)), &half(&voiced(1, 1.0)));
    assert!(buzz > 0.9, "a buzz reads {buzz}");
    let mut seed = 7;
    let hiss = periodicity(&half(&noise(&mut seed, 1.0)), &half(&noise(&mut seed, 1.0)));
    assert!(hiss < VOICED, "noise reads {hiss}");
    assert_eq!(periodicity(&[0.0; 160], &[0.0; 160]), 0.0);
}

#[test]
fn a_voice_holds_after_400_ms_and_once_settled_not_again_until_a_new_run() {
    let mut hold = Hold::default();
    let held = run(&mut hold, (0..40).map(|k| (voiced(k, 1.0), true, 3.0)));
    // The first voiced frame has no frame before it to read: the run begins on the second, and
    // holds once more than 400 ms lie between its first and latest voiced frames.
    assert_eq!(held.first(), Some(&21), "{held:?}");
    assert_eq!(
        held.len(),
        19,
        "every voiced frame after, until it is settled"
    );
    hold.settle();
    assert!(run(&mut hold, (40..60).map(|k| (voiced(k, 1.0), true, 3.0))).is_empty());
    // A pause longer than 100 ms ends the run: the next one holds again, its first frame read
    // with the quiet one before it.
    run(&mut hold, (0..6).map(|_| (vec![0; FRAME], false, 0.0)));
    let again = run(&mut hold, (60..90).map(|k| (voiced(k, 1.0), true, 3.0)));
    assert_eq!(again.first(), Some(&20));
}

#[test]
fn gaps_between_syllables_hold_one_run_and_a_short_sound_never_holds() {
    // 160 ms voiced, 80 ms not, repeated: one run, half of it voiced.
    let syllables = (0..40).map(|k| match k % 12 < 8 {
        true => (voiced(k, 1.0), true, 3.0),
        false => (vec![0; FRAME], true, 0.0),
    });
    let mut hold = Hold::default();
    assert!(!run(&mut hold, syllables).is_empty(), "syllables hold");
    // "응": 300 ms voiced, then quiet.
    let mut short = Hold::default();
    let sound = (0..40).map(|k| match k < 15 {
        true => (voiced(k, 1.0), true, 3.0),
        false => (vec![0; FRAME], false, 0.0),
    });
    assert!(run(&mut short, sound).is_empty());
}

#[test]
fn noise_a_closed_gate_and_what_the_canceller_took_most_of_never_hold() {
    let mut seed = 11;
    let mut hold = Hold::default();
    assert!(
        run(
            &mut hold,
            (0..60).map(|_| (noise(&mut seed, 1.0), true, 0.0))
        )
        .is_empty()
    );
    let mut far = Hold::default();
    assert!(run(&mut far, (0..60).map(|k| (voiced(k, 1.0), false, 0.0))).is_empty());
    let mut hers = Hold::default();
    assert!(run(&mut hers, (0..60).map(|k| (voiced(k, 0.1), true, 25.0))).is_empty());
}

#[test]
fn it_learns_what_the_canceller_takes_out_of_her_voice_alone() {
    // Her voice alone, the gate shut: the canceller takes 45 dB out of it.
    let mut hold = Hold::default();
    for _ in 0..100 {
        hold.frame(&vec![0; FRAME], false, -25.0, -70.0);
    }
    assert!((hold.taken - 45.0).abs() < 1.0, "learned {}", hold.taken);
    // The person over her: 20 dB taken out of the louder mix is the person's; 35 dB is hers.
    let over = |taken: f32| {
        let mut h = Hold {
            taken: hold.taken,
            ..Hold::default()
        };
        (0..40).any(|k| h.frame(&voiced(k, 1.0), true, -30.0 + taken, -30.0))
    };
    assert!(over(20.0), "the person's voice over hers holds");
    assert!(!over(35.0), "what is left of hers does not");
}
