//! What the shaders read, by their text: wgpu does not say.

use std::collections::{BTreeMap, BTreeSet};

const SHADERS: &str = include_str!("shaders.wgsl");

/// The shaders without their comments.
fn code() -> String {
    let lines = SHADERS.lines();
    let lines = lines.map(|line| line.split("//").next().unwrap_or_default());
    lines.collect::<Vec<_>>().join("\n")
}

/// Each function's body, by its name: from its name to the next function's.
fn functions(code: &str) -> BTreeMap<&str, &str> {
    let parts = code.split("fn ").skip(1);
    let named = parts.filter_map(|part| part.split_once('('));
    named.map(|(name, body)| (name.trim(), body)).collect()
}

/// How many times `name` reads `texture`, itself and through what it calls.
fn reads(functions: &BTreeMap<&str, &str>, name: &str, texture: &str) -> usize {
    let body = functions[name];
    let own = ["textureSample", "textureLoad"]
        .iter()
        .flat_map(|read| body.match_indices(read).map(|(at, _)| &body[at..]))
        .filter(|call| {
            let argument = call.split_once('(').map(|(_, rest)| rest.trim_start());
            argument.is_some_and(|rest| rest.starts_with(texture))
        })
        .count();
    let words: Vec<&str> = body
        .split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .collect();
    let called = words.iter().filter(|w| **w != name);
    let called = called.filter(|w| functions.contains_key(**w));
    own + called
        .map(|callee| reads(functions, callee, texture))
        .sum::<usize>()
}

#[test]
fn a_surface_fragment_reads_its_texture_once() {
    let code = code();
    let functions = functions(&code);
    let entries: BTreeSet<&str> = code
        .split("@fragment")
        .skip(1)
        .filter_map(|part| part.split_once("fn ")?.1.split_once('('))
        .map(|(name, _)| name.trim())
        .collect();
    assert!(entries.contains("fs_shape"), "{entries:?}");
    let surfaces: BTreeMap<&str, usize> = entries
        .into_iter()
        .map(|name| (name, reads(&functions, name, "surface_texture")))
        .filter(|(_, reads)| *reads > 0)
        .collect();
    // One filters, one reads texel for texel (ADR 0209), and one shows a blur (ADR 0425).
    let once = ["fs_backdrop", "fs_surface", "fs_surface_exact"].map(|name| (name, 1));
    let once = BTreeMap::from(once);
    assert_eq!(surfaces, once);
}
