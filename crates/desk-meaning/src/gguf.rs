//! The model's file, a GGUF (version 3): its settings, its words and where each tensor's numbers
//! are. Only the kinds of number the pinned file holds are read, `F32` and `Q8_0`. Every length is
//! held to what is left of the file, so a broken one is refused before anything is made for it.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use half::f16;

/// A `Q8_0` block: a scale and the whole numbers it scales.
const BLOCK: usize = 32;
const BLOCK_BYTES: usize = 2 + BLOCK;
/// Where the numbers begin and each tensor starts, when the file does not say.
const ALIGNMENT: u64 = 32;

/// Many short texts in one piece of memory.
#[derive(Default)]
pub struct Texts {
    all: Vec<u8>,
    ends: Vec<usize>,
}

impl Texts {
    pub fn len(&self) -> usize {
        self.ends.len()
    }

    pub fn get(&self, at: usize) -> &[u8] {
        let start = at.checked_sub(1).map_or(0, |before| self.ends[before]);
        &self.all[start..self.ends[at]]
    }
}

/// A table of numbers as the file holds it: a quarter of the memory its numbers take.
pub struct Packed {
    raw: Vec<u8>,
    row: usize,
}

/// A setting of the file.
pub enum Value {
    Whole(u64),
    Real(f32),
    Flag(bool),
    Text(String),
    Texts(Texts),
    Wholes(Vec<u32>),
    Reals(Vec<f32>),
    /// One this crate has no use for.
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Number {
    F32,
    Q8,
}

struct Tensor {
    /// The numbers of a row, then the rows, as PyTorch's (rows, row).
    row: usize,
    rows: usize,
    number: Number,
    at: u64,
}

pub struct Gguf {
    file: File,
    values: HashMap<String, Value>,
    tensors: HashMap<String, Tensor>,
}

/// Where the numbers of a table's rows are, for one that is read a row at a time.
pub struct Rows {
    file: File,
    at: u64,
    row: usize,
    rows: usize,
}

/// The file from its start, never read past its end.
struct Head<R> {
    from: R,
    left: u64,
    at: u64,
}

impl Gguf {
    pub fn open(path: &Path) -> Result<Self, String> {
        Self::read(path).map_err(|why| format!("the model's file is not read: {why}"))
    }

    fn read(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let left = file.metadata().map_err(|e| e.to_string())?.len();
        let mut head = Head {
            from: BufReader::new(&file),
            left,
            at: 0,
        };
        if head.take::<4>()? != *b"GGUF" || head.u32()? != 3 {
            return Err("it is not a GGUF of version 3".to_owned());
        }
        let (tensors, settings) = (head.u64()?, head.u64()?);
        let mut values = HashMap::new();
        for _ in 0..settings {
            let name = head.text()?;
            let kind = head.u32()?;
            let value = head.value(kind)?;
            values.insert(name, value);
        }
        let mut found = HashMap::new();
        for _ in 0..tensors {
            let (name, tensor) = head.tensor()?;
            found.insert(name, tensor);
        }
        let alignment = match values.get("general.alignment") {
            Some(Value::Whole(given)) if given.is_power_of_two() => *given,
            _ => ALIGNMENT,
        };
        let start = head.at.next_multiple_of(alignment);
        for tensor in found.values_mut() {
            tensor.at = tensor.at.checked_add(start).ok_or("a tensor is far off")?;
        }
        drop(head);
        Ok(Self {
            file,
            values,
            tensors: found,
        })
    }

    /// The setting `name`, taken out of the file's.
    pub fn take(&mut self, name: &str) -> Option<Value> {
        self.values.remove(name)
    }

    pub fn whole(&self, name: &str) -> Result<usize, String> {
        match self.values.get(name) {
            Some(Value::Whole(value)) => usize::try_from(*value).map_err(|e| e.to_string()),
            _ => Err(format!("the model has no {name}")),
        }
    }

    pub fn real(&self, name: &str) -> Result<f32, String> {
        match self.values.get(name) {
            Some(Value::Real(value)) => Ok(*value),
            _ => Err(format!("the model has no {name}")),
        }
    }

    pub fn flag(&self, name: &str) -> bool {
        matches!(self.values.get(name), Some(Value::Flag(true)))
    }

    pub fn text(&self, name: &str) -> Option<&str> {
        match self.values.get(name) {
            Some(Value::Text(value)) => Some(value),
            _ => None,
        }
    }

    pub fn has(&self, tensor: &str) -> bool {
        self.tensors.contains_key(tensor)
    }

