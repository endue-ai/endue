//! What the property tests of the parsers share (#927): the `src/fuzzing.rs` of each crate that has
//! one includes this file. The seed is fixed (`PROPTEST_RNG_SEED` picks another; `PROPTEST_CASES` runs
//! more), and failures are not written back into the tree.

use std::path::Path;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use std::{env, fs, thread};

use proptest::prelude::*;
use proptest::sample::{Index, select};
use proptest::test_runner::{RngSeed, TestRunner};

const SEED: u64 = 0x0927_c0de_5eed;
const CASES: u32 = 8192;
/// Long enough for a busy machine, and far too short for what does not end.
const LIMIT: Duration = Duration::from_secs(10);

fn config() -> ProptestConfig {
    let mut config = ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::default()
    };
    if env::var_os("PROPTEST_CASES").is_none() {
        config.cases = CASES;
    }
    if env::var_os("PROPTEST_RNG_SEED").is_none() {
        config.rng_seed = RngSeed::Fixed(SEED);
    }
    config
}

/// `check` holds, and soon, for no bytes, each of `vectors`, any bytes, and a vector with parts of it
/// changed.
pub fn hold(vectors: &[impl AsRef<[u8]>], check: impl Fn(&[u8])) {
    let vectors: Vec<Vec<u8>> = vectors.iter().map(|v| v.as_ref().to_vec()).collect();
    check(b"");
    vectors.iter().for_each(|vector| check(vector));
    let any = prop::collection::vec(any::<u8>(), 0..512);
    let changed =
        (select(vectors), prop::collection::vec(changes(), 1..4)).prop_map(|(vector, changes)| {
            changes
                .iter()
                .fold(vector, |bytes, change| change.made(bytes))
        });
    for bytes in [any.boxed(), changed.boxed()] {
        // A runner stops at so many cases, of all it was given to run.
        let mut runner = TestRunner::new(config());
        let ran = runner.run(&bytes, |bytes| {
            let start = Instant::now();
            check(&bytes);
            prop_assert!(start.elapsed() < LIMIT);
            Ok(())
        });
        if let Err(failed) = ran {
            panic!("{failed}\n{runner}");
        }
    }
}

/// What `read` answers of an input so large that a slow way to read it would not end.
pub fn in_time<T: Send + 'static>(read: impl FnOnce() -> T + Send + 'static) -> T {
    let (done, waits) = mpsc::channel();
    thread::spawn(move || done.send(read()));
    waits.recv_timeout(LIMIT).expect("read in time")
}

#[derive(Clone, Copy, Debug)]
enum Kind {
    Cut,
    Doubled,
    /// With the part after it.
    Swapped,
    Flipped,
}

/// Something done to a part of some bytes, between any two places in them.
#[derive(Clone, Debug)]
struct Change {
    kind: Kind,
    places: [Index; 3],
    bits: u8,
}

fn changes() -> impl Strategy<Value = Change> {
    let kinds = vec![Kind::Cut, Kind::Doubled, Kind::Swapped, Kind::Flipped];
    (select(kinds), any::<[Index; 3]>(), 1..=u8::MAX).prop_map(|(kind, places, bits)| Change {
        kind,
        places,
        bits,
    })
}

impl Change {
    fn made(&self, mut bytes: Vec<u8>) -> Vec<u8> {
        let mut places = self.places.map(|place| place.index(bytes.len() + 1));
        places.sort_unstable();
        let [from, to, end] = places;
        match self.kind {
            Kind::Cut => drop(bytes.drain(from..to)),
            Kind::Doubled => {
                let part = bytes[from..to].to_vec();
                bytes.splice(to..to, part);
            }
            Kind::Swapped => bytes[from..end].rotate_left(to - from),
            Kind::Flipped => bytes
                .get_mut(from)
                .into_iter()
                .for_each(|b| *b ^= self.bits),
        }
        bytes
    }
}

/// The documents of the vectors in `specs/<folder>` that are for one of `targets`, each on one line.
pub fn vectors(folder: &str, targets: &[&str]) -> Vec<Vec<u8>> {
    let specs = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../specs");
    let mut files: Vec<_> = fs::read_dir(specs.join(folder))
        .unwrap()
        .map(|file| file.unwrap().path())
        .collect();
    files.sort();
    let found: Vec<Vec<u8>> = files
        .iter()
        .filter_map(|file| {
            let text = fs::read_to_string(file).unwrap();
            let target = |of: &&str| text.contains(&format!("\"target\": \"{of}\""));
            targets.iter().find(|of| target(of))?;
            let (_, instance) = text.split_once("\"instance\":")?;
            let (instance, _) = instance.rsplit_once('}')?;
            Some(instance.trim().replace('\n', " ").into_bytes())
        })
        .collect();
    assert!(!found.is_empty(), "no vector of {targets:?} in {folder}");
    found
}
