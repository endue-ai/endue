//! A small model made up at test time, in the format of the pinned one: its numbers come from a
//! formula, so that `tests/reads.rs` can hold the reader to what PyTorch made of the same ones.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

pub const WIDTH: usize = 64;
pub const INNER: usize = 96;
pub const LAYERS: usize = 4;

/// A file being written: its settings, then its tensors, then their numbers.
pub struct Made {
    settings: Vec<u8>,
    count: u64,
    tensors: Vec<u8>,
    held: u64,
    numbers: Vec<u8>,
    state: u32,
}

/// A piece of the list of words, its score and its kind (1 a piece of a text, 3 one that is not,
/// 6 a byte).
pub type Piece<'a> = (&'a str, f32, i32);

impl Made {
    /// The settings of the small model over `pieces`.
    pub fn new(pieces: &[Piece<'_>], space_first: bool) -> Self {
        let mut made = Self {
            settings: Vec::new(),
            count: 0,
            tensors: Vec::new(),
            held: 0,
            numbers: Vec::new(),
            state: 7,
        };
        made.text("general.architecture", "modern-bert");
        let whole = |n: usize| u32::try_from(n).unwrap();
        for (name, value) in [
            ("modern-bert.block_count", whole(LAYERS)),
            ("modern-bert.embedding_length", whole(WIDTH)),
            ("modern-bert.feed_forward_length", whole(INNER)),
            ("modern-bert.attention.head_count", 2),
            ("modern-bert.attention.sliding_window", 8),
            ("modern-bert.attention.sliding_window_pattern", 3),
            ("tokenizer.ggml.bos_token_id", 2),
            ("tokenizer.ggml.eos_token_id", 1),
            ("tokenizer.ggml.unknown_token_id", 3),
        ] {
            made.setting(name, 4, &value.to_le_bytes());
        }
        for (name, value) in [
            ("modern-bert.attention.layer_norm_epsilon", 1e-5f32),
            ("modern-bert.rope.freq_base", 160_000.0),
            ("modern-bert.rope.freq_base_swa", 160_000.0),
        ] {
            made.setting(name, 6, &value.to_le_bytes());
        }
        for (name, value) in [
            ("tokenizer.ggml.add_bos_token", true),
            ("tokenizer.ggml.add_eos_token", true),
            ("tokenizer.ggml.add_space_prefix", space_first),
        ] {
            made.setting(name, 7, &[u8::from(value)]);
        }
        // One the reader has no use for, of a kind it only reads past.
        made.setting("general.quantization_version", 12, &2f64.to_le_bytes());
        let texts = pieces
            .iter()
            .flat_map(|(piece, ..)| sized(piece.as_bytes()));
        made.list("tokenizer.ggml.tokens", 8, pieces.len(), texts.collect());
        let scores = pieces.iter().flat_map(|(_, score, _)| score.to_le_bytes());
        made.list("tokenizer.ggml.scores", 6, pieces.len(), scores.collect());
        let kinds = pieces.iter().flat_map(|(.., kind)| kind.to_le_bytes());
        made.list(
            "tokenizer.ggml.token_type",
            5,
            pieces.len(),
            kinds.collect(),
        );
        made
    }

    /// The small model whole: the numbers of `/tests/made/reference.py`, in its order.
    pub fn whole(pieces: &[Piece<'_>], space_first: bool) -> Vec<u8> {
        let mut made = Self::new(pieces, space_first);
        made.scaled("token_embd.weight", pieces.len(), WIDTH);
        made.near_one("token_embd_norm.weight");
        for layer in 0..LAYERS {
            let name = |of: &str| format!("blk.{layer}.{of}.weight");
            if layer > 0 {
                made.near_one(&name("attn_norm"));
            }
            made.scaled(&name("attn_qkv"), WIDTH * 3, WIDTH);
            made.scaled(&name("attn_output"), WIDTH, WIDTH);
            made.near_one(&name("ffn_norm"));
            made.scaled(&name("ffn_up"), INNER * 2, WIDTH);
            made.scaled(&name("ffn_down"), WIDTH, INNER);
        }
        made.near_one("output_norm.weight");
        made.bytes()
    }

    pub fn text(&mut self, name: &str, value: &str) {
        self.setting(name, 8, &sized(value.as_bytes()));
    }

    pub fn setting(&mut self, name: &str, kind: u32, value: &[u8]) {
        self.settings.extend(sized(name.as_bytes()));
        self.settings.extend(kind.to_le_bytes());
        self.settings.extend(value);
        self.count += 1;
    }

    fn list(&mut self, name: &str, kind: u32, count: usize, values: Vec<u8>) {
        let mut value = kind.to_le_bytes().to_vec();
        value.extend(u64::try_from(count).unwrap().to_le_bytes());
        value.extend(values);
        self.setting(name, 9, &value);
    }

    /// The next number of the formula, from -127 to 127.
    fn draw(&mut self) -> i8 {
        self.state = self
            .state
            .wrapping_mul(1_664_525)
            .wrapping_add(1_013_904_223);
        i8::try_from(i32::try_from((self.state >> 24) % 255).unwrap() - 127).unwrap()
    }

    /// A `Q8_0` tensor: blocks of 32 whole numbers, each scaled by 1/256.
    fn scaled(&mut self, name: &str, rows: usize, row: usize) {
        self.tensor(name, &[row, rows], 8);
        for _ in 0..rows * row / 32 {
            // 1/256 as a half precision number.
            self.numbers.extend([0x00, 0x1c]);
            for _ in 0..32 {
                let number = self.draw();
                self.numbers.extend(number.to_le_bytes());
            }
        }
    }

    /// An `F32` tensor of numbers about 1, as a norm's scale is.
    fn near_one(&mut self, name: &str) {
        self.tensor(name, &[WIDTH], 0);
        for _ in 0..WIDTH {
            let number = 1.0 + f32::from(self.draw()) / 256.0;
            self.numbers.extend(number.to_le_bytes());
        }
    }

    fn tensor(&mut self, name: &str, dims: &[usize], kind: u32) {
        while !self.numbers.len().is_multiple_of(32) {
            self.numbers.push(0);
        }
        self.tensors.extend(sized(name.as_bytes()));
        self.tensors
            .extend(u32::try_from(dims.len()).unwrap().to_le_bytes());
        for dim in dims {
            self.tensors
                .extend(u64::try_from(*dim).unwrap().to_le_bytes());
        }
        self.tensors.extend(kind.to_le_bytes());
        let at = u64::try_from(self.numbers.len()).unwrap();
        self.tensors.extend(at.to_le_bytes());
        self.held += 1;
    }

    pub fn bytes(self) -> Vec<u8> {
        let mut file = b"GGUF".to_vec();
        file.extend(3u32.to_le_bytes());
        file.extend(self.held.to_le_bytes());
        file.extend(self.count.to_le_bytes());
        file.extend(self.settings);
        file.extend(self.tensors);
        while !file.len().is_multiple_of(32) {
            file.push(0);
        }
        file.extend(self.numbers);
        file
    }
}

/// Bytes after how many they are.
fn sized(bytes: &[u8]) -> Vec<u8> {
    let mut all = u64::try_from(bytes.len()).unwrap().to_le_bytes().to_vec();
    all.extend(bytes);
    all
}

/// `bytes` as a file of its own.
pub fn file(bytes: &[u8]) -> PathBuf {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let next = NEXT.fetch_add(1, Ordering::Relaxed);
    let name = format!("desk-meaning-{}-{next}.gguf", std::process::id());
    let path = std::env::temp_dir().join(name);
    std::fs::write(&path, bytes).unwrap();
    path
}
