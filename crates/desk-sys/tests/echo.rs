//! Her voice taken out of the microphone, over recorded speech (ADR 0610). Her voice is the
//! onboarding recordings, played through the speaker into a fake output; the room is a fixed decaying
//! echo with 40, 150 or 300 ms of delay; the person is the synthesized voices of the wake fixtures;
//! music is synthesized chords with a soft beat, playing in the room; a TV is a recorded voice across the room, 20 dB down
//! and reverberant, that the desk did not play. Every frame goes through the canceller and the gate
//! as a capture's 20 ms frames would.

use std::sync::Arc;

use desk_sys::audio::echo::Canceller;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::audio::gate::Gate;
use desk_sys::audio::level;
use desk_sys::audio::speaker::Speaker;

const RATE: usize = 16_000;
const FRAME: usize = RATE / 50;
const RECORDINGS: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../apps/onboarding/ui/recordings"
);
const VOICES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/wake");

/// A mono WAV's rate and samples, LINEAR16 (format 1) or μ-law (format 7).
fn wav(path: &str) -> (u32, Vec<i16>) {
    let bytes = std::fs::read(path).unwrap_or_else(|e| panic!("{path}: {e}"));
    let (mut at, mut format, mut rate) = (12, 0, 0);
    while at + 8 <= bytes.len() {
        let len = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
        let body = &bytes[at + 8..(at + 8 + len).min(bytes.len())];
        match &bytes[at..at + 4] {
            b"fmt " => {
                format = u16::from_le_bytes([body[0], body[1]]);
                rate = u32::from_le_bytes(body[4..8].try_into().unwrap());
            }
            b"data" if format == 7 => return (rate, body.iter().map(|&b| mulaw(b)).collect()),
            b"data" => {
                let samples = body
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|&s| i16::from_le_bytes(s));
                return (rate, samples.collect());
            }
            _ => {}
        }
        at += 8 + len + (len & 1);
    }
    panic!("{path}: no data chunk");
}

fn mulaw(byte: u8) -> i16 {
    let b = !byte;
    let magnitude = ((i32::from(b & 0x0f) << 3) + 0x84) << ((b >> 4) & 7);
    let sample = magnitude - 0x84;
    (if b & 0x80 != 0 { -sample } else { sample }) as i16
}

/// A 16 kHz voice from the wake fixtures, in -1.0..=1.0, scaled by `gain`.
fn voice(name: &str, gain: f32) -> Vec<f32> {
    let (rate, samples) = wav(&format!("{VOICES}/{name}.wav"));
    assert_eq!(rate as usize, RATE);
    samples
        .iter()
        .map(|&s| f32::from(s) / 32768.0 * gain)
        .collect()
}

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|x| x * x).sum::<f32>() / samples.len().max(1) as f32).sqrt()
}

fn db(value: f32) -> f32 {
    20.0 * value.max(1e-9).log10()
}

/// A small deterministic noise source.
struct Noise(u32);

impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// A room: the direct sound after `delay_ms`, then echoes decaying over 100 ms, about 6 dB under it.
struct Room {
    /// (samples ago, gain) of every tap.
    taps: Vec<(usize, f32)>,
    history: Vec<f32>,
    at: usize,
}

impl Room {
    fn new(delay_ms: usize, gain: f32, seed: u32) -> Self {
        let mut noise = Noise(seed);
        let delay = delay_ms * RATE / 1000;
        let tail = RATE / 10;
        let mut taps = vec![(delay, gain)];
        for k in 1..tail {
            let decay = (-(k as f32) / (RATE as f32 / 40.0)).exp();
            taps.push((delay + k, gain * 0.06 * noise.next() * decay));
        }
        let history = vec![0.0; delay + tail];
        Self {
            taps,
            history,
            at: 0,
        }
    }

    /// What the microphone hears of `played`, one sample at a time.
    fn hear(&mut self, played: &[f32]) -> Vec<f32> {
        let len = self.history.len();
        played
            .iter()
            .map(|&x| {
                self.at = (self.at + 1) % len;
                self.history[self.at] = x;
                let at = self.at + len;
                self.taps
                    .iter()
                    .map(|&(ago, gain)| gain * self.history[(at - ago) % len])
                    .sum()
            })
            .collect()
    }
}

/// Chords with a slow swell and a soft beat, about -45 dBFS: music playing in the room, as loud as
/// the far TV. Music played near the microphone can open the gate; then only the words keep her
/// talking (no cut-in in them).
fn music(len: usize) -> Vec<f32> {
    (0..len)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let chord: f32 = [220.0f32, 277.2, 329.6]
                .iter()
                .map(|f| (std::f32::consts::TAU * f * t).sin())
                .sum();
            let beat = (-(t % 0.5) * 30.0).exp() * (std::f32::consts::TAU * 80.0 * t).sin();
            0.0045 * chord * (1.0 + 0.2 * (t * 0.7).sin()) + 0.003 * beat
        })
        .collect()
}

