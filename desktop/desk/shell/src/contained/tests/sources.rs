//! That no method CEF calls is left out, by the shell's sources.

use std::fs;
use std::path::{Path, PathBuf};

fn files(folder: &Path, all: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            files(&path, all);
        } else if path.extension().is_some_and(|e| e == "rs") {
            all.push(path);
        }
    }
}

/// The blocks of the binding's `wrap_*!` macros in `text`: those on their own, and those in
/// `contained!`, each up to the first line that ends one.
fn blocks(text: &str) -> (Vec<&str>, Vec<&str>) {
    let (mut bare, mut contained) = (Vec::new(), Vec::new());
    for (at, _) in text.match_indices("wrap_") {
        let line = text[..at].rfind('\n').map_or(0, |end| end + 1);
        let (before, rest) = (&text[line..at], &text[at..]);
        let name = rest.find(|c: char| !c.is_ascii_alphanumeric() && c != '_');
        let after = &rest[name.unwrap_or(rest.len())..];
        if before.trim_start().starts_with("//") {
            continue;
        }
        if before == "contained! { " {
            contained.push(&rest[..rest.find("\n}\n").unwrap()]);
        } else if after.starts_with('!') || after.starts_with(" as ") {
            bare.push(rest.lines().next().unwrap());
        }
    }
    (bare, contained)
}

/// The methods of a block that answer a value they do not hand over, which is a handler.
fn values(block: &str) -> Vec<&str> {
    let heads = block.split(" fn ").skip(1);
    let heads = heads.map(|method| &method[..method.find(" {").unwrap()]);
    heads
        .filter(|head| {
            let out = head.rsplit_once(") -> ");
            out.is_some_and(|(_, out)| !out.starts_with("Option<"))
        })
        .map(|head| &head[..head.find('(').unwrap()])
        .collect()
}

#[test]
fn every_callback_goes_through_the_guard() {
    let (bare, contained) = blocks(
        "contained! { wrap_a [x]:\n    impl A {\n        fn one(&self) -> Option<A> { None }\n\n        \
         fn two(\n            &self,\n        ) -> c_int {\n        }\n    }\n}\n\
         // wrap_b! is a macro.\ncef::wrap_c! {\nuse cef::wrap_d as d;\nlet wrap_e = 1;\n",
    );
    assert_eq!(bare, ["wrap_c! {", "wrap_d as d;"]);
    assert_eq!(contained.len(), 1);
    assert_eq!(values(contained[0]), ["two"]);

    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let answers = fs::read_to_string(src.join("contained/answers.rs")).unwrap();
    let mut all = Vec::new();
    files(&src, &mut all);
    let (mut found, mut left_out, mut unanswered) = (0, Vec::new(), Vec::new());
    for path in all.iter().filter(|path| !path.ends_with(file!())) {
        let text = fs::read_to_string(path).unwrap();
        let (bare, contained) = blocks(&text);
        left_out.extend(
            bare.iter()
                .map(|line| format!("{}: {line}", path.display())),
        );
        found += contained.len();
        let methods = contained.iter().flat_map(|block| values(block));
        unanswered.extend(
            methods
                .filter(|method| {
                    let arm = |end| answers.contains(&format!("($at:ident {method}{end}"));
                    !arm(" [") && !arm("\n")
                })
                .map(str::to_owned),
        );
    }
    assert_eq!(left_out, [""; 0]);
    assert_eq!(unanswered, [""; 0]);
    assert!(
        found > 50,
        "a scan that finds only {found} has read too little"
    );
}
