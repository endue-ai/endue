//! A room for the echo and cut-in tests (ADR 0610): her recorded voice played by the core through a
//! fake output, heard back through a fixed decaying echo with the person, music or a TV around it,
//! and pushed into the fake microphone one 20 ms frame at a time, each frame waited for, so the
//! canceller's far end and the microphone stay in step as they do on a computer.

#![allow(dead_code)]

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use base64::Engine as _;
use desk_core::{Core, Delivery};
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::audio::fake_room::Room;
use serde_json::{Value, json};

pub const MIC: &str = "fake:mic";
pub const RATE: usize = 16_000;
pub const FRAME: usize = RATE / 50;
const RECORDINGS: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../apps/onboarding/ui/recordings"
);
const VOICES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../desk-sys/tests/fixtures/wake"
);

pub fn fake_mic() -> FakeInput {
    FakeInput::new().with_devices(vec![InputDevice {
        id: MIC.to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: RATE as u32,
        channels: 1,
    }])
}

/// A mono WAV's rate and samples, LINEAR16 (format 1) or μ-law (format 7).
pub fn wav(path: &str) -> (u32, Vec<i16>) {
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

/// One of her onboarding recordings: its rate and samples.
pub fn her(line: &str) -> (u32, Vec<i16>) {
    wav(&format!("{RECORDINGS}/{line}.wav"))
}

/// A 16 kHz voice of the wake fixtures, -1.0..=1.0, scaled by `gain`.
pub fn voice(name: &str, gain: f32) -> Vec<f32> {
    let (rate, samples) = wav(&format!("{VOICES}/{name}.wav"));
    assert_eq!(rate as usize, RATE);
    samples
        .iter()
        .map(|&s| f32::from(s) / 32768.0 * gain)
        .collect()
}

pub fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|x| x * x).sum::<f32>() / samples.len().max(1) as f32).sqrt()
}

pub fn db(value: f32) -> f32 {
    20.0 * value.max(1e-9).log10()
}

/// A small deterministic noise source.
pub struct Noise(pub u32);