    /// The `count` numbers of the tensor `name`.
    pub fn numbers(&mut self, name: &str, count: usize) -> Result<Vec<f32>, String> {
        let raw = self.raw(name, Number::F32, 1, count)?;
        let numbers = raw.as_chunks::<4>().0.iter();
        Ok(numbers.map(|n| f32::from_le_bytes(*n)).collect())
    }

    /// The table `name`, `rows` of `row` numbers.
    pub fn packed(&mut self, name: &str, rows: usize, row: usize) -> Result<Packed, String> {
        let raw = self.raw(name, Number::Q8, rows, row)?;
        Ok(Packed { raw, row })
    }

    /// The table `name`, `rows` of `row`, to be read a row at a time from the file, which stays open.
    pub fn rows(self, name: &str, rows: usize, row: usize) -> Result<Rows, String> {
        let (at, _) = self.found(name, Number::Q8, rows, row)?;
        Ok(Rows {
            file: self.file,
            at,
            row,
            rows,
        })
    }

    fn raw(&self, name: &str, of: Number, rows: usize, row: usize) -> Result<Vec<u8>, String> {
        let (at, bytes) = self.found(name, of, rows, row)?;
        let mut raw = vec![0; bytes];
        let mut file = &self.file;
        file.seek(SeekFrom::Start(at))
            .and_then(|_| file.read_exact(&mut raw))
            .map_err(|e| format!("{name} is not read: {e}"))?;
        Ok(raw)
    }

    /// Where the tensor `name` starts and its bytes, which has to be `rows` of `row` of this kind.
    fn found(
        &self,
        name: &str,
        of: Number,
        rows: usize,
        row: usize,
    ) -> Result<(u64, usize), String> {
        let tensor = self
            .tensors
            .get(name)
            .ok_or_else(|| format!("the model has no {name}"))?;
        if (tensor.number, tensor.rows, tensor.row) != (of, rows, row) {
            return Err(format!(
                "{name} is {} × {} of {:?}, not {rows} × {row} of {of:?}",
                tensor.rows, tensor.row, tensor.number
            ));
        }
        let bytes = match of {
            Number::F32 => row.checked_mul(4),
            Number::Q8 if row.is_multiple_of(BLOCK) => Some(row / BLOCK * BLOCK_BYTES),
            Number::Q8 => None,
        };
        let bytes = bytes
            .and_then(|of_row| of_row.checked_mul(rows))
            .filter(|bytes| {
                let end = u64::try_from(*bytes)
                    .ok()
                    .and_then(|n| tensor.at.checked_add(n));
                let held = self.file.metadata().map_or(0, |m| m.len());
                end.is_some_and(|end| end <= held)
            })
            .ok_or_else(|| format!("{name} is not whole"))?;
        Ok((tensor.at, bytes))
    }
}

impl Packed {
    pub fn rows(&self) -> usize {
        self.raw.len() / (self.row / BLOCK * BLOCK_BYTES).max(1)
    }

    /// The numbers of a row.
    pub fn row(&self) -> usize {
        self.row
    }

