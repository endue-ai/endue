//! What must hold for any bytes of the files this crate reads from outside (#927). The property tests
//! check it here, and the fuzz targets in `fuzz/` as they search for bytes it does not hold for.

use std::io::{BufReader, Read};
use std::path::Path;

use serde_json::Value;

use crate::local_agents::lines;
use crate::{exif_location, manifest};
use pieces::cut;

#[path = "../../../fuzz/pieces.rs"]
mod pieces;

/// An app's `app.json`. The files it names are looked for in this crate's folder.
pub fn manifest(bytes: &[u8]) {
    let text = String::from_utf8_lossy(bytes);
    let read = match manifest::validate(Path::new(env!("CARGO_MANIFEST_DIR")), &text) {
        Ok(manifest) => serde_json::to_string(&manifest).expect("JSON").len(),
        Err(problems) => {
            assert!(!problems.is_empty());
            problems.iter().map(String::len).sum()
        }
    };
    assert!(read <= 512 * (text.len() + 64), "{read} of {}", text.len());
}

/// Another program's JSON-lines file, cut anywhere as it is read, and a compressed one.
pub fn agent_lines(bytes: &[u8]) {
    let mut reads = cut(bytes).map(|file| {
        let mut all = Vec::new();
        let read = lines::read(BufReader::new(file), |value| {
            all.push(value);
            true
        });
        read.expect("bytes");
        all
    });
    let whole = reads.next().expect("the file whole");
    reads.for_each(|read| assert_eq!(read, whole));
    assert!(whole.iter().all(Value::is_object));
    // No larger than the file: a character may be written longer, as six.
    let written = whole.iter().map(|value| value.to_string().len());
    assert!(written.sum::<usize>() <= 6 * bytes.len());
    assert!(lines::objects(bytes, true, true).len() <= whole.len());
    if let Ok(text) = lines::decompressed(bytes) {
        let head = BufReader::new(text.take(lines::EDGE));
        // Text that does not decompress to its end is an error.
        let _ = lines::read(head, |value| value.is_object());
    }
}

/// A picture's metadata.
pub fn picture(bytes: &[u8]) {
    for mime in ["image/jpeg", "image/png", "image/webp", "video/mp4"] {
        let left = exif_location::without_location(bytes.to_vec(), mime);
        assert!(left.len() <= bytes.len());
    }
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, in_time, vectors};
    use crate::exif_location::tests::{jpeg_with_location, png_with_location, webp_with_location};

    #[test]
    fn any_app_json_is_read() {
        let mut manifests = vectors("app/v0/vectors/valid", &["AppManifest"]);
        for connector in vectors("connector/v0/vectors/valid", &["ConnectorManifest"]) {
            let head = br#"{"id":"a.b","version":"1.0.0","kind":"connector","connector":"#;
            manifests.push([&head[..], &connector, b"}"].concat());
        }
        hold(&manifests, super::manifest);
    }

    /// Each field of the map is wrong, and where it is holds the map's long name.
    #[test]
    fn an_app_json_with_many_problems_under_a_long_name_is_read_in_time() {
        let fields: String = (0..2000).map(|n| format!(",\"f{n}\":0")).collect();
        let name = "m".repeat(100_000);
        let text = format!(
            r#"{{"connector":{{"http":{{"maps":{{"{name}":{{"fields":{{"id":0{fields}}}}}}}}}}}}}"#
        );
        in_time(move || super::manifest(text.as_bytes()));
    }

    #[test]
    fn any_lines_of_another_program_are_read() {
        let session = concat!(
            r#"{"type":"session_meta","payload":{"id":"01a1","cwd":"/home/a"}}"#,
            "\n",
            r#"{"type":"response_item","payload":{"role":"user","content":[{"text":"hé"}]}}"#,
            "\n\n[1]\nnot JSON\n",
            r#"{"cut"#,
        );
        let level = ruzstd::encoding::CompressionLevel::Fastest;
        let compressed = ruzstd::encoding::compress_to_vec(session.as_bytes(), level);
        hold(&[session.into(), compressed], super::agent_lines);
    }

    #[test]
    fn any_picture_is_read() {
        let pictures = [
            jpeg_with_location(),
            png_with_location(),
            webp_with_location(),
        ];
        hold(&pictures, super::picture);
    }

    /// Ten megabytes: XMP blocks, each to be taken out, and as much after them.
    #[test]
    fn a_picture_of_many_blocks_is_read_in_time() {
        let block = [&[0xFF, 0xE1, 0, 31][..], b"http://ns.adobe.com/xap/1.0/\0"].concat();
        let blocks = block.repeat((5 << 20) / block.len());
        let picture = [&[0xFF, 0xD8][..], &blocks, &[0xFF, 0xDA], &[0; 5 << 20]].concat();
        in_time(move || super::picture(&picture));
    }
}
