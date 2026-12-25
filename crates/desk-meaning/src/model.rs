//! The model: ModernBERT's reader (rotary positions, gated layers, every third layer looking at the
//! whole text and the others near by), in plain matrix products on one core. A text's vector is the
//! mean of its words' at unit length. The table of the 256,000 words, three quarters of the file,
//! stays there and only the words of a text are read from it. The layers are held as the file has
//! them, a byte a number, and unpacked a part at a time as they are used.

use std::sync::{Mutex, PoisonError};

use ndarray::linalg::general_mat_mul;
use ndarray::{Array1, Array2, ArrayView1, ArrayView2, Axis, s};

use crate::gguf::{Gguf, Packed, Rows};

/// The words of a text that are read, the first ones: longer than a fact a person tells her, and of
/// a turn what was asked and how the answer began.
pub const MOST: usize = 128;
/// The rows of a table unpacked at a time: they stay in the core's own cache.
const PART: usize = 64;

pub struct Model {
    table: Mutex<Rows>,
    opening: Array1<f32>,
    layers: Vec<Layer>,
    closing: Array1<f32>,
    shape: Shape,
    /// The cosine and sine a position turns each pair of numbers by.
    turns: Vec<Vec<(f32, f32)>>,
}

struct Shape {
    width: usize,
    heads: usize,
    /// How far a layer looks that does not look at the whole text.
    near: usize,
    /// Of so many layers the first looks at the whole text.
    every: usize,
    small: f32,
}

struct Layer {
    /// None for the first layer, whose words come from `opening`.
    before: Option<Array1<f32>>,
    asks: Packed,
    tells: Packed,
    between: Array1<f32>,
    widen: Packed,
    narrow: Packed,
}

impl Model {
    /// The model in `gguf`, whose list has `words` words.
    pub fn of(mut gguf: Gguf, words: usize) -> Result<Self, String> {
        if gguf.text("general.architecture") != Some("modern-bert") {
            return Err("the model is not of the kind the desk reads".to_owned());
        }
        let of = |gguf: &Gguf, name: &str| gguf.whole(&format!("modern-bert.{name}"));
        let width = of(&gguf, "embedding_length")?;
        let inner = of(&gguf, "feed_forward_length")?;
        let shape = Shape {
            width,
            heads: of(&gguf, "attention.head_count")?,
            near: of(&gguf, "attention.sliding_window")? / 2,
            every: of(&gguf, "attention.sliding_window_pattern")?,
            small: gguf.real("modern-bert.attention.layer_norm_epsilon")?,
        };
        let base = gguf.real("modern-bert.rope.freq_base")?;
        let split = shape.heads != 0 && width.is_multiple_of(shape.heads * 2);
        if !split || shape.every == 0 || gguf.real("modern-bert.rope.freq_base_swa")? != base {
            return Err("the model is not of the shape the desk reads".to_owned());
        }
        let mut layers = Vec::new();
        for at in 0..of(&gguf, "block_count")? {
            let name = |part: &str| format!("blk.{at}.{part}.weight");
            let before = name("attn_norm");
            let before = gguf
                .has(&before)
                .then(|| gguf.numbers(&before, width))
                .transpose()?;
            layers.push(Layer {
                before: before.map(Array1::from),
                asks: gguf.packed(&name("attn_qkv"), width * 3, width)?,
                tells: gguf.packed(&name("attn_output"), width, width)?,
                between: Array1::from(gguf.numbers(&name("ffn_norm"), width)?),
                widen: gguf.packed(&name("ffn_up"), inner * 2, width)?,
                narrow: gguf.packed(&name("ffn_down"), width, inner)?,
            });
        }
        let opening = gguf.numbers("token_embd_norm.weight", width)?;
        let closing = gguf.numbers("output_norm.weight", width)?;
        Ok(Self {
            table: Mutex::new(gguf.rows("token_embd.weight", words, width)?),
            opening: Array1::from(opening),
            layers,
            closing: Array1::from(closing),
            turns: turns(base, width / shape.heads / 2),
            shape,
        })
    }

    /// The vector of a text's `words` (at most `MOST`), at unit length.
    pub fn vector(&self, words: &[u32]) -> Result<Vec<f32>, String> {
        if words.is_empty() || words.len() > MOST {
            return Err(format!("a text of {} words", words.len()));
        }
        let mut held = Vec::with_capacity(words.len() * self.shape.width);
        {
            let mut table = self.table.lock().unwrap_or_else(PoisonError::into_inner);
            for word in words {
                table.read(*word, &mut held)?;
            }
        }
        let mut text = Array2::from_shape_vec((words.len(), self.shape.width), held)
            .map_err(|e| e.to_string())?;
        self.even(&mut text, &self.opening);
        for (at, layer) in self.layers.iter().enumerate() {
            let mut seen = text.clone();
            if let Some(before) = &layer.before {
                self.even(&mut seen, before);
            }
            let whole = at.is_multiple_of(self.shape.every);
            text += &self.look(layer, &seen, whole);
            seen.assign(&text);
            self.even(&mut seen, &layer.between);
            text += &layer.think(&seen);
        }
        self.even(&mut text, &self.closing);
        let mean = text.mean_axis(Axis(0)).ok_or("an empty text")?;
        let length = mean.dot(&mean).sqrt();
        if !length.is_normal() {
            return Err("the model gave no vector".to_owned());
        }
        Ok(mean.iter().map(|n| n / length).collect())
    }

