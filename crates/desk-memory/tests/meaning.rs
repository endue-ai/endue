//! Recall by what an entry means (ADR 0994), with a made-up model that knows a few topics: a line
//! finds what shares no word with it, words still come first, and a vector never outlives the text
//! it was made of.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use desk_bridge::{MemoryEntry, MemoryHit, MemoryKind};
use desk_memory::{Meaning, Memory, MemoryError};

/// Each topic is a direction, and a text means the topics its words are of.
const TOPICS: [&[&str]; 5] = [
    &["땅콩", "매운", "두유", "점심", "식당", "맛집", "lunch"],
    &["pnpm", "의존성", "dependency"],
    &["제주", "숙소", "비행기", "여행"],
    &["허리", "의자", "무릎"],
    &["수진", "아내", "선물"],
];

#[derive(Default)]
struct Made {
    /// The model on this computer, by its version, and the one in memory.
    here: Mutex<Option<String>>,
    version: Mutex<Option<String>>,
    /// How often it was asked for.
    loads: AtomicU64,
    /// The texts it was given.
    read: Mutex<Vec<String>>,
    fails: Mutex<bool>,
    /// Forgets the entry it is given while it reads it.
    forgets: Mutex<Option<(Weak<Memory>, String)>>,
}

fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Meaning for Made {
    fn load(&self) -> bool {
        self.loads.fetch_add(1, Ordering::SeqCst);
        let here = held(&self.here).clone();
        *held(&self.version) = here.clone();
        here.is_some()
    }

    fn version(&self) -> Option<String> {
        held(&self.version).clone()
    }

    fn vector(&self, text: &str) -> Result<Vec<f32>, String> {
        if *held(&self.fails) {
            return Err("the model's file is gone".to_owned());
        }
        if let Some((memory, id)) = held(&self.forgets).take() {
            assert_eq!(memory.upgrade().unwrap().forget(&id).unwrap(), 1);
        }
        held(&self.read).push(text.to_owned());
        // The last direction is of no topic, so a text of none is close to no topic's.
        let mut vector = vec![0.0; TOPICS.len() + 1];
        for (at, words) in TOPICS.iter().enumerate() {
            let count = words.iter().filter(|word| text.contains(*word)).count();
            vector[at] = f32::from(u8::try_from(count).unwrap());
        }
        let length = vector.iter().map(|n| n * n).sum::<f32>().sqrt();
        if length == 0.0 {
            vector[TOPICS.len()] = 1.0;
        } else {
            vector.iter_mut().for_each(|n| *n /= length);
        }
        Ok(vector)
    }
}

fn folder(tag: &str) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    let name = format!(
        "desk-memory-meaning-{tag}-{}-{nanos}-{n}",
        std::process::id()
    );
    std::env::temp_dir().join(name)
}

fn open(dir: &Path) -> (Arc<Memory>, Arc<Made>) {
    let memory = Arc::new(Memory::open(dir).unwrap());
    let made = Arc::new(Made::default());
    *held(&made.version) = Some("one".to_owned());
    memory.understand(made.clone());
    (memory, made)
}

/// The memory and its model, with more facts than a turn carries, of no topic.
fn crowded(tag: &str) -> (Arc<Memory>, Arc<Made>) {
    let (memory, made) = open(&folder(tag));
    for text in [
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
        memory.remember(text, None, "eris").unwrap();
    }
    (memory, made)
}

fn read_all(memory: &Memory) -> usize {
    let mut all = 0;
    loop {
        match memory.read_meanings(4).unwrap() {
            0 => return all,
            read => all += read,
        }
    }
}

fn texts(hits: &[MemoryHit]) -> Vec<String> {
    hits.iter()
        .filter_map(|hit| match &hit.entry {
            MemoryEntry::MemoryFact(fact) => Some(fact.text.clone()),
            MemoryEntry::MemoryEpisode(_) => None,
        })
        .collect()
}

