//! Where the person pointed as they began a line her echo-cancelled turn ear heard (ADR 0617, ADR
//! 0877): such an ear may open while she speaks, so it marks where the pointer is at the first words
//! it hears while no line of hers plays, and a line that says "this" points there, over a later hand
//! move. Words heard over her voice mark nothing. Without the desk's own output her voice cannot be
//! taken out, and the ear still marks at its first words.

mod common;
mod point_desk;
mod support;

use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;
use desk_sys::speech::fake::FakeRecogniser;
use point_desk::*;
use serde_json::json;
use support::call;

/// Frames of 20 ms at 16 kHz; the recogniser hears "이거" after the fifth.
const FRAME: usize = 320;
const WORDS: &[(usize, &str)] = &[(5, "이거")];

/// A desk whose recogniser hears `WORDS`, with her output when `voice`.
fn echo_desk(tag: &str, voice: bool) -> Desk {
    let speech = FakeRecogniser::new().with_script(WORDS);
    desk_with(tag, Arc::new(two_apps()), speech, voice)
}

impl Desk {
    /// Open her turn ear asking for her voice taken out; `echo`: whether it was.
    fn listen(&self, echo: bool) -> String {
        let params = json!({ "scope": { "permission": "audio:capture" }, "echo": true,
            "transcribe": { "lang": "ko" } });
        let started = call(&self.core, "desk", "audio.capture.start", params).unwrap();
        assert_eq!(started["echo"], echo, "{started}");
        started["captureId"].as_str().unwrap().to_owned()
    }

    /// Hear frames until the capture's words come.
    fn hear(&self, capture: &str) {
        for _ in 0..10 {
            self.input.push("fake:mic", &[0.0; FRAME]);
        }
        loop {
            let delivery = self
                .deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("the words within 10 s");
            let event = serde_json::to_value(delivery.event).unwrap();
            let data = &event["data"];
            if event["event"] == "audio.heard" && data["captureId"] == capture {
                assert_eq!(data["text"], "이거");
                return;
            }
        }
    }

    /// Her line of 3 s through the desk's output, which the test never plays out.
    fn her_line(&self) {
        let pcm: Vec<u8> = vec![0i16; 3 * 24_000]
            .iter()
            .flat_map(|s| s.to_le_bytes())
            .collect();
        let params = json!({ "line": "r1", "sampleRate": 24_000, "last": true,
            "pcm": base64::engine::general_purpose::STANDARD.encode(pcm),
            "text": "오늘은 회의가 세 개 있어요." });
        call(&self.core, "desk", "audio.play", params).unwrap();
    }
}

#[test]
fn an_echo_ear_points_where_the_pointer_was_at_the_first_words() {
    for (tag, voice) in [("point-echo-first", true), ("point-echo-plain", false)] {
        let desk = echo_desk(tag, voice);
        desk.point(990.0, 360.0);
        let capture = desk.listen(voice);
        desk.hear(&capture);
        desk.point(300.0, 400.0);

        let words = desk.say("이거 닫아");
        let under = words.find(UNDER).expect("what \"this\" was");
        let there = words.find(THERE).expect("where the pointer ended");
        let this = &words[under..there];
        assert!(this.contains("Finder (com.apple.finder)"), "{tag}: {this}");
        assert!(this.contains("window 42"), "{tag}: {this}");
        assert!(words[there..].contains("Safari"), "{tag}: {words}");
    }
}

#[test]
fn words_over_her_line_mark_nothing() {
    let desk = echo_desk("point-echo-over", true);
    desk.point(990.0, 360.0);
    let capture = desk.listen(true);
    desk.her_line();
    desk.hear(&capture);
    desk.point(300.0, 400.0);

    // No spoken line began: the hand's last move is what "this" was.
    let words = desk.say("이거 닫아");
    let under = words.find(UNDER).expect("the hand pointed");
    let this = &words[under..];
    let this = &this[..this.find("[In front").unwrap_or(this.len())];
    assert!(this.contains("Safari (com.apple.Safari)"), "{this}");
    assert!(!this.contains("Finder"), "{this}");
}
