//! The wake engine over recorded speech (ADR 0503): her name learned from three sayings of one voice
//! wakes on that voice's other sayings, in English ("hey eris") and Korean ("에리스"), and its
//! near-names and ordinary speech do not. The fixtures are synthesized voices, 16 kHz μ-law WAVs.

use desk_sys::ErrorCode;
use desk_sys::audio::wake::{Detector, THRESHOLD, Template};

const DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/wake");

/// The samples of a 16 kHz mono WAV, μ-law (format 7) or LINEAR16 (format 1).
fn wav(name: &str) -> Vec<i16> {
    let bytes = std::fs::read(format!("{DIR}/{name}.wav")).unwrap();
    let mut at = 12;
    let mut format = 0;
    while at + 8 <= bytes.len() {
        let id = &bytes[at..at + 4];
        let len = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
        let body = &bytes[at + 8..(at + 8 + len).min(bytes.len())];
        if id == b"fmt " {
            format = u16::from_le_bytes([body[0], body[1]]);
            assert_eq!(u32::from_le_bytes(body[4..8].try_into().unwrap()), 16_000);
        }
        if id == b"data" {
            return match format {
                7 => body.iter().map(|&b| mulaw(b)).collect(),
                1 => body
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|s| i16::from_le_bytes(*s))
                    .collect(),
                other => panic!("{name}: WAV format {other}"),
            };
        }
        at += 8 + len + (len & 1);
    }
    panic!("{name}: no data chunk");
}

/// G.711 μ-law to LINEAR16.
fn mulaw(byte: u8) -> i16 {
    let b = !byte;
    let exponent = (b >> 4) & 7;
    let magnitude = ((i32::from(b & 0x0f) << 3) + 0x84) << exponent;
    let sample = magnitude - 0x84;
    (if b & 0x80 != 0 { -sample } else { sample }) as i16
}

fn learned(lang: &str) -> Vec<Template> {
    (0..3)
        .map(|k| Template::learn(&wav(&format!("{lang}-learn-{k}"))).unwrap())
        .collect()
}

/// Whether the name is heard anywhere in `name`, fed as a capture's 20 ms frames.
fn wakes(templates: &[Template], name: &str) -> bool {
    let mut detector = Detector::new(templates.to_vec(), THRESHOLD).unwrap();
    let mut woke = false;
    for frame in wav(name).chunks(320) {
        woke |= detector.push(frame).is_some();
    }
    woke
}

#[test]
fn the_name_wakes_and_near_names_do_not() {
    for (lang, near) in [
        ("en", ["hey-iris", "harris", "paris"]),
        ("ko", ["airiseu", "erika", "geuriseu"]),
    ] {
        let templates = learned(lang);
        for k in 0..3 {
            let name = format!("{lang}-name-{k}");
            assert!(wakes(&templates, &name), "{name} did not wake her");
        }
        for word in near {
            let name = format!("{lang}-near-{word}");
            assert!(!wakes(&templates, &name), "{name} woke her");
        }
    }
}

#[test]
fn speech_without_the_name_does_not_wake() {
    for lang in ["en", "ko"] {
        let templates = learned(lang);
        for speech in ["en-speech", "ko-speech"] {
            assert!(!wakes(&templates, speech), "{speech} woke the {lang} name");
        }
    }
}

#[test]
fn learning_refuses_a_saying_without_speech() {
    let silence = vec![0i16; 16_000];
    assert_eq!(
        Template::learn(&silence).unwrap_err().code,
        ErrorCode::InvalidParams
    );
    // Six seconds of speech is no saying of a name.
    let long = wav("en-speech");
    assert_eq!(
        Template::learn(&long).unwrap_err().code,
        ErrorCode::InvalidParams
    );
}

#[test]
fn a_wake_says_when_and_how_sure() {
    let templates = learned("en");
    let mut detector = Detector::new(templates, THRESHOLD).unwrap();
    let samples = wav("en-name-0");
    let wake = samples
        .chunks(320)
        .find_map(|frame| detector.push(frame))
        .unwrap();
    assert!(wake.confidence > 0.5 && wake.confidence <= 1.0, "{wake:?}");
    assert!(wake.at_ms <= samples.len() as u64 / 16 + 20, "{wake:?}");
    assert!(Detector::new(Vec::new(), THRESHOLD).is_err());
}
