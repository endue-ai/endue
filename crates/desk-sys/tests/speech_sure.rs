//! Acceptance tests of ADR 0876: a recognition's final words say how sure the recogniser was of
//! each, where it says so; one that cannot says nothing, never a made-up confidence.

use desk_sys::speech::fake::FakeRecogniser;
use desk_sys::speech::{Final, Recogniser, Recognition};

#[test]
fn the_final_words_say_how_sure_each_was() {
    let fake = FakeRecogniser::new()
        .with_script(&[(2, "sound off")])
        .with_sure(&[("sound", 0.9), ("off", 0.2)]);
    let mut run = fake.start("en", 16_000, Box::new(|_| {})).unwrap();
    run.feed(&[0; 320]);
    run.feed(&[0; 320]);
    let heard = run.finish_sure();
    assert_eq!(heard.text, "sound off");
    assert_eq!(
        heard.words,
        vec![("sound".to_owned(), 0.9), ("off".to_owned(), 0.2)]
    );
}

#[test]
fn a_recogniser_that_cannot_say_says_nothing() {
    // Its final words alone, and no word with a confidence: never all of them sure, never all
    // of them unsure.
    let heard = Box::new(Plain).finish_sure();
    assert_eq!(heard, Final::unsure_of_nothing("sound off".to_owned()));
    assert!(heard.words.is_empty());
    // The fake without `with_sure` is such a recogniser too.
    let fake = FakeRecogniser::new().with_script(&[(1, "lock it")]);
    let mut run = fake.start("en", 16_000, Box::new(|_| {})).unwrap();
    run.feed(&[0; 320]);
    let heard = run.finish_sure();
    assert_eq!((heard.text.as_str(), heard.words.len()), ("lock it", 0));
}

#[test]
fn a_recognition_dropped_before_any_word_finishes_empty() {
    let fake = FakeRecogniser::new()
        .with_script(&[(5, "sound off")])
        .with_sure(&[("sound", 0.9)]);
    let run = fake.start("en", 16_000, Box::new(|_| {})).unwrap();
    let heard = run.finish_sure();
    assert_eq!(heard.text, "");
    assert_eq!(fake.running(), 0);
}

struct Plain;

impl Recognition for Plain {
    fn feed(&mut self, _: &[i16]) {}
    fn finish(self: Box<Self>) -> String {
        "sound off".to_owned()
    }
}
