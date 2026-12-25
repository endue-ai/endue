//! The pinned model itself, when its file is here (`DESK_MEANING_MODEL`): it reads the texts of
//! `reference.jsonl` as Hugging Face's tokenizer does, gives them the vectors ONNX Runtime does
//! (`recall/reference.py` wrote both from the author's own files), and takes a few milliseconds.

use std::path::PathBuf;
use std::time::Instant;

use desk_meaning::{MOST, Reader, closeness};
use serde_json::Value;

const REFERENCE: &str = include_str!("reference.jsonl");

fn model() -> Option<Reader> {
    let path = std::env::var_os("DESK_MEANING_MODEL").map(PathBuf::from);
    if path.is_none() {
        eprintln!("DESK_MEANING_MODEL is not set: skipped");
    }
    path.map(|path| Reader::open(&path).unwrap())
}

#[test]
fn it_reads_texts_as_the_models_own_files_do() {
    let texts: Vec<Value> = REFERENCE
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let longest = texts
        .iter()
        .map(|text| text["ids"].as_array().unwrap().len());
    assert_eq!(
        longest.max(),
        Some(MOST),
        "one is cut where the desk cuts it"
    );
    let Some(reader) = model() else { return };
    for text in &texts {
        let said = text["text"].as_str().unwrap();
        let ids: Vec<u32> = serde_json::from_value(text["ids"].clone()).unwrap();
        assert_eq!(reader.words(said), ids, "{said}");
        let vector = reader.vector(said).unwrap();
        let expected: Vec<f32> = serde_json::from_value(text["vector"].clone()).unwrap();
        for (at, (found, expected)) in vector.iter().zip(&expected).enumerate() {
            // The file holds a byte a number, theirs four.
            let off = (found - expected).abs();
            assert!(off < 0.01, "{said}, {at}: {found} {expected}");
        }
    }
}

#[test]
fn it_tells_meanings_apart_in_a_few_milliseconds() {
    let Some(reader) = model() else { return };
    let vector = |text: &str| reader.vector(text).unwrap();
    let line = vector("점심 먹을 식당 골라 줘");
    let near = closeness(&line, &vector("땅콩 알레르기가 있음"));
    let far = closeness(&line, &vector("Prefers pnpm over npm"));
    assert!(near > far, "{near} {far}");
    let mut took = Vec::new();
    for _ in 0..9 {
        let at = Instant::now();
        vector("점심 먹을 식당 골라 줘");
        took.push(at.elapsed().as_micros());
    }
    took.sort_unstable();
    eprintln!("µs per line: {took:?}");
    assert!(took[4] < 200_000, "{took:?}");
}