fn facts(memory: &Memory, line: &str, limit: usize) -> Vec<String> {
    texts(&memory.recall(line, Some(MemoryKind::Fact), limit).unwrap())
}

const LUNCH: &str = "점심 먹을 식당 골라 줘";

#[test]
fn a_line_finds_a_fact_that_shares_no_word_with_it_once_it_was_read() {
    let (memory, made) = crowded("shares-none");
    memory
        .remember("땅콩 알레르기가 있음", None, "eris")
        .unwrap();
    assert!(facts(&memory, LUNCH, 8).is_empty(), "nothing was read yet");
    assert_eq!(read_all(&memory), 10);
    assert_eq!(facts(&memory, LUNCH, 8), ["땅콩 알레르기가 있음"]);
    // A line of no topic, or of nothing at all, finds none.
    for line in ["오늘 며칠이야?", "", "  \n", "🙂"] {
        let found = facts(&memory, line, 8);
        assert!(
            !found.contains(&"땅콩 알레르기가 있음".to_owned()),
            "{line:?}"
        );
    }
    // Without the model in memory (turned off, removed, not loaded yet) words alone decide.
    *held(&made.version) = None;
    assert!(facts(&memory, LUNCH, 8).is_empty());
    assert_eq!(memory.read_meanings(4).unwrap(), 0);
}

#[test]
fn the_first_two_by_words_stay_first_then_the_closest_then_the_rest() {
    let (memory, _) = crowded("order");
    for text in [
        "점심시간은 12시",
        "점심 약속은 달력에",
        "점심값은 카드로",
        "매운 음식은 못 먹고 땅콩도 안 됨",
        "두유를 마시고 여행 때는 두유를 챙김",
    ] {
        memory.remember(text, None, "eris").unwrap();
    }
    let words = facts(&memory, "점심 맛집", 8);
    assert_eq!(words.len(), 3, "{words:?}");
    read_all(&memory);
    let found = facts(&memory, "점심 맛집", 8);
    assert_eq!(found[..2], words[..2], "as by words alone: {found:?}");
    assert_eq!(found.len(), 5, "each once: {found:?}");
    let at = |text: &str| found.iter().position(|found| found == text).unwrap();
    assert!(
        at("매운 음식은 못 먹고 땅콩도 안 됨") < at("두유를 마시고 여행 때는 두유를 챙김"),
        "the closer in meaning first: {found:?}"
    );
    assert_eq!(facts(&memory, "점심 맛집", 3), found[..3]);
    assert_eq!(facts(&memory, "점심 맛집", 1), found[..1]);
    assert_eq!(facts(&memory, "점심 맛집", 0).len(), 1, "never none asked");
}

#[test]
fn a_fact_written_anew_is_not_found_by_what_it_said_before() {
    let dir = folder("anew");
    let (memory, made) = open(&dir);
    let fact = memory.remember("땅콩 알레르기", None, "eris").unwrap();
    read_all(&memory);
    assert_eq!(facts(&memory, LUNCH, 8), ["땅콩 알레르기"]);
    memory.edit(&fact.id, "허리가 아픔", None).unwrap();
    assert!(facts(&memory, LUNCH, 8).is_empty(), "the old text's vector");
    assert_eq!(read_all(&memory), 1);
    assert_eq!(facts(&memory, "의자 추천해 줘", 8), ["허리가 아픔"]);
    // By hand in the file, under the same id: the same. Nothing else is read again.
    memory.remember("아내 이름은 수진", None, "eris").unwrap();
    read_all(&memory);
    held(&made.read).clear();
    let file = dir.join("facts.yaml");
    let yaml = std::fs::read_to_string(&file).unwrap();
    std::fs::write(&file, yaml.replace("허리가 아픔", "제주를 좋아함")).unwrap();
    assert!(facts(&memory, "의자 추천해 줘", 8).is_empty());
    assert_eq!(read_all(&memory), 1);
    assert_eq!(facts(&memory, "여행 어디로 갈까", 8), ["제주를 좋아함"]);
    let read = held(&made.read).clone();
    assert!(!read.contains(&"아내 이름은 수진".to_owned()), "{read:?}");
}

