//! The filterbank against Kaldi's own (kaldi-native-fbank 1.x with sherpa-onnx's speaker options:
//! no dither, `snip_edges = false`, 80 bands from 20 Hz to 7.6 kHz) on a chirp with a little
//! fixed noise, quantised to LINEAR16 as a capture is.

use desk_speaker::{BANDS, Fbank};

fn chirp() -> Vec<f32> {
    (0..8_000u32)
        .map(|i| {
            let t = f64::from(i) / 16_000.0;
            let x = 0.25 * (2.0 * std::f64::consts::PI * (200.0 * t + 1_500.0 * t * t)).sin()
                + 0.01 * (f64::from((i * 7_919) % 1_000) / 1_000.0 - 0.5);
            let s = (x * 32_767.0).round().clamp(-32_768.0, 32_767.0);
            #[allow(clippy::cast_possible_truncation)]
            let s = s as i16;
            f32::from(s) / 32_768.0
        })
        .collect()
}

/// Frames and bands (0, 5, 20, 40, 60, 79) as Kaldi computes them.
const KALDI: [(usize, [f32; 6]); 4] = [
    (0, [-4.5207, -0.6719, -4.0105, -5.5183, -3.5444, -5.3957]),
    (10, [-9.9414, -12.3158, -4.6286, -7.5506, -3.5426, -5.4685]),
    (25, [-11.3662, -14.6050, -9.7523, -7.8550, -3.5909, -5.3184]),
    (49, [-8.7145, -6.7644, -3.3424, 3.6557, -2.6729, -5.1096]),
];

#[test]
fn the_filterbank_matches_kaldi() {
    let frames = Fbank::new().frames(&chirp());
    assert_eq!(frames.len(), 50);
    assert_eq!(frames[0].len(), BANDS);
    for (frame, want) in KALDI {
        for (band, want) in [0, 5, 20, 40, 60, 79].into_iter().zip(want) {
            let got = frames[frame][band];
            assert!(
                (got - want).abs() < 1e-3,
                "frame {frame} band {band}: {got} against Kaldi's {want}"
            );
        }
    }
}

#[test]
fn nothing_in_is_no_frame_out() {
    assert!(Fbank::new().frames(&[]).is_empty());
}
