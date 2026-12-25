//! A turn carries what bears on its line by what it means too (ADR 0994), with a made-up model that
//! knows two topics: past eight facts the one that shares no word with the line, besides the newest
//! three turns the older one it is about, cut short; and nothing more than words find while the
//! model is not in memory.

mod common;
mod echoing;
mod support;

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain::ContextEpisode;
use desk_core::{Core, Delivery};
use desk_memory::Meaning;
use echoing::*;
use support::*;

const NUTS: [&str; 3] = ["땅콩", "점심", "식당"];
const JEJU: [&str; 3] = ["제주", "숙소", "비행기"];

/// The model, `here` or not; and the texts it read.
#[derive(Default)]
struct Made {
    here: AtomicBool,
    read: Mutex<Vec<String>>,
}

impl Meaning for Made {
    fn load(&self) -> bool {
        self.here.load(Ordering::SeqCst)
    }

    fn version(&self) -> Option<String> {
        self.load().then(|| "one".to_owned())
    }

    fn vector(&self, text: &str) -> Result<Vec<f32>, String> {
        self.read.lock().unwrap().push(text.to_owned());
        let of = |topic: [&str; 3]| topic.iter().any(|word| text.contains(word));
        // Each topic is a direction, and so is each text of neither.
        let other = || {
            2 + text
                .bytes()
                .fold(0, |sum, byte| (sum * 31 + usize::from(byte)) % 97)
        };
        let at = match (of(NUTS), of(JEJU)) {
            (true, _) => 0,
            (_, true) => 1,
            _ => other(),
        };
        let mut vector = vec![0.0; 99];
        vector[at] = 1.0;
        Ok(vector)
    }
}

/// A desk keeping memory, its brain and its model. The brain answers while the desk is held.
struct Desk {
    core: Arc<Core>,
    deliveries: Receiver<Delivery>,
    brain: Arc<Echoing>,
    made: Arc<Made>,
    _echo: Echo,
}

impl Desk {
    fn at(home: &Path) -> Self {
        let echo = Echo::start();
        let brain = echoing(&echo);
        let made = Arc::new(Made::default());
        made.here.store(true, Ordering::SeqCst);
        let (core, deliveries) = core_with(brain.clone(), home, true, Some(made.clone()));
        Self {
            core,
            deliveries,
            brain,
            made,
            _echo: echo,
        }
    }

    fn say(&self, line: &str) {
        say(&self.core, &self.deliveries, line);
    }

    /// Wait until the model has read a text with `part` in it, and what it read is kept.
    fn read(&self, part: &str) {
        let start = Instant::now();
        let has = |texts: &[String]| texts.iter().any(|text| text.contains(part));
        while !has(&self.made.read.lock().unwrap()) {
            let soon = start.elapsed() < Duration::from_secs(10);
            assert!(soon, "never read: {part}");
            thread::sleep(Duration::from_millis(5));
        }
        thread::sleep(Duration::from_millis(50));
    }

    /// The facts of memory the last turn carried: the desk's own have a name for an id.
    fn known(&self) -> Vec<String> {
        let facts = context_facts(&self.brain).into_iter();
        let facts = facts.filter(|fact| !fact.starts_with("desk."));
        facts
            .filter_map(|fact| fact.split_once(": ").map(|(_, text)| text.to_owned()))
            .collect()
    }

    /// The earlier turns the last turn carried.
    fn turns(&self) -> Vec<ContextEpisode> {
        let context = last_context(&self.brain).unwrap();
        context.episodes.unwrap_or_default()
    }

    /// A fact on food, then nine of other things: more than a turn carries.
    fn crowded(&self) {
        for text in [
            "땅콩을 못 먹음",
            "Lives in Seoul",
            "Has a dog named Bori",
            "사무실은 3층",
            "생일은 5월 2일",
            "Runs on Saturday mornings",
            "동생 이름은 지민",
            "Reads science fiction",
            "Takes the 7:40 train",
            "빨래는 목요일",
        ] {
            remember(&self.core, text);
        }
    }
}

#[test]
fn past_eight_facts_a_turn_carries_the_one_that_shares_no_word_with_its_line() {
    let desk = Desk::at(&home("meaning-facts"));
    desk.crowded();
    desk.read("땅콩");
    desk.say("점심 뭐 먹지");
    assert_eq!(desk.known(), ["땅콩을 못 먹음"]);
    // Turned off, the next line goes by words alone.
    desk.made.here.store(false, Ordering::SeqCst);
    desk.say("점심 어디로 가지");
    assert!(desk.known().is_empty(), "{:?}", desk.known());
}

#[test]
fn a_turn_carries_the_older_turn_its_line_is_about_besides_the_newest_three() {
    let desk = Desk::at(&home("meaning-turns"));
    let long = format!("제주 여행 {}", "길게 ".repeat(200));
    for line in [&long, "안녕", "고마워", "음악 좋다", "오늘 어땠어"] {
        desk.say(line);
    }
    desk.read("제주 여행");
    desk.say("지난번 숙소가 어디였지");
    let turns = desk.turns();
    let asked: Vec<&str> = turns.iter().map(|turn| turn.asked.as_str()).collect();
    assert_eq!(asked[..3], ["오늘 어땠어", "음악 좋다", "고마워"]);
    assert_eq!(asked.len(), 4, "{asked:?}");
    let older = &turns[3];
    assert!(older.asked.starts_with("제주 여행"), "{}", older.asked);
    assert!(older.asked.ends_with('…') && older.asked.chars().count() <= 201);
    assert!(older.answered.starts_with("echo: 제주 여행"));
    assert!(older.answered.ends_with('…') && older.answered.chars().count() <= 401);
    // A line on nothing kept carries the newest alone.
    desk.say("책상 정리해야지");
    let asked: Vec<String> = desk.turns().into_iter().map(|turn| turn.asked).collect();
    assert_eq!(
        asked,
        ["지난번 숙소가 어디였지", "오늘 어땠어", "음악 좋다"]
    );
}

#[test]
fn a_restarted_desk_finds_by_meaning_what_it_read_before() {
    let home = home("meaning-restart");
    let desk = Desk::at(&home);
    desk.crowded();
    desk.read("땅콩");
    drop(desk);
    let desk = Desk::at(&home);
    desk.say("점심 뭐 먹지");
    assert_eq!(desk.known(), ["땅콩을 못 먹음"]);
    let read = desk.made.read.lock().unwrap();
    assert!(!read.iter().any(|text| text.contains("땅콩")), "{read:?}");
}