#[test]
fn what_is_forgotten_leaves_no_vector_behind() {
    let dir = folder("forgotten");
    let (memory, made) = open(&dir);
    let nuts = memory.remember("땅콩 알레르기", None, "eris").unwrap();
    memory.remember("두유를 마심", None, "eris").unwrap();
    memory
        .record("제주 숙소 찾아 줘", "찾았어요", vec![], "eris")
        .unwrap();
    read_all(&memory);
    let kept = || {
        let db = rusqlite::Connection::open(dir.join("index.sqlite")).unwrap();
        let count = "SELECT count(*) FROM meanings";
        db.query_row(count, [], |row| row.get::<_, i64>(0)).unwrap()
    };
    assert_eq!(kept(), 3);
    memory.forget(&nuts.id).unwrap();
    assert_eq!(
        (kept(), facts(&memory, LUNCH, 8)),
        (2, vec!["두유를 마심".to_owned()])
    );
    // Deleted by hand in the file: gone at the next call.
    std::fs::write(dir.join("facts.yaml"), "version: 0\nfacts: []\n").unwrap();
    assert!(facts(&memory, LUNCH, 8).is_empty());
    assert_eq!(kept(), 1);
    memory.forget_all(None).unwrap();
    assert_eq!(kept(), 0);
    // Forgotten while the model reads it: the vector it makes is thrown away.
    let late = memory.remember("허리가 아픔", None, "eris").unwrap();
    *held(&made.forgets) = Some((Arc::downgrade(&memory), late.id));
    memory.read_meanings(4).unwrap();
    assert_eq!(kept(), 0);
}

#[test]
fn vectors_outlast_a_restart_but_not_another_model_or_a_lost_index() {
    let dir = folder("restart");
    let (memory, _) = open(&dir);
    memory.remember("땅콩 알레르기", None, "eris").unwrap();
    memory
        .record("의자 골라 줘", "골랐어요", vec![], "eris")
        .unwrap();
    assert_eq!(read_all(&memory), 2);
    drop(memory);
    let (memory, made) = open(&dir);
    assert_eq!(read_all(&memory), 0, "nothing is read twice");
    assert_eq!(facts(&memory, LUNCH, 8), ["땅콩 알레르기"]);
    // Another version of the model: its vectors are not compared with the old one's.
    *held(&made.version) = Some("two".to_owned());
    assert!(facts(&memory, LUNCH, 8).is_empty());
    assert_eq!(read_all(&memory), 2);
    assert_eq!(facts(&memory, LUNCH, 8), ["땅콩 알레르기"]);
    drop(memory);
    std::fs::remove_file(dir.join("index.sqlite")).unwrap();
    let (memory, _) = open(&dir);
    assert!(facts(&memory, LUNCH, 8).is_empty());
    assert_eq!(read_all(&memory), 2);
    assert_eq!(facts(&memory, LUNCH, 8), ["땅콩 알레르기"]);
}

#[test]
fn a_model_that_fails_leaves_recall_as_it_is_by_words() {
    let (memory, made) = crowded("fails");
    memory.remember("점심은 혼자 먹음", None, "eris").unwrap();
    memory.remember("땅콩 알레르기", None, "eris").unwrap();
    *held(&made.fails) = true;
    assert_eq!(
        memory.read_meanings(4),
        Err(MemoryError::Io("the model's file is gone".to_owned()))
    );
    assert_eq!(facts(&memory, LUNCH, 8), ["점심은 혼자 먹음"]);
    assert!(memory.earlier(LUNCH, &[], 3).unwrap().is_empty());
    *held(&made.fails) = false;
    assert_eq!(read_all(&memory), 11);
    assert_eq!(
        facts(&memory, LUNCH, 8),
        ["점심은 혼자 먹음", "땅콩 알레르기"]
    );
}

