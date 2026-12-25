//! The reader against PyTorch's numbers for a small made-up model (`made/reference.py`), the words
//! it makes of a text, and files that are not a model.

mod made;

use desk_meaning::{MOST, Reader, closeness};
use made::{Made, Piece, file};

/// The words of the small model: `a` to `z`, a space and `한` after the five that are no text.
fn letters() -> Vec<Piece<'static>> {
    let names = "a b c d e f g h i j k l m n o p q r s t u v w x y z ▁ ! 한 , . ? 가 나 다";
    let mut pieces: Vec<Piece<'static>> = ["<pad>", "<eos>", "<bos>", "<unk>", "<mask>"]
        .map(|name| (name, 0.0, 3))
        .to_vec();
    pieces.extend(names.split(' ').map(|name| (name, -1.0, 1)));
    pieces
}

fn close(found: &[f32], expected: &[f32]) {
    for (at, (found, expected)) in found.iter().zip(expected).enumerate() {
        assert!((found - expected).abs() < 2e-5, "{at}: {found} {expected}");
    }
}

#[test]
fn a_text_gets_the_vector_pytorch_gives_it() {
    let path = file(&Made::whole(&letters(), false));
    let reader = Reader::open(&path).unwrap();
    // Longer than the four words on each side that the layers between look at.
    let text = "ahov한ahov한ahov한ahov한ah";
    let words = reader.words(text);
    let expected: Vec<u32> = (0..22).map(|at| at * 7 % 35 + 5).collect();
    assert_eq!(words[1..23], expected);
    assert_eq!((words[0], words[23], words.len()), (2, 1, 24));
    let long = reader.vector(text).unwrap();
    close(
        &long,
        &[
            -0.015_107, 0.160_631, -0.031_921, -0.143_903, 0.011_303, 0.023_648, 0.031_46,
            0.075_199, 0.395_14, 0.010_7, 0.108_862, -0.025_067, 0.074_697, -0.001_46, -0.012_045,
            -0.030_669,
        ],
    );
    let short = reader.vector("e").unwrap();
    close(
        &short,
        &[
            -0.040_548, 0.049_138, -0.053_211, -0.057_105, 0.020_427, 0.070_71, -0.006_658,
            0.052_15, 0.009_396, 0.025_586, 0.230_835, 0.195_877, 0.006_111, 0.078_533, -0.273_284,
            0.057_332,
        ],
    );
    assert!(
        (closeness(&long, &long) - 1.0).abs() < 1e-5,
        "at unit length"
    );
    assert!((closeness(&long, &short) + 0.022_667).abs() < 1e-4);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn a_text_of_nothing_and_one_past_the_most_are_read_too() {
    let path = file(&Made::whole(&letters(), true));
    let reader = Reader::open(&path).unwrap();
    assert_eq!(reader.words(" \n\t "), [2, 1]);
    assert!(reader.vector("").is_ok());
    let long = "a b ".repeat(MOST);
    let words = reader.words(&long);
    assert_eq!((words.len(), words[0], words[MOST - 1]), (MOST, 2, 1));
    assert!(reader.vector(&long).is_ok());
    // One word of letters without a space is cut the same way.
    let words = reader.words(&"ab".repeat(100_000));
    assert_eq!((words.len(), words[MOST - 1]), (MOST, 1));
    std::fs::remove_file(path).unwrap();
}

/// A list with pieces to join, by score, and the bytes of what it does not hold.
fn joined() -> Vec<Piece<'static>> {
    let mut pieces: Vec<Piece<'static>> = ["<pad>", "<eos>", "<bos>", "<unk>", "<mask>"]
        .map(|name| (name, 0.0, 3))
        .to_vec();
    pieces.extend([
        ("▁", -20.0, 1),
        ("a", -21.0, 1),
        ("b", -22.0, 1),
        ("c", -23.0, 1),
        ("ab", -3.0, 1),
        ("bc", -2.0, 1),
        ("abc", -9.0, 1),
        ("▁a", -1.0, 1),
        ("aa", -4.0, 1),
        ("한", -24.0, 1),
        ("글", -25.0, 1),
        ("한글", -5.0, 1),
        ("<0xEC>", 0.0, 6),
        ("<0x9D>", 0.0, 6),
        ("<0xB4>", 0.0, 6),
    ]);
    pieces
}

#[test]
fn letters_are_joined_by_the_best_score_first() {
    let path = file(&Made::new(&joined(), true).bytes());
    // Without its tensors the file is no model; the words are read all the same through a whole one.
    assert!(Reader::open(&path).is_err());
    std::fs::remove_file(path).unwrap();
    let path = file(&Made::whole(&joined(), true));
    let reader = Reader::open(&path).unwrap();
    let names = |text: &str| -> Vec<&str> {
        let words = reader.words(text);
        assert_eq!((words.first(), words.last()), (Some(&2), Some(&1)));
        let inner = &words[1..words.len() - 1];
        inner
            .iter()
            .map(|id| joined()[usize::try_from(*id).unwrap()].0)
            .collect()
    };
    // The space goes with the first `a`, then `bc` is better than `ab`.
    assert_eq!(names("abc"), ["▁a", "bc"]);
    // Two alike: the one further to the left is joined first.
    assert_eq!(names("b aaa"), ["▁", "b", "▁a", "aa"]);
    assert_eq!(names("cabc"), ["▁", "c", "abc"]);
    // Letters in their parts, as a Mac names files, are the letters.
    assert_eq!(
        names("\u{1112}\u{1161}\u{11ab}\u{1100}\u{1173}\u{11af}"),
        ["▁", "한글"]
    );
    assert_eq!(names("한  \n글"), ["▁", "한", "▁", "글"]);
    // What the list does not hold is its bytes, and bytes it does not hold are unknown.
    assert_eq!(names("이"), ["▁", "<0xEC>", "<0x9D>", "<0xB4>"]);
    assert_eq!(names("a😀"), ["▁a", "<unk>", "<unk>", "<unk>", "<unk>"]);
    // A name of the list that is no text is spelled, never taken for what it stands for.
    assert!(!reader.words("<mask>").contains(&4));
    std::fs::remove_file(path).unwrap();
}

#[test]
fn a_file_that_is_not_the_model_is_refused() {
    let whole = Made::whole(&letters(), false);
    let refused = |bytes: &[u8]| {
        let path = file(bytes);
        let answer = Reader::open(&path).err();
        std::fs::remove_file(path).unwrap();
        answer
    };
    assert_eq!(refused(&whole), None);
    assert!(refused(b"").is_some());
    assert!(refused(b"GGML").is_some());
    // Cut anywhere, it is said to be cut, and never read past.
    let step = whole.len() / 97;
    for cut in (4..whole.len()).step_by(step).chain([whole.len() - 1]) {
        assert!(refused(&whole[..cut]).is_some(), "cut at {cut}");
    }
    // A length no file has: nothing of that size is made.
    let mut endless = whole.clone();
    endless[24..32].copy_from_slice(&u64::MAX.to_le_bytes());
    assert!(refused(&endless).is_some());
    let mut other = Made::new(&letters(), false);
    other.text("general.architecture", "bert");
    assert!(refused(&other.bytes()).unwrap().contains("not of the kind"));
    assert!(Reader::open("/nowhere/model.gguf".as_ref()).is_err());
}
