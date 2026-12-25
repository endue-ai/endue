//! What the desk did for a line by itself, with no model (ADR 0995): in the record beside her own
//! turns, listed and found by its words like them, and never one of the turns a line is told of.

use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_bridge::{MemoryEntry, MemoryKind, MemoryStep};
use desk_memory::{DESK, Meaning, Memory, MemoryEpisode};

fn folder(tag: &str) -> PathBuf {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    let folder = std::env::temp_dir().join(format!("desk-acts-{tag}-{}-{n}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    folder
}

fn act(memory: &Memory, asked: &str) -> MemoryEpisode {
    let step = MemoryStep {
        command: "endue.computer.open".into(),
        ok: true,
    };
    memory.record(asked, "열었어요.", vec![step], DESK).unwrap()
}

fn turn(memory: &Memory, asked: &str) -> MemoryEpisode {
    memory.record(asked, "네.", vec![], "eris").unwrap()
}

fn asked(turns: Vec<MemoryEpisode>) -> Vec<String> {
    turns.into_iter().map(|turn| turn.asked).collect()
}

/// A model that takes every text for the same, and keeps those it read.
#[derive(Default)]
struct Same(Mutex<Vec<String>>, AtomicUsize);

impl Meaning for Same {
    fn load(&self) -> bool {
        self.1.fetch_add(1, Ordering::SeqCst);
        true
    }

    fn version(&self) -> Option<String> {
        (self.1.load(Ordering::SeqCst) > 0).then(|| "one".to_owned())
    }

    fn vector(&self, text: &str) -> Result<Vec<f32>, String> {
        self.0.lock().unwrap().push(text.to_owned());
        Ok(vec![1.0])
    }
}

#[test]
fn the_newest_turns_are_those_a_model_answered() {
    let memory = Memory::open(folder("newest")).unwrap();
    assert!(memory.turns(3).unwrap().is_empty());
    act(&memory, "크롬 열어 줘");
    assert!(memory.turns(3).unwrap().is_empty());
    for line in ["하나", "둘", "셋", "넷"] {
        turn(&memory, line);
        act(&memory, "크롬 열어 줘");
    }
    assert_eq!(asked(memory.turns(3).unwrap()), ["넷", "셋", "둘"]);
    assert_eq!(asked(memory.turns(9).unwrap()), ["넷", "셋", "둘", "하나"]);
    assert!(memory.turns(0).unwrap().is_empty());
    // An agent's turn is no act of the desk's.
    memory.record("다섯", "네.", vec![], "agent:x").unwrap();
    assert_eq!(asked(memory.turns(1).unwrap()), ["다섯"]);
}

#[test]
fn an_act_is_listed_found_by_its_words_and_forgotten_like_a_turn() {
    let dir = folder("listed");
    let kept = {
        let memory = Memory::open(&dir).unwrap();
        turn(&memory, "내일 뭐 하지");
        act(&memory, "크롬 열어 줘")
    };
    let memory = Memory::open(&dir).unwrap();
    let page = memory.list(Some(MemoryKind::Episode), 1, None).unwrap();
    assert_eq!(page.entries, [MemoryEntry::MemoryEpisode(kept.clone())]);
    assert!(page.next.is_some());
    let hits = memory.search("크롬", Some(MemoryKind::Episode), 5).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].entry, MemoryEntry::MemoryEpisode(kept.clone()));
    assert_eq!(memory.forget(&kept.id).unwrap(), 1);
    assert!(memory.search("크롬", None, 5).unwrap().is_empty());
    assert_eq!(asked(memory.turns(9).unwrap()), ["내일 뭐 하지"]);
}

#[test]
fn the_model_reads_no_act_and_is_not_brought_into_memory_for_them() {
    let memory = Arc::new(Memory::open(folder("read")).unwrap());
    let model = Arc::new(Same::default());
    memory.understand(model.clone());
    memory.read_along(Duration::from_millis(1), 0, 1);
    turn(&memory, "제주 숙소 찾아 줘");
    for _ in 0..40 {
        act(&memory, "크롬 열어 줘");
    }
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(model.1.load(Ordering::SeqCst), 0, "forty acts are no turns");
    turn(&memory, "비행기 표는");
    let start = Instant::now();
    while model.0.lock().unwrap().len() < 2 {
        assert!(start.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(5));
    }
    std::thread::sleep(Duration::from_millis(50));
    let mut read = model.0.lock().unwrap().clone();
    read.sort();
    assert_eq!(read, ["비행기 표는\n네.", "제주 숙소 찾아 줘\n네."]);
    // So an earlier act is never told with a line either, close in meaning though all is here.
    let told = asked(memory.earlier("크롬", &[], 9).unwrap());
    assert_eq!(told, ["비행기 표는", "제주 숙소 찾아 줘"]);
}
