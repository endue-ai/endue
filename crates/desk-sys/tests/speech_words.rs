//! Acceptance tests of #1318 (ADR 0660): a recognition starts with the person's own words, most
//! wanted first. The fake keeps them; whisper's helper gets them as its prompt, cut to what the
//! prompt holds; a recogniser with no way to take them still starts.

use std::path::Path;

use desk_sys::Error;
use desk_sys::audio::Authorization;
use desk_sys::speech::fake::FakeRecogniser;
use desk_sys::speech::{OnWords, PROMPT_CHARS, Recogniser, Recognition, command, prompt};

fn words(list: &[&str]) -> Vec<String> {
    list.iter().map(|w| (*w).to_owned()).collect()
}

fn args(cmd: &std::process::Command) -> Vec<String> {
    cmd.get_args()
        .map(|a| a.to_string_lossy().into_owned())
        .collect()
}

#[test]
fn the_fake_recogniser_hears_the_words_it_was_started_with() {
    let fake = FakeRecogniser::new();
    let mine = words(&["Seed", "Tin", "Muse"]);
    let running = fake
        .start_with("ko", 16_000, &mine, Box::new(|_| {}))
        .unwrap();
    drop(running);
    let plain = fake.start("en", 16_000, Box::new(|_| {})).unwrap();
    drop(plain);
    assert_eq!(fake.words(), vec![mine, Vec::new()]);
}

/// A recogniser that knows nothing of words: `start_with` is `start`.
struct Deaf;

struct Nothing;

impl Recognition for Nothing {
    fn feed(&mut self, _: &[i16]) {}
    fn finish(self: Box<Self>) -> String {
        "started".to_owned()
    }
}

impl Recogniser for Deaf {
    fn supports(&self, _: &str) -> bool {
        true
    }
    fn authorization(&self) -> Authorization {
        Authorization::Authorized
    }
    fn request_access(&self) -> Result<Authorization, Error> {
        Ok(Authorization::Authorized)
    }
    fn start(&self, _: &str, _: u32, _: OnWords) -> Result<Box<dyn Recognition>, Error> {
        Ok(Box::new(Nothing))
    }
}

#[test]
fn a_recogniser_without_words_still_starts() {
    let started = Deaf
        .start_with("ko", 16_000, &words(&["Seed"]), Box::new(|_| {}))
        .unwrap();
    assert_eq!(started.finish(), "started");
}

#[test]
fn the_local_helper_gets_the_words_as_its_prompt() {
    let helper = Path::new("/opt/endue/eris-hearing");
    let model = Path::new("/m/ggml.bin");
    let said = prompt(&words(&["Seed", " ", "Tin", "엔듀 데스크"])).unwrap();
    assert_eq!(said, "Seed, Tin, 엔듀 데스크");
    assert_eq!(
        args(&command(helper, model, "ko", Some(&said))),
        [
            "-m",
            "/m/ggml.bin",
            "-l",
            "ko",
            "--no-timestamps",
            "--no-prints",
            "--prompt",
            "Seed, Tin, 엔듀 데스크",
            "-f",
            "-"
        ]
    );
    // No words, no prompt.
    assert_eq!(prompt(&[]), None);
    assert!(!args(&command(helper, model, "ko", None)).contains(&"--prompt".to_owned()));
    // Most wanted first, whole words only, within what the prompt holds.
    let many: Vec<String> = (0..100).map(|n| format!("이름{n:02}")).collect();
    let cut = prompt(&many).unwrap();
    assert!(cut.chars().count() <= PROMPT_CHARS);
    assert!(cut.starts_with("이름00, 이름01"));
    assert!(cut.split(", ").all(|w| w.chars().count() == 4));
}