    /// The table's numbers, unpacked `rows` rows at a time (the last part may have fewer), each into
    /// the same memory.
    pub fn parts(&self, rows: usize, mut each: impl FnMut(&[f32])) {
        let mut numbers = vec![0.0; rows * self.row];
        let bytes = (rows * (self.row / BLOCK) * BLOCK_BYTES).max(1);
        for raw in self.raw.chunks(bytes) {
            let count = raw.len() / BLOCK_BYTES * BLOCK;
            unpack(raw, &mut numbers[..count]);
            each(&numbers[..count]);
        }
    }
}

impl Rows {
    /// The numbers of the row `at`, after those already in `into`.
    pub fn read(&mut self, at: u32, into: &mut Vec<f32>) -> Result<(), String> {
        let bytes = self.row / BLOCK * BLOCK_BYTES;
        let index = usize::try_from(at).map_err(|e| e.to_string())?;
        if index >= self.rows {
            return Err(format!("the model has no word {at}"));
        }
        let from = u64::try_from(index * bytes).map_err(|e| e.to_string())? + self.at;
        let mut raw = vec![0; bytes];
        self.file
            .seek(SeekFrom::Start(from))
            .and_then(|_| self.file.read_exact(&mut raw))
            .map_err(|e| format!("a word of the model is not read: {e}"))?;
        let held = into.len();
        into.resize(held + self.row, 0.0);
        unpack(&raw, &mut into[held..]);
        Ok(())
    }
}

/// The numbers of the `Q8_0` blocks `raw`.
fn unpack(raw: &[u8], into: &mut [f32]) {
    let blocks = raw.as_chunks::<BLOCK_BYTES>().0;
    for (block, numbers) in blocks.iter().zip(into.as_chunks_mut::<BLOCK>().0) {
        let scale = f16::from_le_bytes([block[0], block[1]]).to_f32();
        for (number, held) in numbers.iter_mut().zip(&block[2..]) {
            *number = f32::from(held.cast_signed()) * scale;
        }
    }
}

impl<R: Read> Head<R> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N], String> {
        let mut bytes = [0; N];
        self.fill(&mut bytes)?;
        Ok(bytes)
    }

    fn fill(&mut self, bytes: &mut [u8]) -> Result<(), String> {
        let count = u64::try_from(bytes.len()).map_err(|e| e.to_string())?;
        self.left = self.left.checked_sub(count).ok_or("it ends early")?;
        self.at += count;
        self.from.read_exact(bytes).map_err(|e| e.to_string())
    }

    fn u32(&mut self) -> Result<u32, String> {
        self.take().map(u32::from_le_bytes)
    }

    fn u64(&mut self) -> Result<u64, String> {
        self.take().map(u64::from_le_bytes)
    }

    fn f32(&mut self) -> Result<f32, String> {
        self.take().map(f32::from_le_bytes)
    }

    /// How many things of at least `each` bytes follow: never more than the rest of the file holds.
    fn count(&mut self, each: u64) -> Result<usize, String> {
        let count = self.u64()?;
        if count
            .checked_mul(each)
            .is_none_or(|bytes| bytes > self.left)
        {
            return Err("it ends early".to_owned());
        }
        usize::try_from(count).map_err(|e| e.to_string())
    }

    fn bytes(&mut self) -> Result<Vec<u8>, String> {
        let mut bytes = vec![0; self.count(1)?];
        self.fill(&mut bytes)?;
        Ok(bytes)
    }

    fn text(&mut self) -> Result<String, String> {
        String::from_utf8(self.bytes()?).map_err(|e| e.to_string())
    }

    fn value(&mut self, kind: u32) -> Result<Value, String> {
        Ok(match kind {
            0 => Value::Whole(self.take::<1>()?[0].into()),
            2 => Value::Whole(u16::from_le_bytes(self.take()?).into()),
            4 => Value::Whole(self.u32()?.into()),
            6 => Value::Real(self.f32()?),
            7 => Value::Flag(self.take::<1>()?[0] != 0),
            8 => Value::Text(self.text()?),
            9 => {
                let of = self.u32()?;
                self.list(of)?
            }
            10 => Value::Whole(self.u64()?),
            other => {
                self.skip(other, 1)?;
                Value::Other
            }
        })
    }

    fn list(&mut self, kind: u32) -> Result<Value, String> {
        Ok(match kind {
            4 | 5 => {
                let count = self.count(4)?;
                Value::Wholes((0..count).map(|_| self.u32()).collect::<Result<_, _>>()?)
            }
            6 => {
                let count = self.count(4)?;
                Value::Reals((0..count).map(|_| self.f32()).collect::<Result<_, _>>()?)
            }
            8 => {
                let count = self.count(8)?;
                let mut texts = Texts::default();
                for _ in 0..count {
                    let bytes = self.bytes()?;
                    texts.all.extend_from_slice(&bytes);
                    texts.ends.push(texts.all.len());
                }
                Value::Texts(texts)
            }
            other => {
                let count = self.count(1)?;
                self.skip(other, count)?;
                Value::Other
            }
        })
    }

    /// Read past `count` numbers of `kind`.
    fn skip(&mut self, kind: u32, count: usize) -> Result<(), String> {
        let each = match kind {
            0 | 1 | 7 => 1,
            2 | 3 => 2,
            4..=6 => 4,
            10..=12 => 8,
            _ => return Err(format!("it holds a setting of the unknown kind {kind}")),
        };
        for _ in 0..count {
            self.fill(&mut [0; 8][..each])?;
        }
        Ok(())
    }

    fn tensor(&mut self) -> Result<(String, Tensor), String> {
        let name = self.text()?;
        let dims = self.u32()?;
        if !(1..=2).contains(&dims) {
            return Err(format!("{name} has {dims} dimensions"));
        }
        let mut size = || usize::try_from(self.u64()?).map_err(|e| e.to_string());
        let row = size()?;
        let rows = if dims == 2 { size()? } else { 1 };
        let number = match self.u32()? {
            0 => Number::F32,
            8 => Number::Q8,
            other => return Err(format!("{name} holds numbers of the unknown kind {other}")),
        };
        let tensor = Tensor {
            row,
            rows,
            number,
            at: self.u64()?,
        };
        Ok((name, tensor))
    }
}