impl Noise {
    pub fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// A room: the direct sound after `delay_ms`, then echoes decaying over 100 ms, about 6 dB under it.
fn room(delay_ms: usize, gain: f32, seed: u32) -> Room {
    let mut noise = Noise(seed);
    let delay = delay_ms * RATE / 1000;
    let mut echoes = vec![(delay, gain)];
    for k in 1..RATE / 10 {
        let decay = (-(k as f32) / (RATE as f32 / 40.0)).exp();
        echoes.push((delay + k, gain * 0.06 * noise.next() * decay));
    }
    Room::new(echoes)
}

/// Chords with a slow swell and a soft beat, about -45 dBFS: music playing in the room.
pub fn music(len: usize) -> Vec<f32> {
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

/// A recorded voice across the room, about -45 dBFS (20 dB under the person), that the desk did
/// not play: a TV.
pub fn far_tv(len: usize) -> Vec<f32> {
    let (_, tv) = her("en-say-work");
    let tv: Vec<f32> = tv
        .iter()
        .step_by(3)
        .flat_map(|&s| [f32::from(s) / 32768.0; 2])
        .collect();
    let mut far = room(25, 0.035, 3);
    far.hear(&tv).into_iter().cycle().take(len).collect()
}

/// The core's side of the room: its microphone, its output and its deliveries.
pub struct Scene {
    pub core: Arc<Core>,
    pub input: Arc<FakeInput>,
    pub output: Arc<FakeOutput>,
    pub deliveries: Receiver<Delivery>,
    room: Room,
    noise: Noise,
    /// Every event delivered while the scene ran, in order, as JSON.
    pub seen: Vec<Value>,
}

/// What one frame did: its microphone, the frame the caller got (cleaned), and what the output
/// played for it.
pub struct Step {
    pub mic: Vec<f32>,
    pub frame: Vec<i16>,
    pub played: Vec<f32>,
}

impl Scene {
    pub fn new(
        core: Core,
        input: Arc<FakeInput>,
        output: Arc<FakeOutput>,
        delay_ms: usize,
    ) -> Self {
        let deliveries = core.events().subscribe_addressed();
        Self {
            core: Arc::new(core),
            input,
            output,
            deliveries,
            room: room(delay_ms, 0.6, 7),
            noise: Noise(99),
            seen: Vec::new(),
        }
    }

    /// The runtime plays one of her recorded lines through the core, as one piece.
    pub fn say(&self, line: &str, id: &str, text: Option<&str>) {
        let (rate, samples) = her(line);
        let pcm: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        let mut params = json!({
            "line": id,
            "pcm": base64::engine::general_purpose::STANDARD.encode(pcm),
            "sampleRate": rate,
            "last": true,
        });
        if let Some(text) = text {
            params["text"] = json!(text);
        }
        play(&self.core, params).unwrap();
    }

    /// One 20 ms frame: what the output plays, through the room, with `other` around it, into the
    /// microphone; waits for `capture`'s frame and keeps every event on the way.
    pub fn step(&mut self, capture: &str, around: &[f32]) -> Step {
        let played = self.output.advance(FRAME);
        let mic: Vec<f32> = self
            .room
            .hear(&played)
            .iter()
            .zip(around.iter().chain(std::iter::repeat(&0.0)))
            .map(|(x, o)| x + o + self.noise.next() * 3e-4)
            .collect();
        self.input.push(MIC, &mic);
        loop {
            let delivery = self
                .deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("no audio.frame within 10 s");
            let event = serde_json::to_value(delivery.event).unwrap();
            let frame = event["event"] == "audio.frame" && event["data"]["captureId"] == capture;
            let pcm = frame.then(|| event["data"]["pcm"].as_str().unwrap().to_owned());
            self.seen.push(event);
            if let Some(pcm) = pcm {
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(pcm)
                    .unwrap();
                let frame = bytes
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|&b| i16::from_le_bytes(b))
                    .collect();
                return Step { mic, frame, played };
            }
        }
    }

    /// Run `frames` frames with `around` (from its sample `from`) in the room.
    pub fn run(&mut self, capture: &str, frames: usize, around: &[f32], from: usize) -> Vec<Step> {
        (0..frames)
            .map(|k| {
                let at = (from + k * FRAME).min(around.len());
                self.step(capture, &around[at..])
            })
            .collect()
    }

    /// Wait until the speaker's own thread has reported `count` audio.played events, keeping them.
    pub fn played(&mut self, count: usize) -> Vec<Value> {
        let mut found: Vec<Value> = self
            .seen
            .iter()
            .filter(|e| e["event"] == "audio.played")
            .cloned()
            .collect();
        while found.len() < count {
            let delivery = self
                .deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("no audio.played within 10 s");
            let event = serde_json::to_value(delivery.event).unwrap();
            if event["event"] == "audio.played" {
                found.push(event.clone());
            }
            self.seen.push(event);
        }
        found
    }

    /// Every audio.played seen so far, without waiting.
    pub fn played_now(&mut self) -> Vec<Value> {
        while let Ok(delivery) = self.deliveries.try_recv() {
            self.seen
                .push(serde_json::to_value(delivery.event).unwrap());
        }
        self.seen
            .iter()
            .filter(|e| e["event"] == "audio.played")
            .cloned()
            .collect()
    }
}

pub fn play(core: &Core, params: Value) -> Result<Value, desk_bridge::BridgeError> {
    super::support::call(core, "desk", "audio.play", params)
}

/// Coughs near the microphone (ADR 0886): bursts of rough noise, 250 ms each, loud as a near voice,
/// every 700 ms from `from` on.
pub fn coughs(len: usize, from: usize) -> Vec<f32> {
    let mut noise = Noise(31);
    let (burst, every) = (RATE / 4, RATE * 7 / 10);
    (0..len)
        .map(|i| {
            let n = noise.next();
            if i < from {
                return 0.0;
            }
            let at = (i - from) % every;
            if at >= burst {
                return 0.0;
            }
            let t = at as f32 / RATE as f32;
            let envelope = (t / 0.015).min(1.0) * (-t / 0.08).exp();
            0.5 * n * envelope
        })
        .collect()
}

/// Keys typed near the microphone: a click of a few milliseconds every 90 to 210 ms, from `from` on.
pub fn keys(len: usize, from: usize) -> Vec<f32> {
    let mut noise = Noise(57);
    let mut out = vec![0.0; len];
    let mut at = from;
    while at < len {
        for k in 0..RATE / 125 {
            if at + k < len {
                let decay = (-(k as f32) / (RATE as f32 / 1500.0)).exp();
                out[at + k] = 0.4 * noise.next() * decay;
            }
        }
        at += RATE * 9 / 100 + ((noise.next() + 1.0) * RATE as f32 * 0.06) as usize;
    }
    out
}

/// `ms` of a voice of the wake fixtures from where it first speaks near, after `from` samples of
/// quiet: a short sound such as "응".
pub fn short_voice(name: &str, gain: f32, ms: usize, from: usize) -> Vec<f32> {
    let said = voice(name, gain);
    let start = said
        .chunks(FRAME)
        .position(|frame| db(rms(frame)) > -35.0)
        .unwrap_or(0)
        * FRAME;
    let mut out = vec![0.0; from];
    out.extend(&said[start..(start + ms * RATE / 1000).min(said.len())]);
    out
}