#[test]
fn facts_are_read_before_turns_and_the_newest_first() {
    let (memory, made) = open(&folder("first"));
    for asked in ["하나", "둘"] {
        memory.record(asked, "네", vec![], "eris").unwrap();
    }
    for text in ["셋", "넷"] {
        memory.remember(text, None, "eris").unwrap();
    }
    assert_eq!(memory.read_meanings(3).unwrap(), 3);
    assert_eq!(*held(&made.read), ["넷", "셋", "둘\n네"]);
    assert_eq!(memory.read_meanings(3).unwrap(), 1);
    assert_eq!(memory.read_meanings(3).unwrap(), 0);
    memory.record("다섯", "네", vec![], "eris").unwrap();
    assert_eq!(memory.read_meanings(3).unwrap(), 1);
    assert_eq!(held(&made.read).last().unwrap(), "다섯\n네");
}

#[test]
fn earlier_turns_that_bear_on_a_line_come_besides_the_newest() {
    let (memory, made) = open(&folder("earlier"));
    let mut ids = Vec::new();
    for (asked, answered) in [
        ("제주 숙소 찾아 줘", "바다 앞 숙소를 찾았어요"),
        ("의존성 추가해 줘", "pnpm으로 추가했어요"),
        ("제주 비행기 알아봐 줘", "아침 비행기가 있어요"),
        ("여행 가방 뭐 챙기지", "두유와 비행기 표요"),
        ("고마워", "네"),
        ("제주 날씨 어때", "맑아요"),
    ] {
        let turn = memory.record(asked, answered, vec![], "eris").unwrap();
        ids.push(turn.id);
    }
    let asked = |besides: &[&str], limit: usize| -> Vec<String> {
        let found = memory.earlier("지난번 제주 숙소 어디였지?", besides, limit);
        found.unwrap().into_iter().map(|turn| turn.asked).collect()
    };
    assert!(asked(&[], 3).is_empty(), "nothing was read yet");
    read_all(&memory);
    let newest = [ids[5].as_str(), ids[4].as_str()];
    assert_eq!(
        asked(&newest, 3),
        [
            "여행 가방 뭐 챙기지",
            "제주 비행기 알아봐 줘",
            "제주 숙소 찾아 줘"
        ],
        "the newest first, without the ones the turn carries and those of another topic"
    );
    // The closest are kept, whatever their age.
    assert_eq!(
        asked(&newest, 2),
        ["제주 비행기 알아봐 줘", "제주 숙소 찾아 줘"]
    );
    assert!(asked(&newest, 0).is_empty());
    // The facts and the earlier turns of one line ask the model once.
    held(&made.read).clear();
    facts(&memory, "제주 어때", 8);
    memory.earlier("제주 어때 ", &newest, 2).unwrap();
    assert_eq!(*held(&made.read), ["제주 어때"]);
}

#[test]
fn what_was_asked_in_the_same_words_is_told_once_as_it_went_last() {
    let (memory, _) = open(&folder("again"));
    let mut ids = Vec::new();
    for (asked, answered) in [
        ("제주 비행기 시간", "제주 숙소와 비행기, 여행 다 봤어요"),
        ("Trip to 제주", "숙소를 봤어요"),
        ("제주 비행기 시간", "아침 9시요"),
        ("trip to 제주 ", "비행기를 봤어요"),
        ("고마워", "네"),
    ] {
        let turn = memory.record(asked, answered, vec![], "eris").unwrap();
        ids.push(turn.id);
    }
    read_all(&memory);
    let told = |besides: &[&str], limit: usize| -> Vec<String> {
        let found = memory.earlier("제주 여행 비행기", besides, limit);
        let answers = found.unwrap().into_iter().map(|turn| turn.answered);
        answers.collect()
    };
    assert_eq!(told(&[&ids[4]], 4), ["비행기를 봤어요", "아침 9시요"]);
    // One of the newest turns was asked so too: the turn carries it already.
    assert_eq!(told(&[&ids[4], &ids[3]], 4), ["아침 9시요"]);
    assert_eq!(told(&[&ids[4], &ids[3], &ids[2]], 4).len(), 0);
}

