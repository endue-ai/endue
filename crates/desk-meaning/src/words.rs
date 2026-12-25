//! A text as the model's words. The model reads pieces of words from a list of 256,000 (Gemma 2's,
//! ordered as SentencePiece learned them): the text's letters are joined two pieces at a time, the
//! pair with the best score first, until no pair makes a piece of the list. A letter the list does
//! not hold becomes its bytes.

use std::cmp::Ordering;
use std::collections::BinaryHeap;

use unicode_normalization::UnicodeNormalization;

use crate::gguf::{Gguf, Texts, Value};

/// How the list writes a space.
const SPACE: char = '▁';
/// The kinds of piece in the file: one of a text, and one that stands for a byte.
const PLAIN: u32 = 1;
const BYTE: u32 = 6;
/// The letters looked at for each word that may be kept.
const LETTERS: usize = 16;

pub struct Words {
    texts: Texts,
    scores: Vec<f32>,
    /// The pieces a text can be made of, in the order of their bytes.
    order: Vec<u32>,
    /// The piece that stands for each byte.
    bytes: Vec<u32>,
    first: Option<u32>,
    last: Option<u32>,
    space_first: bool,
}

/// A piece of the text, and its neighbours.
struct Piece {
    start: usize,
    end: usize,
    before: Option<usize>,
    after: Option<usize>,
}

/// Two neighbours that together are a piece of the list.
struct Pair {
    score: f32,
    left: usize,
    right: usize,
    start: usize,
    end: usize,
}

impl Words {
    /// The words of the model's file, taken out of it.
    pub fn of(gguf: &mut Gguf) -> Result<Self, String> {
        let missing = |what: &str| format!("the model's words have no {what}");
        let one = |name: &str| {
            let id = gguf.whole(name)?;
            u32::try_from(id).map_err(|e| e.to_string())
        };
        let unknown = one("tokenizer.ggml.unknown_token_id")?;
        let end = |flag: &str, name: &str| gguf.flag(flag).then(|| one(name)).transpose();
        let first = end(
            "tokenizer.ggml.add_bos_token",
            "tokenizer.ggml.bos_token_id",
        )?;
        let last = end(
            "tokenizer.ggml.add_eos_token",
            "tokenizer.ggml.eos_token_id",
        )?;
        let space_first = gguf.flag("tokenizer.ggml.add_space_prefix");
        let Some(Value::Texts(texts)) = gguf.take("tokenizer.ggml.tokens") else {
            return Err(missing("list"));
        };
        let Some(Value::Reals(scores)) = gguf.take("tokenizer.ggml.scores") else {
            return Err(missing("scores"));
        };
        let Some(Value::Wholes(kinds)) = gguf.take("tokenizer.ggml.token_type") else {
            return Err(missing("kinds"));
        };
        if scores.len() != texts.len() || kinds.len() != texts.len() {
            return Err("the model's words are not whole".to_owned());
        }
        let of_kind = |kind: u32| {
            (0u32..)
                .zip(&kinds)
                .filter(move |(_, of)| **of == kind)
                .map(|(id, _)| id)
        };
        let mut order: Vec<u32> = of_kind(PLAIN).collect();
        order.sort_unstable_by(|a, b| text(&texts, *a).cmp(text(&texts, *b)));
        let mut bytes = vec![unknown; 256];
        for id in of_kind(BYTE) {
            // `<0xE2>`
            let hex = std::str::from_utf8(text(&texts, id)).ok();
            let hex = hex.and_then(|t| t.strip_prefix("<0x")?.strip_suffix('>'));
            if let Some(byte) = hex.and_then(|hex| usize::from_str_radix(hex, 16).ok())
                && let Some(held) = bytes.get_mut(byte)
            {
                *held = id;
            }
        }
        Ok(Self {
            texts,
            scores,
            order,
            bytes,
            first,
            last,
            space_first,
        })
    }