    /// Each word's numbers brought to one mean and spread, then scaled (a layer norm).
    fn even(&self, text: &mut Array2<f32>, scale: &Array1<f32>) {
        for mut word in text.rows_mut() {
            let mean = word.mean().unwrap_or_default();
            word -= mean;
            let spread = word.pow2().mean().unwrap_or_default();
            word /= (spread + self.shape.small).sqrt();
            word *= scale;
        }
    }

    /// What each word takes from the others (attention): from all of them, or from those near by.
    fn look(&self, layer: &Layer, seen: &Array2<f32>, whole: bool) -> Array2<f32> {
        let (count, width) = seen.dim();
        let size = width / self.shape.heads;
        let scale = self.turns[0].len();
        let scale = u16::try_from(scale * 2).map_or(1.0, |n| f32::from(n).sqrt().recip());
        let mut asked = times(seen, &layer.asks);
        for (at, mut word) in asked.rows_mut().into_iter().enumerate() {
            // What a word asks and what it answers to are turned by where it stands.
            for mut head in word.slice_mut(s![..width * 2]).exact_chunks_mut(size) {
                for (pair, (cos, sin)) in self.turns[at].iter().enumerate() {
                    let (a, b) = (head[pair], head[pair + size / 2]);
                    head[pair] = a * cos - b * sin;
                    head[pair + size / 2] = b * cos + a * sin;
                }
            }
        }
        let mut told = Array2::zeros((count, width));
        for head in 0..self.shape.heads {
            let part = |of: usize| {
                let start = of * width + head * size;
                s![.., start..start + size]
            };
            let mut weights = asked.slice(part(0)).dot(&asked.slice(part(1)).t());
            for (at, mut row) in weights.rows_mut().into_iter().enumerate() {
                if !whole {
                    for (other, weight) in row.iter_mut().enumerate() {
                        if at.abs_diff(other) > self.shape.near {
                            *weight = f32::NEG_INFINITY;
                        }
                    }
                }
                row *= scale;
                let most = row.fold(f32::NEG_INFINITY, |most, n| most.max(*n));
                row.mapv_inplace(|n| share(n - most));
                let sum = row.sum();
                row /= sum;
            }
            told.slice_mut(part(0))
                .assign(&weights.dot(&asked.slice(part(2))));
        }
        times(&told, &layer.tells)
    }
}

impl Layer {
    /// What each word makes of itself (a gated feed-forward layer).
    fn think(&self, seen: &Array2<f32>) -> Array2<f32> {
        let wide = times(seen, &self.widen);
        let (left, gate) = wide.view().split_at(Axis(1), wide.ncols() / 2);
        let mut held = left.mapv(gelu);
        held *= &gate;
        times(&held, &self.narrow)
    }
}

/// What one so far below the closest takes, before the shares are made to sum to one. One too small
/// to count takes nothing: numbers near the smallest there are slow a processor many times over.
fn share(below: f32) -> f32 {
    if below < -40.0 { 0.0 } else { below.exp() }
}

fn gelu(n: f32) -> f32 {
    n * 0.5 * (1.0 + libm::erff(n * std::f32::consts::FRAC_1_SQRT_2))
}

/// Each word of `seen` against each row of `table`.
fn times(seen: &Array2<f32>, table: &Packed) -> Array2<f32> {
    let mut made = Array2::zeros((seen.nrows(), table.rows()));
    let mut at = 0;
    table.parts(PART, |numbers| {
        let rows = numbers.len() / table.row();
        if let Ok(part) = ArrayView2::from_shape((rows, table.row()), numbers) {
            let mut into = made.slice_mut(s![.., at..at + rows]);
            general_mat_mul(1.0, seen, &part.t(), 0.0, &mut into);
        }
        at += rows;
    });
    made
}

/// For each position the cosine and sine of each of its `pairs` of numbers (rotary positions).
fn turns(base: f32, pairs: usize) -> Vec<Vec<(f32, f32)>> {
    let count = u16::try_from(pairs).map_or(1.0, f32::from);
    let speeds: Vec<f32> = (0u16..)
        .take(pairs)
        .map(|pair| base.powf(-f32::from(pair) / count))
        .collect();
    (0u16..)
        .take(MOST)
        .map(|at| {
            let turn = speeds.iter().map(|speed| f32::from(at) * speed);
            turn.map(|angle| (angle.cos(), angle.sin())).collect()
        })
        .collect()
}

/// How close two unit vectors are, from -1 to 1.
pub fn closeness(a: &[f32], b: &[f32]) -> f32 {
    ArrayView1::from(a).dot(&ArrayView1::from(b))
}