/// Wait until `done`, at most ten seconds.
fn until(what: &str, done: impl Fn() -> bool) {
    let start = Instant::now();
    while !done() {
        assert!(start.elapsed() < Duration::from_secs(10), "{what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

const SOON: Duration = Duration::from_millis(1);

#[test]
fn what_is_new_is_read_as_it_comes_and_the_thread_ends_with_the_memory() {
    let dir = folder("along");
    let (memory, made) = open(&dir);
    *held(&made.here) = Some("one".to_owned());
    memory.remember("땅콩 알레르기", None, "eris").unwrap();
    memory.read_along(SOON, 0, 0);
    memory.read_along(SOON, 0, 0);
    until("kept before", || !facts(&memory, LUNCH, 8).is_empty());
    memory.remember("허리가 아픔", None, "eris").unwrap();
    until("a new fact", || !facts(&memory, "의자 추천", 8).is_empty());
    let turn = || memory.earlier("지난번 비행기", &[], 3).unwrap();
    memory
        .record("제주 여행", "좋아요", vec![], "eris")
        .unwrap();
    until("a new turn", || turn().len() == 1);
    // Written by hand in the file, which the next line reads.
    let file = dir.join("facts.yaml");
    let yaml = std::fs::read_to_string(&file).unwrap();
    std::fs::write(&file, format!("{yaml}- text: 아내 이름은 수진\n")).unwrap();
    let gift = || facts(&memory, "선물 뭐 살까", 8);
    until("a hand-written fact", || gift() == ["아내 이름은 수진"]);
    let gone = Arc::downgrade(&memory);
    drop(memory);
    until("the memory is let go", || gone.upgrade().is_none());
    until("the model is let go", || Arc::strong_count(&made) == 1);
}

#[test]
fn a_model_is_brought_into_memory_only_when_there_is_more_than_a_turn_carries() {
    let (memory, made) = open(&folder("few"));
    *held(&made.version) = None;
    *held(&made.here) = Some("one".to_owned());
    memory.remember("땅콩 알레르기", None, "eris").unwrap();
    memory
        .record("제주 여행", "좋아요", vec![], "eris")
        .unwrap();
    memory.read_along(SOON, 1, 1);
    // The line is heard by the thread, which leaves the model where it is.
    assert!(facts(&memory, LUNCH, 8).is_empty());
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(made.loads.load(Ordering::SeqCst), 0);
    memory.remember("허리가 아픔", None, "eris").unwrap();
    until("one more fact", || !facts(&memory, LUNCH, 8).is_empty());
}

#[test]
fn a_model_that_comes_later_is_found_by_the_line_after() {
    let (memory, made) = open(&folder("later"));
    *held(&made.version) = None;
    memory.remember("땅콩 알레르기", None, "eris").unwrap();
    memory.read_along(SOON, 0, 0);
    until("asked for once", || made.loads.load(Ordering::SeqCst) > 0);
    assert!(facts(&memory, LUNCH, 8).is_empty());
    *held(&made.here) = Some("one".to_owned());
    until("it came", || !facts(&memory, LUNCH, 8).is_empty());
    // Turned off: words alone from the next line on; turned on again, it reads nothing twice.
    *held(&made.here) = None;
    *held(&made.version) = None;
    assert!(facts(&memory, LUNCH, 8).is_empty());
    let read = |text: &str| held(&made.read).iter().filter(|t| *t == text).count();
    *held(&made.here) = Some("one".to_owned());
    until("on again", || !facts(&memory, LUNCH, 8).is_empty());
    assert_eq!(read("땅콩 알레르기"), 1);
}
