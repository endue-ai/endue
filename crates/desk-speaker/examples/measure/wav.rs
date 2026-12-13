//! 16-bit PCM WAV files as 16 kHz mono, for the measurement and the model's tests.

#![allow(
    clippy::unwrap_used,
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation
)]

use std::fs;
use std::path::Path;

use desk_speaker::RATE;

/// A 16-bit PCM WAV as 16 kHz mono.
pub fn read(path: &Path) -> Vec<i16> {
    let bytes = fs::read(path).unwrap();
    let (mut at, mut rate, mut channels, mut data) = (12, 0u32, 1usize, &bytes[..0]);
    while at + 8 <= bytes.len() {
        let id = &bytes[at..at + 4];
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
        let body = &bytes[at + 8..(at + 8 + size).min(bytes.len())];
        if id == b"fmt " {
            channels = usize::from(u16::from_le_bytes([body[2], body[3]]));
            rate = u32::from_le_bytes(body[4..8].try_into().unwrap());
            assert_eq!(
                u16::from_le_bytes([body[14], body[15]]),
                16,
                "{}",
                path.display()
            );
        } else if id == b"data" {
            data = body;
        }
        at += 8 + size + size % 2;
    }
    let mono: Vec<f32> = data
        .chunks_exact(2 * channels)
        .map(|frame| {
            let sum: f32 = frame
                .as_chunks::<2>()
                .0
                .iter()
                .map(|s| f32::from(i16::from_le_bytes(*s)))
                .sum();
            sum / channels as f32
        })
        .collect();
    let ratio = rate as f32 / RATE as f32;
    let out = (mono.len() as f32 / ratio) as usize;
    (0..out)
        .map(|i| {
            let x = i as f32 * ratio;
            let (j, frac) = (x as usize, x.fract());
            let (a, b) = (mono[j], *mono.get(j + 1).unwrap_or(&mono[j]));
            (a + (b - a) * frac) as i16
        })
        .collect()
}