    pub fn len(&self) -> usize {
        self.texts.len()
    }

    /// `text` as at most `most` words, the ones that open and close a text among them. Letters
    /// written in parts (a Mac's file names) are put together, and a run of spaces, tabs and line
    /// ends is one space.
    pub fn read(&self, text: &str, most: usize) -> Vec<u32> {
        let mut said = String::new();
        for word in text.split_whitespace() {
            if !said.is_empty() || self.space_first {
                said.push(SPACE);
            }
            said.extend(word.nfc());
            if said.len() > most.saturating_mul(LETTERS) {
                break;
            }
        }
        let ends = usize::from(self.first.is_some()) + usize::from(self.last.is_some());
        let mut words: Vec<u32> = self.first.into_iter().collect();
        words.extend(
            self.pieces(&said)
                .into_iter()
                .take(most.saturating_sub(ends)),
        );
        words.extend(self.last);
        words
    }

    fn pieces(&self, said: &str) -> Vec<u32> {
        let mut pieces: Vec<Piece> = Vec::new();
        for (at, letter) in said.char_indices() {
            let here = pieces.len();
            pieces.push(Piece {
                start: at,
                end: at + letter.len_utf8(),
                before: here.checked_sub(1),
                after: Some(here + 1),
            });
        }
        if let Some(end) = pieces.last_mut() {
            end.after = None;
        }
        let said = said.as_bytes();
        let mut pairs = BinaryHeap::new();
        for left in 0..pieces.len() {
            pairs.extend(self.pair(said, &pieces, Some(left)));
        }
        while let Some(pair) = pairs.pop() {
            // One of the two was joined to another since.
            let (left, right) = (&pieces[pair.left], &pieces[pair.right]);
            if left.after != Some(pair.right) || (left.start, right.end) != (pair.start, pair.end) {
                continue;
            }
            let after = right.after;
            pieces[pair.left].end = pair.end;
            pieces[pair.left].after = after;
            pieces[pair.right].start = pair.end;
            if let Some(after) = after {
                pieces[after].before = Some(pair.left);
            }
            let before = pieces[pair.left].before;
            pairs.extend(self.pair(said, &pieces, before));
            pairs.extend(self.pair(said, &pieces, Some(pair.left)));
        }
        let mut words = Vec::new();
        for piece in pieces.iter().filter(|piece| piece.start < piece.end) {
            let letters = &said[piece.start..piece.end];
            match self.find(letters) {
                Some(id) => words.push(id),
                None => words.extend(letters.iter().map(|byte| self.bytes[usize::from(*byte)])),
            }
        }
        words
    }

    /// The piece at `left` and the one after it, when the list holds them joined.
    fn pair(&self, said: &[u8], pieces: &[Piece], left: Option<usize>) -> Option<Pair> {
        let left = left?;
        let right = pieces[left].after?;
        let (start, end) = (pieces[left].start, pieces[right].end);
        let id = self.find(&said[start..end])?;
        Some(Pair {
            score: self.scores[usize::try_from(id).ok()?],
            left,
            right,
            start,
            end,
        })
    }

    fn find(&self, piece: &[u8]) -> Option<u32> {
        let at = self
            .order
            .binary_search_by(|id| text(&self.texts, *id).cmp(piece));
        at.ok().map(|at| self.order[at])
    }
}

/// The letters of the word `id`; none for one that is not in the list.
fn text(texts: &Texts, id: u32) -> &[u8] {
    match usize::try_from(id) {
        Ok(at) if at < texts.len() => texts.get(at),
        _ => &[],
    }
}

/// The best score first, and of two alike the one further to the left.
impl Ord for Pair {
    fn cmp(&self, other: &Self) -> Ordering {
        let score = self.score.total_cmp(&other.score);
        score.then(other.left.cmp(&self.left))
    }
}

impl PartialOrd for Pair {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for Pair {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}

impl Eq for Pair {}