/// One run: her recorded line through the speaker and the room, plus `other` sound in the room.
/// With `before`, the canceller first heard her say that line in a quiet room, as the desk's one
/// canceller has by her second line; only `line` is measured, with a fresh gate, as a new capture.
struct Run {
    mic: Vec<f32>,
    clean: Vec<f32>,
    gate: Vec<bool>,
}

fn run(before: Option<&str>, line: &str, delay_ms: usize, other: &[f32]) -> Run {
    let output = Arc::new(FakeOutput::new());
    let speaker = Speaker::new(output.clone(), Box::new(|_, _| {}));
    let mut canceller = Canceller::new(speaker.reference(), RATE as u32).unwrap();
    let mut room = Room::new(delay_ms, 0.6, 7);
    let mut noise = Noise(99);
    let mut runs = before.into_iter().map(|b| (b, true)).chain([(line, false)]);
    let mut kept = None;
    for (said, warming) in runs.by_ref() {
        let (rate, her) = wav(&format!("{RECORDINGS}/{said}.wav"));
        speaker.play(said, &her, rate, true).unwrap();
        let frames = her.len() * RATE / rate as usize / FRAME + 25;
        let (mut mic, mut clean, mut gate) = (Vec::new(), Vec::new(), Vec::new());
        let mut near = Gate::new();
        for k in 0..frames {
            let played = output.advance(FRAME);
            let around = |i: usize| {
                if warming {
                    0.0
                } else {
                    other.get(k * FRAME + i).copied().unwrap_or(0.0)
                }
            };
            let heard: Vec<f32> = room
                .hear(&played)
                .iter()
                .enumerate()
                .map(|(i, x)| x + around(i) + noise.next() * 3e-4)
                .collect();
            let mut frame: Vec<i16> = heard
                .iter()
                .map(|x| (x * 32768.0).clamp(-32768.0, 32767.0) as i16)
                .collect();
            canceller.process(&mut frame);
            gate.push(near.push(level(&frame).rms_db));
            mic.extend(heard);
            clean.extend(frame.iter().map(|&s| f32::from(s) / 32768.0));
        }
        kept = Some(Run { mic, clean, gate });
    }
    kept.unwrap()
}

const WARM: usize = RATE / 2;

#[test]
fn her_recorded_voice_is_taken_out_of_the_microphone() {
    for line in ["en-fail-pendingApproval", "ko-fail-pendingApproval"] {
        for delay in [40, 150, 300] {
            let run = run(None, line, delay, &[]);
            let (mic, clean) = (db(rms(&run.mic[WARM..])), db(rms(&run.clean[WARM..])));
            assert!(
                mic - clean >= 25.0,
                "{line} at {delay} ms: {mic:.1} dB in, {clean:.1} dB left"
            );
        }
    }
}

#[test]
fn a_person_over_her_voice_is_kept() {
    for (line, person) in [
        ("en-fail-pendingApproval", "en-speech"),
        ("ko-fail-pendingApproval", "ko-speech"),
    ] {
        let start = 2 * RATE;
        let speech = voice(person, 0.5);
        let mut other = vec![0.0; start];
        other.extend(&speech);
        let run = run(Some("ko-say-tour"), line, 150, &other);
        let end = (start + speech.len()).min(run.clean.len());
        let (theirs, kept) = (db(rms(&other[start..end])), db(rms(&run.clean[start..end])));
        assert!(
            (kept - theirs).abs() <= 8.0,
            "{person}: {theirs:.1} dB said, {kept:.1} dB kept"
        );
        let first = (start..end)
            .step_by(FRAME)
            .find(|&i| db(rms(&other[i..i + FRAME])) > -40.0)
            .unwrap();
        let opened = (first / FRAME..run.gate.len())
            .find(|&k| run.gate[k])
            .expect("the gate never opened");
        let late = (opened * FRAME - first) * 1000 / RATE;
        assert!(
            late <= 300,
            "{person}: the gate opened {late} ms after their first word"
        );
    }
}

#[test]
fn her_voice_music_and_a_far_tv_keep_the_gate_shut() {
    let line = "ko-fail-pendingApproval";
    let len = 10 * RATE;
    let (tv_rate, tv) = wav(&format!("{RECORDINGS}/en-say-work.wav"));
    assert_eq!(tv_rate, 24_000);
    let tv: Vec<f32> = tv
        .iter()
        .step_by(3)
        .flat_map(|&s| [f32::from(s) / 32768.0; 2])
        .collect();
    // About -45 dBFS: 20 dB under the person, who reads about -25.
    let mut far = Room::new(25, 0.035, 3);
    let mut tv_room: Vec<f32> = far.hear(&tv);
    tv_room = tv_room.iter().cycle().take(len).copied().collect();
    for (what, other) in [
        ("her line alone", vec![]),
        ("music", music(len)),
        ("a far TV", tv_room),
    ] {
        let run = run(Some("en-say-work"), line, 150, &other);
        let open = run.gate.iter().skip(WARM / FRAME).filter(|&&g| g).count();
        assert_eq!(open, 0, "{what} opened the gate for {open} frames");
    }
}
